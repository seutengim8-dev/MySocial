package com.seutengim8.mysocial;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MySocialUpdater")
public class MySocialUpdaterPlugin extends Plugin {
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
}
