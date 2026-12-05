package com.seutengim8.mysocial;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "MySocialUpdater")
public class MySocialUpdaterPlugin extends Plugin {
    private static final long MAX_APK_BYTES = 150L * 1024 * 1024;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private final Handler main = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void getInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            JSObject out = new JSObject();
            out.put("versionCode", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode);
            out.put("versionName", info.versionName == null ? "" : info.versionName);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("앱 버전을 확인하지 못했어.");
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject out = new JSObject();
        out.put("allowed", canInstall());
        call.resolve(out);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("설정 화면을 열지 못했어.");
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        url = url == null ? "" : url.trim();
        sha256 = sha256 == null ? "" : sha256.trim().toLowerCase();
        if (!url.startsWith("https://") || !sha256.matches("[0-9a-f]{64}")) {
            call.reject("업데이트 주소를 확인해 줘.");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.reject("이미 업데이트를 내려받고 있어.");
            return;
        }
        final Context ctx = getContext().getApplicationContext();
        final String finalUrl = url;
        final String finalSha256 = sha256;
        executor.execute(() -> {
            File dir = new File(ctx.getCacheDir(), "updates");
            File apk = new File(dir, "mysocial-update.apk");
            try {
                if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("업데이트 폴더를 만들지 못했어.");
                if (apk.exists() && !apk.delete()) throw new Exception("이전 업데이트 파일을 지우지 못했어.");
                download(finalUrl, apk);
                if (!sha256(apk).equals(finalSha256)) {
                    apk.delete();
                    throw new Exception("업데이트 파일 검증에 실패했어. 다시 시도해 줘.");
                }
                main.post(() -> {
                    try {
                        launchInstaller(ctx, apk);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject(message(e, "설치 화면을 열지 못했어."));
                    } finally {
                        downloading.set(false);
                    }
                });
            } catch (Exception e) {
                downloading.set(false);
                main.post(() -> call.reject(message(e, "업데이트를 내려받지 못했어.")));
            }
        });
    }

    private boolean canInstall() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return ctx.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private void download(String url, File out) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        conn.setRequestProperty("Accept", "application/vnd.android.package-archive");
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new Exception("업데이트 파일을 받지 못했어. (" + code + ")");
            if (!conn.getURL().toString().startsWith("https://")) throw new Exception("업데이트 주소가 안전하지 않아.");
            String type = conn.getContentType() == null ? "" : conn.getContentType().toLowerCase();
            if (type.startsWith("text/html")) throw new Exception("업데이트 파일이 아직 준비되지 않았어.");
            long total = conn.getContentLengthLong();
            if (total > MAX_APK_BYTES) throw new Exception("업데이트 파일이 너무 커.");
            long done = 0;
            int lastPercent = -1;
            byte[] buffer = new byte[64 * 1024];
            try (InputStream in = conn.getInputStream(); FileOutputStream os = new FileOutputStream(out)) {
                int read;
                while ((read = in.read(buffer)) > 0) {
                    done += read;
                    if (done > MAX_APK_BYTES) throw new Exception("업데이트 파일이 너무 커.");
                    os.write(buffer, 0, read);
                    if (total > 0) {
                        int percent = (int) Math.min(100, done * 100 / total);
                        if (percent != lastPercent && (percent % 5 == 0 || percent == 100)) {
                            lastPercent = percent;
                            emitProgress(percent);
                        }
                    }
                }
            }
            if (done <= 0) throw new Exception("업데이트 파일이 비어 있어.");
        } finally {
            conn.disconnect();
        }
    }

    private void emitProgress(int percent) {
        JSObject data = new JSObject();
        data.put("percent", percent);
        main.post(() -> notifyListeners("progress", data));
    }

    private String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) digest.update(buffer, 0, read);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : digest.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private void launchInstaller(Context ctx, File apk) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            throw new Exception("설정에서 '알 수 없는 앱 설치'를 허용한 뒤 다시 시도해 줘.");
        }
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    private static String message(Exception e, String fallback) {
        String text = e.getMessage();
        return text == null || text.trim().isEmpty() ? fallback : text;
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdown();
        super.handleOnDestroy();
    }
}
