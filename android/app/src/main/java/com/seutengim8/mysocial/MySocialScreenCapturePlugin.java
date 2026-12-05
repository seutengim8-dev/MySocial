package com.seutengim8.mysocial;

import android.app.Activity;
import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.util.Base64;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "MySocialScreenCapture",
        permissions = @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "audioCapture")
)
public class MySocialScreenCapturePlugin extends Plugin {
    private static final String AUDIO_CAPTURE_PERMISSION = "audioCapture";
    private volatile boolean captureStarted;

    @PluginMethod
    public void start(PluginCall call) {
        if (captureStarted) {
            call.resolve();
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                getPermissionState(AUDIO_CAPTURE_PERMISSION) != PermissionState.GRANTED) {
            requestPermissionForAlias(AUDIO_CAPTURE_PERMISSION, call, "audioCapturePermissionResult");
            return;
        }

        requestScreenCapture(call);
    }

    @PermissionCallback
    private void audioCapturePermissionResult(PluginCall call) {
        requestScreenCapture(call);
    }

    private void requestScreenCapture(PluginCall call) {
        MediaProjectionManager manager = (MediaProjectionManager) getContext()
                .getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("이 기기에서 화면 캡처 서비스를 사용할 수 없어.");
            return;
        }

        startActivityForResult(call, manager.createScreenCaptureIntent(), "screenCaptureResult");
    }

    @ActivityCallback
    private void screenCaptureResult(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("화면 공유가 취소됐어.");
            return;
        }

        ScreenCaptureEvents.onFrame = (bytes, width, height, mime) -> {
            JSObject payload = new JSObject();
            payload.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            payload.put("width", width);
            payload.put("height", height);
            payload.put("mime", mime);
            notifyListeners("frame", payload);
        };
        ScreenCaptureEvents.onAudioFrame = (bytes, sampleRate, channels) -> {
            JSObject payload = new JSObject();
            payload.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            payload.put("sampleRate", sampleRate);
            payload.put("channels", channels);
            notifyListeners("audioFrame", payload);
        };
        ScreenCaptureEvents.onAudioState = available -> {
            JSObject payload = new JSObject();
            payload.put("available", available);
            notifyListeners("audioState", payload);
        };
        ScreenCaptureEvents.onEnded = () -> {
            captureStarted = false;
            setKeepScreenOn(false);
            notifyListeners("ended", new JSObject());
        };
        ScreenCaptureEvents.onError = message -> {
            captureStarted = false;
            setKeepScreenOn(false);
            JSObject payload = new JSObject();
            payload.put("message", message);
            notifyListeners("captureError", payload);
        };

        Intent serviceIntent = new Intent(getContext(), MySocialScreenCaptureService.class)
                .putExtra(MySocialScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode())
                .putExtra(MySocialScreenCaptureService.EXTRA_RESULT_DATA, data);
        try {
            ContextCompat.startForegroundService(getContext(), serviceIntent);
            captureStarted = true;
            setKeepScreenOn(true);
            call.resolve();
        } catch (RuntimeException error) {
            ScreenCaptureEvents.clear();
            call.reject("화면 캡처 서비스를 시작하지 못했어.", null, error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ScreenCaptureEvents.clear();
        getContext().stopService(new Intent(getContext(), MySocialScreenCaptureService.class));
        captureStarted = false;
        setKeepScreenOn(false);
        call.resolve();
    }

    // 화면 공유 중에는 화면이 꺼지지 않게 해서, 잠금/절전으로 캡처가 끊기는 일을 줄인다.
    private void setKeepScreenOn(boolean on) {
        Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } catch (RuntimeException ignored) {
                // Activity may already be finishing.
            }
        });
    }
}
