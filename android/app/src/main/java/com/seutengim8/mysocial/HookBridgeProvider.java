package com.seutengim8.mysocial;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.Process;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

// Local bridge for the optional LSPosed hook module: returns settings and on-device translations
// synchronously. Only scoped SNS app UIDs may call it; no network involved.
public class HookBridgeProvider extends ContentProvider {
    private static final long TIMEOUT_MS = 8000;
    private static final int CACHE_CAP = 200;
    private final Map<String, String> cache = Collections.synchronizedMap(new LinkedHashMap<String, String>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > CACHE_CAP;
        }
    });

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        return handle(method, extras);
    }

    @Override
    public Bundle call(String authority, String method, String arg, Bundle extras) {
        return handle(method, extras);
    }

    private boolean isAllowedCaller() {
        int uid = Binder.getCallingUid();
        if (uid == Process.myUid()) return false;
        Context ctx = getContext();
        if (ctx == null) return false;
        String[] pkgs = ctx.getPackageManager().getPackagesForUid(uid);
        if (pkgs == null) return false;
        for (String pkg : pkgs) {
            if (SnsAccessibilityService.ALLOWED_PACKAGES.contains(pkg)) return true;
        }
        return false;
    }

    private Bundle handle(String method, Bundle extras) {
        if (!isAllowedCaller()) throw new SecurityException("caller not allowed");
        Bundle out = new Bundle();
        if (getContext() == null) {
            out.putBoolean("enabled", false);
            return out;
        }
        if ("config".equals(method)) {
            out.putBoolean("enabled", AssistantPrefs.translateAll(getContext()));
            out.putString("myLang", AssistantPrefs.myLang(getContext()));
            out.putString("partnerLang", AssistantPrefs.partnerLang(getContext()));
            out.putString("arrivalLang", AssistantPrefs.arrivalLang(getContext()));
            return out;
        }
        if ("translate".equals(method)) {
            if (!AssistantPrefs.translateAll(getContext())) {
                out.putBoolean("enabled", false);
                return out;
            }
            out.putBoolean("enabled", true);
            String text = extras == null ? null : extras.getString("text");
            String target = extras == null ? null : extras.getString("target");
            if (target == null || target.trim().isEmpty()) target = AssistantPrefs.arrivalLang(getContext());
            if (text == null || text.trim().isEmpty()) return out;
            String key = text + "|" + target;
            String cached = cache.get(key);
            if (cached != null) {
                out.putString("translated", cached);
                return out;
            }
            final CountDownLatch latch = new CountDownLatch(1);
            final AtomicReference<String> ref = new AtomicReference<>();
            TranslationHelper.translate(text, "auto", target, (translated, src, error) -> {
                if (error == null && translated != null) ref.set(translated.trim());
                latch.countDown();
            });
            try {
                latch.await(TIMEOUT_MS, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
                // fall through with what we have
            }
            String tr = ref.get();
            if (tr != null && !tr.isEmpty() && !tr.equals(text.trim())) {
                cache.put(key, tr);
                out.putString("translated", tr);
            }
            return out;
        }
        return out;
    }
}
