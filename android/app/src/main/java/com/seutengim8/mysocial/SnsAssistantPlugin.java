package com.seutengim8.mysocial;

import android.Manifest;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@CapacitorPlugin(
        name = "SnsAssistant",
        permissions = {
                @Permission(
                        alias = "microphone",
                        strings = { Manifest.permission.RECORD_AUDIO }
                )
        }
)
public class SnsAssistantPlugin extends Plugin {
    private static volatile String sharedText = null;

    public static void setSharedText(String text) {
        sharedText = text;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("native", true);
        ret.put("accessibility", isAccessibilityEnabled(ctx));
        ret.put("accessibilityBound", SnsAccessibilityService.isConnected());
        ret.put("overlay", Settings.canDrawOverlays(ctx));
        ret.put("mic", getPermissionState("microphone") == PermissionState.GRANTED);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        ret.put("notifications", nm != null && nm.areNotificationsEnabled());
        ret.put("voiceActive", VoiceInterpreterService.isRunning);
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            ret.put("versionName", info.versionName);
            ret.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
        } catch (Exception ignored) {
            // version info is optional
        }
        PackageInfo hookInfo = hookPackage(ctx);
        ret.put("hookInstalled", hookInfo != null);
        if (hookInfo != null) {
            ret.put("hookVersionName", hookInfo.versionName == null ? "" : hookInfo.versionName);
            ret.put("hookVersionCode", PackageInfoCompat.getLongVersionCode(hookInfo));
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        openSettings(call, new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName()));
        openSettings(call, intent);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName()));
        openSettings(call, intent);
    }

    private void openSettings(PluginCall call, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("설정 화면을 열지 못했어요.");
        }
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        call.resolve(getSettingsObject());
    }

    private JSObject getSettingsObject() {
        Context ctx = getContext();
        SharedPreferences sp = AssistantPrefs.get(ctx);
        JSObject ret = new JSObject();
        ret.put("myLang", LanguageUtil.normalize(sp.getString(AssistantPrefs.KEY_MY_LANG, "ko")));
        ret.put("partnerLang", LanguageUtil.normalize(sp.getString(AssistantPrefs.KEY_PARTNER_LANG, "en")));
        ret.put("arrivalLang", LanguageUtil.normalize(sp.getString(AssistantPrefs.KEY_ARRIVAL_LANG, "ko")));
        ret.put("allowOtherApps", sp.getBoolean(AssistantPrefs.KEY_ALLOW_OTHER_APPS, false));
        ret.put("translateAll", sp.getBoolean(AssistantPrefs.KEY_TRANSLATE_ALL, true));
        ret.put("tts", sp.getBoolean(AssistantPrefs.KEY_TTS, true));
        ret.put("toneWarn", sp.getBoolean(AssistantPrefs.KEY_TONE_WARN, true));
        return ret;
    }

    @PluginMethod
    public void setSettings(PluginCall call) {
        SharedPreferences.Editor ed = AssistantPrefs.get(getContext()).edit();
        if (call.getData().has("myLang")) {
            ed.putString(AssistantPrefs.KEY_MY_LANG, LanguageUtil.normalize(call.getString("myLang", "ko")));
        }
        if (call.getData().has("partnerLang")) {
            ed.putString(AssistantPrefs.KEY_PARTNER_LANG, LanguageUtil.normalize(call.getString("partnerLang", "en")));
        }
        if (call.getData().has("arrivalLang")) {
            ed.putString(AssistantPrefs.KEY_ARRIVAL_LANG, LanguageUtil.normalize(call.getString("arrivalLang", "ko")));
        }
        if (call.getData().has("allowOtherApps")) {
            ed.putBoolean(AssistantPrefs.KEY_ALLOW_OTHER_APPS, Boolean.TRUE.equals(call.getBoolean("allowOtherApps", false)));
        }
        if (call.getData().has("translateAll")) {
            ed.putBoolean(AssistantPrefs.KEY_TRANSLATE_ALL, Boolean.TRUE.equals(call.getBoolean("translateAll", true)));
        }
        if (call.getData().has("tts")) {
            ed.putBoolean(AssistantPrefs.KEY_TTS, Boolean.TRUE.equals(call.getBoolean("tts", true)));
        }
        if (call.getData().has("toneWarn")) {
            ed.putBoolean(AssistantPrefs.KEY_TONE_WARN, Boolean.TRUE.equals(call.getBoolean("toneWarn", true)));
        }
        ed.apply();
        SnsAccessibilityService.refreshPackageFilter();
        call.resolve(getSettingsObject());
    }

    @PluginMethod
    public void translate(PluginCall call) {
        String text = call.getString("text", "");
        String source = call.getString("source", "auto");
        String target = call.getString("target", "ko");
        if (text.trim().isEmpty()) {
            call.reject("번역할 문장이 비어 있어요.");
            return;
        }
        TranslationHelper.translate(text, source, target, (translated, src, error) -> {
            if (error != null) {
                call.reject(error);
                return;
            }
            JSObject ret = new JSObject();
            ret.put("text", translated);
            ret.put("sourceLang", src);
            ret.put("targetLang", LanguageUtil.normalize(target));
            ret.put("skipped", src != null && src.equals(LanguageUtil.normalize(target)));
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void startVoiceInterpreter(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        startVoice(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startVoice(call);
        } else {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "permission");
            call.resolve(ret);
        }
    }

    private void startVoice(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        if (!Settings.canDrawOverlays(ctx)) {
            ret.put("started", false);
            ret.put("reason", "overlay");
            call.resolve(ret);
            return;
        }
        try {
            VoiceInterpreterService.start(ctx);
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("음성 통역을 시작하지 못했어요.");
        }
    }

    @PluginMethod
    public void stopVoiceInterpreter(PluginCall call) {
        VoiceInterpreterService.stop(getContext());
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLog(PluginCall call) {
        JSArray arr = new JSArray();
        try {
            JSONArray raw = new JSONArray(ChatLog.listJson(getContext()));
            for (int i = 0; i < raw.length(); i++) {
                JSONObject o = raw.getJSONObject(i);
                JSObject item = new JSObject();
                item.put("t", o.optLong("t"));
                item.put("pkg", o.optString("pkg"));
                item.put("conv", o.optString("conv"));
                item.put("text", o.optString("text"));
                item.put("fromMe", o.optBoolean("fromMe"));
                item.put("approx", o.optBoolean("approx", false));
                arr.put(item);
            }
        } catch (Exception ignored) {
            // return empty list on malformed storage
        }
        JSObject ret = new JSObject();
        ret.put("entries", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearLog(PluginCall call) {
        ChatLog.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getSharedText(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("text", sharedText == null ? "" : sharedText);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearSharedText(PluginCall call) {
        sharedText = null;
        call.resolve();
    }

    private static final String UPDATE_BASE_URL = "https://themysocialkorea.com";
    private static final String HOOK_PACKAGE = "com.seutengim8.mysocial.hook";
    private static final String HOOK_PREFS = "mysocial_update";
    private static final String KEY_PENDING_HOOK_PATH = "pending_hook_path";
    private static final String HOOK_META_URL = UPDATE_BASE_URL + "/api/hook-version";

    private PackageInfo hookPackage(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(HOOK_PACKAGE, 0);
        } catch (Exception e) {
            return null;
        }
    }

    private String absoluteUrl(String path) {
        if (path == null || path.isEmpty()) return "";
        return path.startsWith("http") ? path : UPDATE_BASE_URL + path;
    }

    private JSONObject fetchHookMeta() {
        try {
            return fetchJson(HOOK_META_URL);
        } catch (Exception e) {
            return null;
        }
    }

    private boolean downloadVerified(String url, File target, String expectedSha) throws Exception {
        boolean cached = false;
        if (target.exists() && expectedSha != null && !expectedSha.isEmpty()) {
            try {
                cached = sha256(target).equalsIgnoreCase(expectedSha);
            } catch (Exception ignored) {
                cached = false;
            }
        }
        if (!cached) downloadFile(url, target);
        if (expectedSha != null && !expectedSha.isEmpty()) {
            String actual = sha256(target);
            if (!actual.equalsIgnoreCase(expectedSha)) {
                target.delete();
                return false;
            }
        }
        return true;
    }

    @PluginMethod
    public void checkUpdate(PluginCall call) {
        new Thread(() -> {
            try {
                Context ctx = getContext();
                PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                long currentCode = PackageInfoCompat.getLongVersionCode(info);
                String currentName = info.versionName == null ? "" : info.versionName;
                JSONObject meta = fetchJson(UPDATE_BASE_URL + "/api/app-version");
                long latestCode = meta.optLong("versionCode", 0);
                String path = meta.optString("url", "/downloads/mysocial.apk");
                String url = path.startsWith("http") ? path : UPDATE_BASE_URL + path;
                boolean installAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                        || ctx.getPackageManager().canRequestPackageInstalls();
                boolean mainUpdateAvailable = latestCode > currentCode;

                PackageInfo hookInfo = hookPackage(ctx);
                boolean hookInstalled = hookInfo != null;
                long hookInstalledCode = hookInstalled ? PackageInfoCompat.getLongVersionCode(hookInfo) : 0;
                boolean hookUpdateAvailable = false;
                JSONObject hookMeta = fetchHookMeta();

                JSObject ret = new JSObject();
                ret.put("currentVersionCode", currentCode);
                ret.put("currentVersionName", currentName);
                ret.put("versionCode", latestCode);
                ret.put("versionName", meta.optString("versionName", ""));
                ret.put("url", url);
                ret.put("sha256", meta.optString("sha256", ""));
                ret.put("size", meta.optLong("size", 0));
                ret.put("notes", meta.optString("notes", ""));
                ret.put("mainUpdateAvailable", mainUpdateAvailable);
                ret.put("hookInstalled", hookInstalled);
                ret.put("hookVersionCode", hookInstalledCode);
                ret.put("hookVersionName", hookInfo != null && hookInfo.versionName != null ? hookInfo.versionName : "");
                if (hookMeta != null) {
                    long hookLatestCode = hookMeta.optLong("versionCode", 0);
                    hookUpdateAvailable = hookInstalled && hookLatestCode > hookInstalledCode;
                    ret.put("hookLatestVersionCode", hookLatestCode);
                    ret.put("hookLatestVersionName", hookMeta.optString("versionName", ""));
                    ret.put("hookUrl", absoluteUrl(hookMeta.optString("url", "/downloads/mysocial-hook.apk")));
                    ret.put("hookSha256", hookMeta.optString("sha256", ""));
                    ret.put("hookSize", hookMeta.optLong("size", 0));
                }
                ret.put("hookUpdateAvailable", hookUpdateAvailable);
                ret.put("updateAvailable", mainUpdateAvailable || hookUpdateAvailable);
                ret.put("installAllowed", installAllowed);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("업데이트 정보를 확인하지 못했어요.");
            }
        }).start();
    }

    @PluginMethod
    public void downloadAndInstallHook(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            call.reject("INSTALL_PERMISSION_REQUIRED", "출처를 알 수 없는 앱 설치를 허용해 주세요.");
            return;
        }
        new Thread(() -> {
            try {
                JSONObject meta = fetchHookMeta();
                if (meta == null) {
                    call.reject("훅 모듈 정보를 확인하지 못했어요.");
                    return;
                }
                long latestCode = meta.optLong("versionCode", 0);
                String url = absoluteUrl(meta.optString("url", "/downloads/mysocial-hook.apk"));
                String expectedSha = meta.optString("sha256", "");
                PackageInfo installed = hookPackage(ctx);
                long installedCode = installed == null ? 0 : PackageInfoCompat.getLongVersionCode(installed);
                if (installed != null && installedCode >= latestCode) {
                    JSObject ret = new JSObject();
                    ret.put("started", false);
                    ret.put("upToDate", true);
                    ret.put("versionName", meta.optString("versionName", ""));
                    call.resolve(ret);
                    return;
                }
                File dir = new File(ctx.getFilesDir(), "hook-update");
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("훅 모듈 저장 폴더를 만들지 못했어요.");
                    return;
                }
                File apk = new File(dir, "mysocial-hook-update.apk");
                if (!downloadVerified(url, apk, expectedSha)) {
                    call.reject("훅 모듈 파일 검증에 실패했어요.");
                    return;
                }
                installApk(ctx, apk);
                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("versionName", meta.optString("versionName", ""));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("훅 모듈을 내려받지 못했어요.");
            }
        }).start();
    }

    @PluginMethod
    public void applyPendingHookUpdate(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences sp = ctx.getSharedPreferences(HOOK_PREFS, Context.MODE_PRIVATE);
        String path = sp.getString(KEY_PENDING_HOOK_PATH, "");
        JSObject ret = new JSObject();
        if (path == null || path.isEmpty()) {
            ret.put("started", false);
            call.resolve(ret);
            return;
        }
        sp.edit().remove(KEY_PENDING_HOOK_PATH).apply();
        File apk = new File(path);
        if (!apk.exists()
                || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls())) {
            ret.put("started", false);
            call.resolve(ret);
            return;
        }
        try {
            installApk(ctx, apk);
            ret.put("started", true);
        } catch (Exception e) {
            ret.put("started", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            openSettings(call, intent);
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            call.reject("INSTALL_PERMISSION_REQUIRED", "출처를 알 수 없는 앱 설치를 허용해 주세요.");
            return;
        }
        String url = call.getString("url", UPDATE_BASE_URL + "/downloads/mysocial.apk");
        String expectedSha = call.getString("sha256", "");
        boolean hookUpdate = Boolean.TRUE.equals(call.getBoolean("hookUpdate", false));
        String hookUrl = call.getString("hookUrl", "");
        String hookSha = call.getString("hookSha256", "");
        new Thread(() -> {
            try {
                File dir = new File(ctx.getCacheDir(), "update");
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("업데이트 저장 폴더를 만들지 못했어요.");
                    return;
                }
                File apk = new File(dir, "mysocial-update.apk");
                boolean cached = false;
                if (apk.exists() && expectedSha != null && !expectedSha.isEmpty()) {
                    try {
                        cached = sha256(apk).equalsIgnoreCase(expectedSha);
                    } catch (Exception ignored) {
                        cached = false;
                    }
                }
                if (!cached) downloadFile(url, apk);
                if (expectedSha != null && !expectedSha.isEmpty()) {
                    String actual = sha256(apk);
                    if (!actual.equalsIgnoreCase(expectedSha)) {
                        apk.delete();
                        call.reject("업데이트 파일 검증에 실패했어요.");
                        return;
                    }
                }
                if (hookUpdate && hookUrl != null && !hookUrl.isEmpty()) {
                    try {
                        File hookDir = new File(ctx.getFilesDir(), "hook-update");
                        if (hookDir.exists() || hookDir.mkdirs()) {
                            File hookApk = new File(hookDir, "mysocial-hook-update.apk");
                            if (downloadVerified(hookUrl, hookApk, hookSha)) {
                                ctx.getSharedPreferences(HOOK_PREFS, Context.MODE_PRIVATE).edit()
                                        .putString(KEY_PENDING_HOOK_PATH, hookApk.getAbsolutePath())
                                        .apply();
                            }
                        }
                    } catch (Exception ignored) {
                        // hook update is optional; the main app update must not be blocked by it
                    }
                }
                installApk(ctx, apk);
                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("hookPending", hookUpdate && hookUrl != null && !hookUrl.isEmpty());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("업데이트 파일을 내려받지 못했어요.");
            }
        }).start();
    }

    private JSONObject fetchJson(String urlStr) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        try {
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IllegalStateException("HTTP " + code);
            try (InputStream in = conn.getInputStream()) {
                return new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
            }
        } finally {
            conn.disconnect();
        }
    }

    private byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int n;
        while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
        return buf.toByteArray();
    }

    private void downloadFile(String urlStr, File target) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        try {
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setInstanceFollowRedirects(true);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IllegalStateException("HTTP " + code);
            long total = conn.getContentLengthLong();
            long downloaded = 0;
            int lastPercent = -1;
            try (InputStream in = conn.getInputStream();
                 OutputStream out = new FileOutputStream(target)) {
                byte[] chunk = new byte[64 * 1024];
                int n;
                while ((n = in.read(chunk)) > 0) {
                    out.write(chunk, 0, n);
                    downloaded += n;
                    if (total > 0) {
                        int percent = (int) Math.min(100, downloaded * 100 / total);
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("percent", percent);
                            notifyListeners("updateProgress", progress);
                        }
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    private String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] chunk = new byte[64 * 1024];
            int n;
            while ((n = in.read(chunk)) > 0) digest.update(chunk, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : digest.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private void installApk(Context ctx, File apk) throws Exception {
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setSize(apk.length());
        int sessionId = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(sessionId)) {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("mysocial-update.apk", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            }
            Intent result = new Intent(ctx, UpdateInstallReceiver.class)
                    .setAction(UpdateInstallReceiver.ACTION_INSTALL_RESULT);
            PendingIntent pending = PendingIntent.getBroadcast(ctx, sessionId, result,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            session.commit(pending.getIntentSender());
        }
    }

    private boolean isAccessibilityEnabled(Context ctx) {
        String enabled = Settings.Secure.getString(ctx.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (enabled == null) return false;
        String full = ctx.getPackageName() + "/" + SnsAccessibilityService.class.getName();
        String shortName = ctx.getPackageName() + "/." + SnsAccessibilityService.class.getSimpleName();
        for (String part : enabled.split(":")) {
            if (part.equalsIgnoreCase(full) || part.equalsIgnoreCase(shortName)) return true;
        }
        return false;
    }
}
