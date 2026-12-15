package com.seutengim8.mysocial;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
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
        ret.put("autoTranslate", sp.getBoolean(AssistantPrefs.KEY_AUTO_TRANSLATE, true));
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
        if (call.getData().has("autoTranslate")) {
            ed.putBoolean(AssistantPrefs.KEY_AUTO_TRANSLATE, Boolean.TRUE.equals(call.getBoolean("autoTranslate", true)));
        }
        if (call.getData().has("tts")) {
            ed.putBoolean(AssistantPrefs.KEY_TTS, Boolean.TRUE.equals(call.getBoolean("tts", true)));
        }
        if (call.getData().has("toneWarn")) {
            ed.putBoolean(AssistantPrefs.KEY_TONE_WARN, Boolean.TRUE.equals(call.getBoolean("toneWarn", true)));
        }
        ed.apply();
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
                item.put("text", o.optString("text"));
                item.put("fromMe", o.optBoolean("fromMe"));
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
