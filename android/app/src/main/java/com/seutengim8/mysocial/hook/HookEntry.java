package com.seutengim8.mysocial.hook;

import android.app.Activity;
import android.app.AndroidAppHelper;
import android.app.Application;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewParent;
import android.widget.Button;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import de.robv.android.xposed.IXposedHookLoadPackage;
import de.robv.android.xposed.XC_MethodHook;
import de.robv.android.xposed.XposedBridge;
import de.robv.android.xposed.XposedHelpers;
import de.robv.android.xposed.callbacks.XC_LoadPackage;

public final class HookEntry implements IXposedHookLoadPackage {
    // Must stay in sync with res/values/arrays.xml xposed_scope
    private static final Set<String> SCOPE = new HashSet<>(Arrays.asList(
            "com.kakao.talk",
            "jp.naver.line.android",
            "com.discord",
            "org.telegram.messenger",
            "org.telegram.messenger.web",
            "com.whatsapp",
            "com.whatsapp.w4b",
            "com.instagram.android",
            "com.facebook.orca",
            "com.facebook.katana",
            "com.Slack",
            "com.microsoft.teams",
            "com.nhn.android.band"
    ));

    private static final Uri BRIDGE = Uri.parse("content://com.seutengim8.mysocial.hook");
    private static final ThreadLocal<Boolean> INTERNAL = ThreadLocal.withInitial(() -> Boolean.FALSE);
    private static final WeakHashMap<TextView, String> ORIGINALS = new WeakHashMap<>();
    private static final WeakHashMap<TextView, Integer> GENERATION = new WeakHashMap<>();
    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "mysocial-hook");
        t.setDaemon(true);
        return t;
    });
    private static volatile boolean active = true;
    private static Handler mainHandler;
    private static int genSeq = 0;

    @Override
    public void handleLoadPackage(XC_LoadPackage.LoadPackageParam lpparam) {
        if (!SCOPE.contains(lpparam.packageName)) return;
        mainHandler = new Handler(Looper.getMainLooper());
        try {
            XposedHelpers.findAndHookMethod("android.app.Activity", lpparam.classLoader, "onResume", new XC_MethodHook() {
                @Override
                protected void afterHookedMethod(MethodHookParam param) {
                    active = true;
                    reapplyAll();
                }
            });
            XposedHelpers.findAndHookMethod("android.app.Activity", lpparam.classLoader, "onPause", new XC_MethodHook() {
                @Override
                protected void afterHookedMethod(MethodHookParam param) {
                    // Leaving the chat app (e.g. opening a banking app) pauses hooks and restores original text.
                    active = false;
                    restoreAll();
                }
            });
            XposedHelpers.findAndHookMethod(TextView.class, "setText", CharSequence.class, TextView.BufferType.class, new XC_MethodHook() {
                @Override
                protected void afterHookedMethod(MethodHookParam param) {
                    if (Boolean.TRUE.equals(INTERNAL.get())) return;
                    if (!active) return;
                    TextView tv = (TextView) param.thisObject;
                    CharSequence cs = (CharSequence) param.args[0];
                    if (cs == null) return;
                    String text = cs.toString().trim();
                    if (!shouldTranslate(tv, text)) return;
                    enqueue(tv, text);
                }
            });
        } catch (Throwable t) {
            XposedBridge.log("MySocial hook init failed: " + t);
        }
    }

    private static void enqueue(TextView tv, String original) {
        int gen = ++genSeq;
        GENERATION.put(tv, gen);
        ORIGINALS.put(tv, original);
        EXEC.execute(() -> {
            String translated = translate(original);
            if (translated == null || translated.isEmpty() || translated.equals(original)) return;
            mainHandler.post(() -> {
                if (!active) return;
                Integer cur = GENERATION.get(tv);
                if (cur == null || cur != gen) return;
                CharSequence now = tv.getText();
                if (now == null || !original.equals(now.toString().trim())) return;
                INTERNAL.set(true);
                try {
                    tv.setText(translated);
                } catch (Throwable ignored) {
                    // view detached
                } finally {
                    INTERNAL.set(false);
                }
            });
        });
    }

    private static void reapplyAll() {
        if (mainHandler == null) return;
        List<Map.Entry<TextView, String>> snapshot = new ArrayList<>(ORIGINALS.entrySet());
        for (Map.Entry<TextView, String> e : snapshot) {
            TextView tv = e.getKey();
            String orig = e.getValue();
            if (tv == null || orig == null || !tv.isAttachedToWindow()) continue;
            CharSequence now = tv.getText();
            if (now != null && orig.equals(now.toString().trim())) enqueue(tv, orig);
        }
    }

    private static void restoreAll() {
        if (mainHandler == null) return;
        GENERATION.clear();
        INTERNAL.set(true);
        try {
            List<Map.Entry<TextView, String>> snapshot = new ArrayList<>(ORIGINALS.entrySet());
            for (Map.Entry<TextView, String> e : snapshot) {
                TextView tv = e.getKey();
                String orig = e.getValue();
                if (tv == null || orig == null) continue;
                try {
                    CharSequence now = tv.getText();
                    if (now != null && !orig.equals(now.toString().trim())) tv.setText(orig);
                } catch (Throwable ignored) {
                    // view detached
                }
            }
        } finally {
            INTERNAL.set(false);
        }
    }

    private static String translate(String text) {
        Application app = AndroidAppHelper.currentApplication();
        if (app == null) return null;
        try {
            Bundle args = new Bundle();
            args.putString("text", text);
            Bundle res = app.getContentResolver().call(BRIDGE, "translate", null, args);
            if (res == null || !res.getBoolean("enabled", true)) return null;
            return res.getString("translated");
        } catch (Throwable t) {
            return null;
        }
    }

    private static boolean shouldTranslate(TextView tv, String text) {
        if (tv == null || text == null) return false;
        if (tv instanceof EditText || tv instanceof Button || tv instanceof CompoundButton) return false;
        String cls = tv.getClass().getName();
        if (cls.contains("EditText") || cls.contains("Button") || cls.contains("CheckBox") || cls.contains("Switch")) return false;
        if (text.length() < 2 || text.length() > 1000) return false;
        boolean hasLetter = false;
        for (int i = 0; i < text.length(); i++) {
            if (Character.isLetter(text.charAt(i))) {
                hasLetter = true;
                break;
            }
        }
        if (!hasLetter) return false;
        if (text.matches("^[\\d\\s:/.\\-]+$")) return false;
        if (text.matches("^(오전|오후|AM|PM)?\\s*\\d{1,2}:\\d{2}(\\s*(오전|오후|AM|PM))?$")) return false;
        if (text.matches("^\\d{4}[.\\-/]\\d{1,2}[.\\-/]\\d{1,2}.*$")) return false;
        if (text.equals("읽음") || text.equals("전송") || text.equals("전송 중") || text.equals("편집")) return false;
        return insideMessageList(tv);
    }

    private static boolean insideMessageList(TextView tv) {
        ViewParent p = tv.getParent();
        int hops = 0;
        while (p != null && hops < 12) {
            if (p instanceof android.widget.ScrollView || p instanceof android.widget.ListView || p instanceof android.widget.GridView) {
                return true;
            }
            if (p instanceof View) {
                String cn = p.getClass().getName();
                if (cn.contains("RecyclerView") || cn.contains("ScrollView") || cn.contains("ListView")) return true;
            }
            p = p.getParent();
            hops++;
        }
        return false;
    }
}
