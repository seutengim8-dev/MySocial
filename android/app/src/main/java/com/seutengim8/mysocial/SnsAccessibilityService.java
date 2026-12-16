package com.seutengim8.mysocial;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class SnsAccessibilityService extends AccessibilityService {
    private static volatile boolean connected = false;
    private static volatile SnsAccessibilityService instance = null;
    private static final long DEBOUNCE_MS = 90;
    private static final long SCROLL_DEBOUNCE_MS = 100;
    private static final int SEEN_CAP = 400;
    private static final long TRANSLATED_TTL_MS = 60_000;
    private static final int MAX_NODES = 150;
    private static final int TRANSLATION_CACHE_CAP = 300;
    private static final int INLINE_BG_LIGHT = 0xFFFFFFFF;
    private static final int INLINE_BG_OUT = 0xFFD7F5DC;
    private static final int INLINE_TEXT_DARK = 0xFF111111;
    private static final int INLINE_TEXT_LIGHT = 0xFFFFFFFF;

    // Must stay in sync with android:packageNames in accessibility_service_config.xml
    static final Set<String> ALLOWED_PACKAGES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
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
    )));

    private static final Set<String> LEFT_ALIGNED_PACKAGES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "com.discord"
    )));

    private static final int[] STYLE_IN_LIGHT = {INLINE_BG_LIGHT, INLINE_TEXT_DARK};
    private static final int[] STYLE_OUT_LIGHT = {INLINE_BG_OUT, INLINE_TEXT_DARK};
    private static final int[] STYLE_OUT_KAKAO = {0xFFFEE500, 0xFF191919};
    private static final int[] STYLE_OUT_TELEGRAM = {0xFFE1FFC7, INLINE_TEXT_DARK};
    private static final int[] STYLE_OUT_INSTAGRAM = {0xFF3797F0, INLINE_TEXT_LIGHT};
    private static final int[] STYLE_IN_DISCORD = {0xFF2B2D31, 0xFFF2F3F5};
    private static final int[] STYLE_OUT_DISCORD = {0xFF5865F2, INLINE_TEXT_LIGHT};

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String, Long> seen = new LinkedHashMap<String, Long>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > SEEN_CAP;
        }
    };
    private final LinkedHashMap<String, Long> translatedSeen = new LinkedHashMap<String, Long>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > SEEN_CAP;
        }
    };
    private final LinkedHashMap<String, String> translationCache = new LinkedHashMap<String, String>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > TRANSLATION_CACHE_CAP;
        }
    };
    private final Set<String> inFlight = new HashSet<>();
    private final LinkedHashMap<String, InlineEntry> inlineEntries = new LinkedHashMap<>();
    private String inlineConv = "";
    private int convSeq = 0;
    private String inlinePkg = "";
    private boolean inlineShown = false;
    private String inlineSignature = "";
    private WindowManager overlayWm;
    private FrameLayout inlineLayer;
    private final LinkedHashMap<String, InlineView> inlineViews = new LinkedHashMap<>();
    private boolean scanScheduled = false;
    private boolean renderScheduled = false;
    private long pendingDelay = DEBOUNCE_MS;
    private String lastToneText = "";
    private boolean lastTranslateAll = true;
    private String lastMyLang = "ko";
    private String lastPartnerLang = "en";
    private String lastArrivalLang = "ko";

    private static final class InlineEntry {
        final String key;
        final Rect bounds = new Rect();
        boolean fromMe;
        String translation;

        InlineEntry(String key) {
            this.key = key;
        }
    }

    private static final class InlineView {
        final TextView tv;
        FrameLayout.LayoutParams lp;
        String text = "";
        int fg = Integer.MIN_VALUE;
        int bg = Integer.MIN_VALUE;
        int radius = -1;
        float sp = -1f;
        int left = -1;
        int top = -1;
        int width = -1;
        int minH = -1;

        InlineView(TextView tv) {
            this.tv = tv;
        }
    }

    private final Runnable scanRunnable = new Runnable() {
        @Override
        public void run() {
            scanScheduled = false;
            pendingDelay = DEBOUNCE_MS;
            scan();
        }
    };

    private final Runnable renderRunnable = new Runnable() {
        @Override
        public void run() {
            renderScheduled = false;
            renderInline();
        }
    };

    public static boolean isConnected() {
        return connected;
    }

    static WindowManager overlayWindowManager() {
        SnsAccessibilityService s = instance;
        return s == null ? null : (WindowManager) s.getSystemService(WINDOW_SERVICE);
    }

    static boolean isSupportedPackage(String pkg) {
        return pkg != null && ALLOWED_PACKAGES.contains(pkg);
    }

    // Never read these even when "SNS 외 앱도 번역" is enabled: banking/payment, SMS/OTP, dialer, settings, system UI, keyboards, launchers.
    private static final String[] SENSITIVE_HINTS = {
            "bank", "kbstar", "shinhan", "woori", "hanabank", "ibk", "nonghyup", "kbank", "toss",
            "payco", "samsungpay", "kakaopay", "naverpay", "linepay", "pay", "wallet",
            "messaging", "mms", "sms", "dialer", "telecom", "phone", "contacts",
            "settings", "systemui", "permissioncontroller", "packageinstaller", "keyguard",
            "credential", "autofill", "password", "authenticator", "otp", "securities",
            "card", "finance", "insurance", "launcher", "inputmethod", "gms", "vending",
            "documentsui", "providers", "captiveportal"
    };

    static boolean isSensitiveOtherPackage(String pkg) {
        if (pkg == null || pkg.isEmpty()) return true;
        if (pkg.equals("android") || pkg.startsWith("com.android.")) return true;
        String lower = pkg.toLowerCase();
        for (String hint : SENSITIVE_HINTS) {
            if (lower.contains(hint)) return true;
        }
        return false;
    }

    private boolean isAllowedPackage(String pkg) {
        if (pkg == null || pkg.isEmpty() || pkg.equals(getPackageName())) return false;
        if (ALLOWED_PACKAGES.contains(pkg)) return true;
        if (!AssistantPrefs.allowOtherApps(this)) return false;
        return !isSensitiveOtherPackage(pkg);
    }

    static void refreshPackageFilter() {
        SnsAccessibilityService s = instance;
        if (s != null) s.applyServiceInfo();
    }

    private void applyServiceInfo() {
        try {
            AccessibilityServiceInfo info = getServiceInfo();
            if (info == null) return;
            if (AssistantPrefs.allowOtherApps(this)) {
                // all packages; isAllowedPackage() blocks sensitive apps and non-opted-in calls
                info.packageNames = null;
            } else {
                info.packageNames = ALLOWED_PACKAGES.toArray(new String[0]);
            }
            setServiceInfo(info);
            if (!AssistantPrefs.allowOtherApps(this) && !inlinePkg.isEmpty() && !ALLOWED_PACKAGES.contains(inlinePkg)) {
                clearInline();
            }
        } catch (Exception ignored) {
            // keep existing filter on failure
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        connected = true;
        instance = this;
        scanScheduled = false;
        pendingDelay = DEBOUNCE_MS;
        ensureInlineLayer();
        applyServiceInfo();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        String pkg = event.getPackageName() == null ? "" : event.getPackageName().toString();
        if (pkg.equals(getPackageName())) {
            if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
                CharSequence cls = event.getClassName();
                String name = cls == null ? "" : cls.toString();
                if (name.startsWith(getPackageName())) clearInline();
            }
            return;
        }
        if (!isAllowedPackage(pkg)) {
            // only clear when another app opens; system/status-bar events are ignored entirely
            if (!isSensitiveOtherPackage(pkg) && event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
                clearInline();
            }
            return;
        }
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            startNewConversation(pkg);
            scheduleScan(DEBOUNCE_MS);
            return;
        }
        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            scheduleScrollScan();
            return;
        }
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED && isScrollSource(event)) {
            scheduleScrollScan();
            return;
        }
        scheduleScan(DEBOUNCE_MS);
    }

    private void startNewConversation(String pkg) {
        clearInline();
        convSeq++;
        inlineConv = pkg + "#" + convSeq;
    }

    private boolean isScrollSource(AccessibilityEvent event) {
        AccessibilityNodeInfo node = null;
        try {
            node = event.getSource();
        } catch (Exception ignored) {
            // source unavailable
        }
        int hops = 0;
        while (node != null && hops < 8) {
            if (node.isScrollable()) return true;
            CharSequence cls = node.getClassName();
            String name = cls == null ? "" : cls.toString();
            if (name.contains("RecyclerView") || name.contains("ListView")
                    || name.contains("GridView") || name.contains("ScrollView")) {
                return true;
            }
            try {
                node = node.getParent();
            } catch (Exception ignored) {
                return false;
            }
            hops++;
        }
        return false;
    }

    private void scheduleScrollScan() {
        // hide cheaply (layer only, views are reused) so translations never trail the scroll,
        // then reposition once scrolling pauses
        hideInlineVisual();
        handler.removeCallbacks(scanRunnable);
        scanScheduled = true;
        pendingDelay = SCROLL_DEBOUNCE_MS;
        handler.postDelayed(scanRunnable, SCROLL_DEBOUNCE_MS);
    }

    private void scheduleScan(long delay) {
        if (scanScheduled) {
            if (delay < pendingDelay) {
                handler.removeCallbacks(scanRunnable);
                pendingDelay = delay;
                handler.postDelayed(scanRunnable, delay);
            }
            return;
        }
        scanScheduled = true;
        pendingDelay = delay;
        handler.postDelayed(scanRunnable, delay);
    }

    @Override
    public void onInterrupt() {
        handler.removeCallbacks(scanRunnable);
        handler.removeCallbacks(renderRunnable);
        scanScheduled = false;
        renderScheduled = false;
        clearInline();
    }

    @Override
    public boolean onUnbind(Intent intent) {
        connected = false;
        instance = null;
        clearInline();
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        connected = false;
        instance = null;
        handler.removeCallbacks(scanRunnable);
        handler.removeCallbacks(renderRunnable);
        clearInlineViews();
        if (overlayWm != null && inlineLayer != null) {
            try {
                overlayWm.removeView(inlineLayer);
            } catch (Exception ignored) {
                // window already detached
            }
        }
        inlineLayer = null;
        SnsOverlayService.hide(this);
        super.onDestroy();
    }

    private void clearInline() {
        boolean hadState = !inlineEntries.isEmpty() || !inlinePkg.isEmpty() || inlineShown;
        inlineConv = "";
        if (!hadState) return;
        inlineEntries.clear();
        inlinePkg = "";
        hideInlineVisual();
        clearInlineViews();
    }

    private void hideInlineVisual() {
        inlineSignature = "";
        handler.removeCallbacks(renderRunnable);
        renderScheduled = false;
        inlineShown = false;
        if (inlineLayer != null) {
            try {
                inlineLayer.setVisibility(View.INVISIBLE);
            } catch (Exception ignored) {
                // layer detached
            }
        }
    }

    private void scheduleRender() {
        if (renderScheduled) return;
        renderScheduled = true;
        handler.postDelayed(renderRunnable, 16);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void ensureInlineLayer() {
        if (inlineLayer != null) return;
        if (overlayWm == null) overlayWm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (overlayWm == null) return;
        FrameLayout layer = new FrameLayout(this);
        layer.setClipChildren(false);
        layer.setVisibility(View.INVISIBLE);
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams();
        lp.type = WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY;
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        lp.format = PixelFormat.TRANSLUCENT;
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.width = WindowManager.LayoutParams.MATCH_PARENT;
        lp.height = WindowManager.LayoutParams.MATCH_PARENT;
        try {
            overlayWm.addView(layer, lp);
            inlineLayer = layer;
        } catch (Exception e) {
            inlineLayer = null;
        }
    }

    private GradientDrawable inlineBg(int color, int radiusPx) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(Math.max(dp(6), radiusPx));
        return bg;
    }

    private TextView createInlineView() {
        TextView tv = new TextView(this);
        tv.setTextColor(INLINE_TEXT_DARK);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        tv.setTypeface(Typeface.DEFAULT);
        tv.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        tv.setIncludeFontPadding(false);
        tv.setLineSpacing(0, 1.06f);
        tv.setMaxLines(12);
        tv.setEllipsize(TextUtils.TruncateAt.END);
        tv.setPadding(dp(7), dp(2), dp(7), dp(2));
        tv.setBackground(inlineBg(INLINE_BG_LIGHT, dp(18)));
        return tv;
    }

    private void applyInline(ArrayList<String> keys, ArrayList<String> texts,
                             ArrayList<Integer> bgColors, ArrayList<Integer> textColors,
                             ArrayList<Integer> origLens, int[] bounds) {
        ensureInlineLayer();
        if (inlineLayer == null) return;
        int n = keys == null || texts == null || bounds == null ? 0 : keys.size();
        if (n == 0 || texts.size() < n || bounds.length < n * 4
                || bgColors == null || bgColors.size() < n
                || textColors == null || textColors.size() < n) {
            hideInlineVisual();
            return;
        }
        LinkedHashMap<String, Integer> wanted = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) wanted.put(keys.get(i), i);
        Iterator<Map.Entry<String, InlineView>> it = inlineViews.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, InlineView> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                try {
                    inlineLayer.removeView(e.getValue().tv);
                } catch (Exception ignored) {
                    // already detached
                }
                it.remove();
            }
        }
        int screenH = getResources().getDisplayMetrics().heightPixels;
        float density = getResources().getDisplayMetrics().density;
        int[] origin = new int[2];
        inlineLayer.getLocationOnScreen(origin);
        for (int i = 0; i < n; i++) {
            String key = keys.get(i);
            String text = texts.get(i);
            InlineView iv = inlineViews.get(key);
            if (iv == null) {
                TextView created = createInlineView();
                iv = new InlineView(created);
                inlineLayer.addView(created);
                inlineViews.put(key, iv);
            }
            TextView tv = iv.tv;
            int rawLeft = bounds[i * 4];
            int rawTop = bounds[i * 4 + 1];
            int rawRight = bounds[i * 4 + 2];
            int rawBottom = bounds[i * 4 + 3];
            int origH = Math.max(dp(22), rawBottom - rawTop);
            int origW = Math.max(dp(28), rawRight - rawLeft);
            float heightDp = origH / density;
            float textSp = Math.max(12f, Math.min(16.2f, heightDp * 0.39f));
            int origLen = origLens != null && origLens.size() > i ? origLens.get(i) : 0;
            if (origLen > 0 && text.length() > origLen * 1.6) textSp = Math.max(11f, textSp * 0.86f);
            else if (origLen > 0 && text.length() > origLen * 1.2) textSp = Math.max(11.5f, textSp * 0.93f);
            int fg = textColors.get(i);
            int bg = bgColors.get(i);
            int radius = Math.min(dp(20), Math.max(dp(8), origH / 2));
            int left = Math.max(0, rawLeft - origin[0]);
            int top = Math.min(Math.max(0, rawTop - origin[1]), Math.max(0, screenH - dp(24)));

            if (!text.equals(iv.text)) {
                iv.text = text;
                tv.setText(text);
            }
            if (fg != iv.fg) {
                iv.fg = fg;
                tv.setTextColor(fg);
            }
            if (Math.abs(textSp - iv.sp) > 0.05f) {
                iv.sp = textSp;
                tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSp);
            }
            if (bg != iv.bg || radius != iv.radius) {
                iv.bg = bg;
                iv.radius = radius;
                tv.setBackground(inlineBg(bg, radius));
            }
            if (origH != iv.minH) {
                iv.minH = origH;
                tv.setMinHeight(origH);
            }
            if (left != iv.left || top != iv.top || origW != iv.width) {
                if (iv.lp == null) {
                    iv.lp = new FrameLayout.LayoutParams(origW, FrameLayout.LayoutParams.WRAP_CONTENT);
                    iv.lp.leftMargin = left;
                    iv.lp.topMargin = top;
                    tv.setLayoutParams(iv.lp);
                } else {
                    iv.lp.width = origW;
                    iv.lp.leftMargin = left;
                    iv.lp.topMargin = top;
                    tv.setLayoutParams(iv.lp);
                }
                iv.left = left;
                iv.top = top;
                iv.width = origW;
            }
        }
        try {
            if (inlineLayer.getVisibility() != View.VISIBLE) inlineLayer.setVisibility(View.VISIBLE);
        } catch (Exception ignored) {
            // layer detached
        }
    }

    private void clearInlineViews() {
        if (inlineLayer != null) {
            for (InlineView iv : inlineViews.values()) {
                try {
                    inlineLayer.removeView(iv.tv);
                } catch (Exception ignored) {
                    // already detached
                }
            }
        }
        inlineViews.clear();
    }

    private int[] presetStyle(String pkg, boolean fromMe) {
        if ("com.discord".equals(pkg)) return fromMe ? STYLE_OUT_DISCORD : STYLE_IN_DISCORD;
        if (!fromMe) return STYLE_IN_LIGHT;
        if ("com.kakao.talk".equals(pkg)) return STYLE_OUT_KAKAO;
        if (pkg != null && pkg.startsWith("org.telegram.")) return STYLE_OUT_TELEGRAM;
        if ("com.instagram.android".equals(pkg)) return STYLE_OUT_INSTAGRAM;
        return STYLE_OUT_LIGHT;
    }

    private boolean isFromMe(String pkg, Rect bounds, int screenWidth) {
        if (LEFT_ALIGNED_PACKAGES.contains(pkg)) {
            // left-aligned apps: own messages have no avatar gutter
            return bounds.left <= dp(34);
        }
        int leftGap = Math.max(0, bounds.left);
        int rightGap = Math.max(0, screenWidth - bounds.right);
        return leftGap > rightGap + dp(8);
    }

    private void scan() {
        AccessibilityNodeInfo root;
        try {
            root = getRootInActiveWindow();
        } catch (Exception e) {
            return;
        }
        if (root == null) return;
        String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
        if (!isAllowedPackage(pkg)) {
            clearInline();
            return;
        }
        boolean snsApp = ALLOWED_PACKAGES.contains(pkg);
        if (inlineConv.isEmpty() || !inlineConv.startsWith(pkg + "#")) {
            convSeq++;
            inlineConv = pkg + "#" + convSeq;
        }
        final String conv = inlineConv;

        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        List<AccessibilityNodeInfo> leaves = new ArrayList<>();
        collect(root, leaves, 0);
        long now = System.currentTimeMillis();
        pruneSeen(now);

        String myLang = AssistantPrefs.myLang(this);
        String partnerLang = AssistantPrefs.partnerLang(this);
        String arrivalLang = AssistantPrefs.arrivalLang(this);
        boolean autoTranslate = AssistantPrefs.autoTranslate(this);
        boolean translateAll = AssistantPrefs.translateAll(this);
        Rect bounds = new Rect();
        boolean added = false;

        if (translateAll != lastTranslateAll || !myLang.equals(lastMyLang) || !partnerLang.equals(lastPartnerLang)
                || !arrivalLang.equals(lastArrivalLang)) {
            lastTranslateAll = translateAll;
            lastMyLang = myLang;
            lastPartnerLang = partnerLang;
            lastArrivalLang = arrivalLang;
            translatedSeen.clear();
            translationCache.clear();
            inFlight.clear();
            inlineEntries.clear();
            inlinePkg = "";
            hideInlineVisual();
        }
        if (!translateAll) {
            if (!inlinePkg.isEmpty() || !inlineEntries.isEmpty()) {
                inlineEntries.clear();
                inlinePkg = "";
            }
            hideInlineVisual();
        } else if (!pkg.equals(inlinePkg)) {
            inlineEntries.clear();
            inlinePkg = pkg;
            hideInlineVisual();
        }
        Set<String> present = translateAll ? new HashSet<String>() : null;

        if (snsApp) checkTypingTone(root, pkg);

        for (AccessibilityNodeInfo node : leaves) {
            CharSequence cs = node.getText();
            if (cs == null) continue;
            String text = cs.toString().trim();
            if (!looksLikeMessage(text)) continue;

            node.getBoundsInScreen(bounds);
            if (bounds.width() <= 0 || bounds.height() <= 0) continue;
            // only chat apps have "my" vs "partner" bubbles; other apps translate everything to the arrival language
            boolean fromMe = snsApp && isFromMe(pkg, bounds, screenWidth);

            if (snsApp) {
                String key = pkg + "|" + text;
                if (!seen.containsKey(key)) {
                    seen.put(key, now);
                    ChatLog.add(this, now, pkg, conv, text, fromMe, true);
                    added = true;
                }
            }

            if (!translateAll && (!autoTranslate || fromMe)) continue;
            String target = fromMe ? (translateAll ? partnerLang : myLang) : arrivalLang;
            if (target == null || target.isEmpty()) continue;
            String detected = LanguageUtil.detect(text, LanguageUtil.isLatin(partnerLang) ? partnerLang : "en");
            if (detected == null || detected.equals(target)) continue;
            if (!LanguageUtil.isSupported(detected) || !LanguageUtil.isSupported(target)) continue;

            if (translateAll) {
                final String cacheKey = text + "|" + target;
                present.add(cacheKey);
                InlineEntry entry = inlineEntries.get(cacheKey);
                if (entry == null) {
                    entry = new InlineEntry(cacheKey);
                    inlineEntries.put(cacheKey, entry);
                }
                entry.fromMe = fromMe;
                entry.bounds.set(bounds);
                String cached = translationCache.get(cacheKey);
                if (cached != null) {
                    entry.translation = cached;
                    continue;
                }
                if (inFlight.contains(cacheKey)) continue;
                inFlight.add(cacheKey);
                final String finalText = text;
                final String finalPkg = pkg;
                TranslationHelper.translate(text, detected, target, (translated, src, error) -> {
                    inFlight.remove(cacheKey);
                    if (error != null || translated == null) return;
                    String clean = translated.trim();
                    if (clean.isEmpty() || clean.equals(finalText.trim())) return;
                    translationCache.put(cacheKey, clean);
                    InlineEntry e = inlineEntries.get(cacheKey);
                    if (e != null) e.translation = clean;
                    if (AssistantPrefs.translateAll(SnsAccessibilityService.this) && finalPkg.equals(inlinePkg)) {
                        scheduleRender();
                    }
                });
            } else {
                String transKey = pkg + "|" + text + "|" + target;
                Long prevTrans = translatedSeen.get(transKey);
                if (prevTrans != null && now - prevTrans < TRANSLATED_TTL_MS) continue;
                translatedSeen.put(transKey, now);

                final String finalText = text;
                TranslationHelper.translate(text, detected, target, (translated, src, error) -> {
                    if (error != null || translated == null) return;
                    if (translated.trim().equals(finalText.trim())) return;
                    SnsOverlayService.showTranslation(getApplicationContext(), pkg, finalText, translated);
                });
            }
        }

        if (translateAll) {
            inlineEntries.keySet().retainAll(present);
            scheduleRender();
        }

        if (added) {
            RealtimeAnalyzer.TempResult temp = RealtimeAnalyzer.analyzeTemperature(ChatLog.recent(this, conv, 40));
            SnsOverlayService.showLiveState(getApplicationContext(), temp.temperature, temp.icon, temp.label);
        }
    }

    private void renderInline() {
        if (!AssistantPrefs.translateAll(this)) {
            hideInlineVisual();
            return;
        }
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        ArrayList<String> keys = new ArrayList<>();
        ArrayList<String> texts = new ArrayList<>();
        ArrayList<Integer> bgColors = new ArrayList<>();
        ArrayList<Integer> textColors = new ArrayList<>();
        ArrayList<Integer> origLens = new ArrayList<>();
        List<Integer> rects = new ArrayList<>();
        for (Map.Entry<String, InlineEntry> en : inlineEntries.entrySet()) {
            InlineEntry entry = en.getValue();
            if (entry.translation == null || entry.translation.isEmpty()) continue;
            Rect r = entry.bounds;
            if (r.right <= 0 || r.bottom <= 0 || r.left >= screenW || r.top >= screenH) continue;
            int[] style = presetStyle(inlinePkg, entry.fromMe);
            int bar = entry.key.lastIndexOf('|');
            keys.add(entry.key);
            texts.add(entry.translation);
            bgColors.add(style[0]);
            textColors.add(style[1]);
            origLens.add(bar > 0 ? bar : 0);
            rects.add(r.left);
            rects.add(r.top);
            rects.add(r.right);
            rects.add(r.bottom);
        }
        if (keys.isEmpty()) {
            hideInlineVisual();
            return;
        }
        int[] bounds = new int[rects.size()];
        for (int i = 0; i < bounds.length; i++) bounds[i] = rects.get(i);
        String signature = keys + "|" + texts + "|" + bgColors + "|" + textColors + "|" + Arrays.toString(bounds);
        if (signature.equals(inlineSignature) && inlineShown) return;
        inlineSignature = signature;
        inlineShown = true;
        applyInline(keys, texts, bgColors, textColors, origLens, bounds);
    }

    private void checkTypingTone(AccessibilityNodeInfo root, String pkg) {
        if (!AssistantPrefs.toneWarn(this)) {
            lastToneText = "";
            return;
        }
        String typed = findEditableText(root, 0);
        if (typed == null) {
            lastToneText = "";
            return;
        }
        String text = typed.trim();
        if (text.length() < 2) {
            lastToneText = "";
            return;
        }
        if (text.equals(lastToneText)) return;
        lastToneText = text;
        RealtimeAnalyzer.ToneResult res = RealtimeAnalyzer.analyzeTone(text);
        if ("safe".equals(res.level)) {
            SnsOverlayService.dismissTone(getApplicationContext());
            return;
        }
        SnsOverlayService.showTone(getApplicationContext(), pkg, res.level, res.score, res.label, res.suggestion, res.softened);
    }

    private String findEditableText(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 24) return null;
        if (node.isPassword()) return null;
        if (node.isEditable()) {
            CharSequence cs = node.getText();
            if (cs != null) {
                String s = cs.toString().trim();
                if (!s.isEmpty()) return s;
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            String found = findEditableText(child, depth + 1);
            if (found != null) return found;
        }
        return null;
    }

    private void collect(AccessibilityNodeInfo node, List<AccessibilityNodeInfo> out, int depth) {
        if (node == null || depth > 24 || out.size() >= MAX_NODES) return;
        if (node.isPassword()) return;
        int count = node.getChildCount();
        boolean hasTextChild = false;
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            if (child.getChildCount() > 0) hasTextChild = true;
            collect(child, out, depth + 1);
            if (out.size() >= MAX_NODES) break;
        }
        if (hasTextChild) return;
        if (!node.isVisibleToUser()) return;
        if (node.isEditable()) return;
        if (node.getText() == null || node.getText().length() == 0) return;
        CharSequence cls = node.getClassName();
        if (cls != null && cls.toString().contains("EditText")) return;
        if (!insideMessageList(node)) return;
        out.add(node);
    }

    private boolean insideMessageList(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo cur = node.getParent();
        int hops = 0;
        while (cur != null && hops < 12) {
            if (cur.isScrollable()) return true;
            CharSequence cls = cur.getClassName();
            String name = cls == null ? "" : cls.toString();
            if (name.contains("RecyclerView") || name.contains("ListView")
                    || name.contains("GridView") || name.contains("ScrollView")) {
                return true;
            }
            cur = cur.getParent();
            hops++;
        }
        return false;
    }

    private boolean looksLikeMessage(String text) {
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
        return true;
    }

    private void pruneSeen(long now) {
        List<String> stale = new ArrayList<>();
        for (Map.Entry<String, Long> e : translatedSeen.entrySet()) {
            if (now - e.getValue() > TRANSLATED_TTL_MS) stale.add(e.getKey());
            else break;
        }
        for (String k : stale) translatedSeen.remove(k);
    }
}
