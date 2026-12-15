package com.seutengim8.mysocial;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ColorSpace;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Display;
import android.view.Gravity;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class SnsAccessibilityService extends AccessibilityService {
    private static volatile boolean connected = false;
    private static volatile SnsAccessibilityService instance = null;
    private static final long DEBOUNCE_MS = 320;
    private static final long SCROLL_DEBOUNCE_MS = 120;
    private static final int SEEN_CAP = 300;
    private static final long SEEN_TTL_MS = 60_000;
    private static final int MAX_NODES = 150;
    private static final int TRANSLATION_CACHE_CAP = 300;
    private static final int DEFAULT_INLINE_BG = 0xFF14131F;
    private static final int DEFAULT_INLINE_TEXT = 0xFFFFFFFF;
    private static final long SCREENSHOT_MIN_INTERVAL_MS = 350;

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
    private final LinkedHashMap<String, int[]> styleCache = new LinkedHashMap<String, int[]>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, int[]> eldest) {
            return size() > TRANSLATION_CACHE_CAP;
        }
    };
    private Bitmap lastShot;
    private long lastShotAt = 0L;
    private boolean shotPending = false;
    private final Runnable styleRefreshRunnable = new Runnable() {
        @Override
        public void run() {
            if (!shotPending) return;
            captureStyles();
        }
    };
    private final Runnable shotTimeoutRunnable = new Runnable() {
        @Override
        public void run() {
            if (!shotPending) return;
            shotPending = false;
            applyFallbackStyles();
            renderInline();
        }
    };

    private void applyFallbackStyles() {
        for (InlineEntry e : inlineEntries.values()) {
            if (!e.styled) {
                e.bgColor = DEFAULT_INLINE_BG;
                e.textColor = DEFAULT_INLINE_TEXT;
                e.styled = true;
            }
        }
    }
    private String inlinePkg = "";
    private boolean inlineShown = false;
    private String inlineSignature = "";
    private WindowManager overlayWm;
    private FrameLayout inlineLayer;
    private final LinkedHashMap<String, TextView> inlineViews = new LinkedHashMap<>();
    private boolean scanScheduled = false;
    private long pendingDelay = DEBOUNCE_MS;
    private String lastToneText = "";
    private boolean lastTranslateAll = true;
    private String lastMyLang = "ko";
    private String lastPartnerLang = "en";

    private static final class InlineEntry {
        final String key;
        final Rect bounds = new Rect();
        String translation;
        String styleKey;
        int bgColor = DEFAULT_INLINE_BG;
        int textColor = DEFAULT_INLINE_TEXT;
        boolean styled = false;

        InlineEntry(String key) {
            this.key = key;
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

    public static boolean isConnected() {
        return connected;
    }

    static WindowManager overlayWindowManager() {
        SnsAccessibilityService s = instance;
        return s == null ? null : (WindowManager) s.getSystemService(WINDOW_SERVICE);
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        connected = true;
        instance = this;
        scanScheduled = false;
        pendingDelay = DEBOUNCE_MS;
        ensureInlineLayer();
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
        if (shouldIgnorePackage(pkg)) {
            // status-bar content changes fire constantly; only clear when another ignored app opens
            if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) clearInline();
            return;
        }
        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            hideInlineVisual();
            scheduleScan(SCROLL_DEBOUNCE_MS);
            return;
        }
        scheduleScan(DEBOUNCE_MS);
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
        scanScheduled = false;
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

    private boolean shouldIgnorePackage(String pkg) {
        if (pkg == null || pkg.isEmpty()) return true;
        String self = getPackageName();
        return pkg.equals(self)
                || pkg.equals("com.android.systemui")
                || pkg.equals("com.android.settings")
                || pkg.startsWith("com.android.providers");
    }

    private void clearInline() {
        handler.removeCallbacks(styleRefreshRunnable);
        handler.removeCallbacks(shotTimeoutRunnable);
        shotPending = false;
        if (inlineEntries.isEmpty() && inlinePkg.isEmpty() && !inlineShown) return;
        inlineEntries.clear();
        inlinePkg = "";
        hideInlineVisual();
    }

    private void hideInlineVisual() {
        inlineSignature = "";
        if (!inlineShown) return;
        inlineShown = false;
        clearInlineViews();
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

    private GradientDrawable inlineBg(int color) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(18));
        return bg;
    }

    private TextView createInlineView() {
        TextView tv = new TextView(this);
        tv.setTextColor(DEFAULT_INLINE_TEXT);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        tv.setTypeface(Typeface.DEFAULT);
        tv.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        tv.setMaxLines(3);
        tv.setEllipsize(TextUtils.TruncateAt.END);
        tv.setPadding(dp(6), dp(2), dp(6), dp(2));
        tv.setBackground(inlineBg(DEFAULT_INLINE_BG));
        return tv;
    }

    private void applyInline(ArrayList<String> keys, ArrayList<String> texts,
                             ArrayList<Integer> bgColors, ArrayList<Integer> textColors, int[] bounds) {
        ensureInlineLayer();
        if (inlineLayer == null) return;
        int n = keys == null || texts == null || bounds == null ? 0 : keys.size();
        if (n == 0 || texts.size() < n || bounds.length < n * 4
                || bgColors == null || bgColors.size() < n
                || textColors == null || textColors.size() < n) {
            clearInlineViews();
            return;
        }
        LinkedHashMap<String, Integer> wanted = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) wanted.put(keys.get(i), i);
        Iterator<Map.Entry<String, TextView>> it = inlineViews.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, TextView> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                try {
                    inlineLayer.removeView(e.getValue());
                } catch (Exception ignored) {
                    // already detached
                }
                it.remove();
            }
        }
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int[] origin = new int[2];
        inlineLayer.getLocationOnScreen(origin);
        for (int i = 0; i < n; i++) {
            String key = keys.get(i);
            TextView tv = inlineViews.get(key);
            if (tv == null) {
                tv = createInlineView();
                inlineLayer.addView(tv);
                inlineViews.put(key, tv);
            }
            tv.setText(texts.get(i));
            tv.setTextColor(textColors.get(i));
            tv.setBackground(inlineBg(bgColors.get(i)));
            int rawLeft = bounds[i * 4];
            int rawTop = bounds[i * 4 + 1];
            int rawRight = bounds[i * 4 + 2];
            int rawBottom = bounds[i * 4 + 3];
            int left = Math.max(0, rawLeft - origin[0]);
            int top = Math.max(0, rawTop - origin[1]);
            int origW = Math.max(dp(32), rawRight - rawLeft);
            int maxW = Math.max(dp(48), screenW - left - dp(2));
            int width = Math.min(origW, maxW);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, FrameLayout.LayoutParams.WRAP_CONTENT);
            lp.leftMargin = left;
            lp.topMargin = Math.min(top, Math.max(0, screenH - dp(24)));
            tv.setMinHeight(Math.max(dp(24), rawBottom - rawTop));
            tv.setLayoutParams(lp);
        }
    }

    private void clearInlineViews() {
        if (inlineLayer != null) {
            for (TextView v : inlineViews.values()) {
                try {
                    inlineLayer.removeView(v);
                } catch (Exception ignored) {
                    // already detached
                }
            }
        }
        inlineViews.clear();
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
        if (pkg.equals(getPackageName()) || shouldIgnorePackage(pkg)) {
            clearInline();
            return;
        }

        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        List<AccessibilityNodeInfo> leaves = new ArrayList<>();
        collect(root, leaves, 0);
        long now = System.currentTimeMillis();
        pruneSeen(now);

        String myLang = AssistantPrefs.myLang(this);
        String partnerLang = AssistantPrefs.partnerLang(this);
        boolean autoTranslate = AssistantPrefs.autoTranslate(this);
        boolean translateAll = AssistantPrefs.translateAll(this);
        Rect bounds = new Rect();
        boolean added = false;

        if (translateAll != lastTranslateAll || !myLang.equals(lastMyLang) || !partnerLang.equals(lastPartnerLang)) {
            lastTranslateAll = translateAll;
            lastMyLang = myLang;
            lastPartnerLang = partnerLang;
            translatedSeen.clear();
            translationCache.clear();
            styleCache.clear();
            inFlight.clear();
            handler.removeCallbacks(styleRefreshRunnable);
            handler.removeCallbacks(shotTimeoutRunnable);
            shotPending = false;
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

        checkTypingTone(root, pkg);

        for (AccessibilityNodeInfo node : leaves) {
            CharSequence cs = node.getText();
            if (cs == null) continue;
            String text = cs.toString().trim();
            if (!looksLikeMessage(text)) continue;

            node.getBoundsInScreen(bounds);
            if (bounds.width() <= 0 || bounds.height() <= 0) continue;
            boolean fromMe = bounds.centerX() > screenWidth * 0.56f;

            String key = pkg + "|" + text;
            Long prev = seen.get(key);
            if (prev == null || now - prev >= SEEN_TTL_MS) {
                seen.put(key, now);
                ChatLog.add(this, now, pkg, text, fromMe);
                added = true;
            }

            if (!translateAll && (!autoTranslate || fromMe)) continue;
            String target = translateAll && fromMe ? partnerLang : myLang;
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
                    entry.styleKey = pkg + "|" + (fromMe ? "1" : "0") + "|" + cacheKey;
                    int[] cachedStyle = styleCache.get(entry.styleKey);
                    if (cachedStyle != null) {
                        entry.bgColor = cachedStyle[0];
                        entry.textColor = cachedStyle[1];
                        entry.styled = true;
                    } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                        entry.styled = true;
                    }
                    inlineEntries.put(cacheKey, entry);
                }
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
                        renderInline();
                        refreshStyles();
                    }
                });
            } else {
                String transKey = key + "|" + target;
                Long prevTrans = translatedSeen.get(transKey);
                if (prevTrans != null && now - prevTrans < SEEN_TTL_MS) continue;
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
            renderInline();
            refreshStyles();
        }

        if (added) {
            RealtimeAnalyzer.TempResult temp = RealtimeAnalyzer.analyzeTemperature(ChatLog.recent(this, 40));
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
        List<Integer> rects = new ArrayList<>();
        for (Map.Entry<String, InlineEntry> en : inlineEntries.entrySet()) {
            InlineEntry entry = en.getValue();
            if (entry.translation == null || entry.translation.isEmpty()) continue;
            if (!entry.styled) continue;
            Rect r = entry.bounds;
            if (r.right <= 0 || r.bottom <= 0 || r.left >= screenW || r.top >= screenH) continue;
            keys.add(entry.key);
            texts.add(entry.translation);
            bgColors.add(entry.bgColor);
            textColors.add(entry.textColor);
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
        if (signature.equals(inlineSignature)) return;
        inlineSignature = signature;
        inlineShown = true;
        applyInline(keys, texts, bgColors, textColors, bounds);
    }

    private void refreshStyles() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        if (inlineEntries.isEmpty()) return;
        boolean needs = false;
        for (InlineEntry entry : inlineEntries.values()) {
            if (!entry.styled && entry.translation != null && !entry.translation.isEmpty()) {
                needs = true;
                break;
            }
        }
        if (!needs || shotPending) return;
        long now = SystemClock.uptimeMillis();
        long wait = Math.max(0L, SCREENSHOT_MIN_INTERVAL_MS - (now - lastShotAt));
        shotPending = true;
        handler.removeCallbacks(styleRefreshRunnable);
        if (wait > 0) {
            handler.postDelayed(styleRefreshRunnable, wait);
            return;
        }
        captureStyles();
    }

    private void captureStyles() {
        lastShotAt = SystemClock.uptimeMillis();
        handler.removeCallbacks(shotTimeoutRunnable);
        handler.postDelayed(shotTimeoutRunnable, 1500);
        try {
            takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                @Override
                public void onSuccess(ScreenshotResult screenshot) {
                    handler.removeCallbacks(shotTimeoutRunnable);
                    shotPending = false;
                    Bitmap soft = null;
                    HardwareBuffer buffer = screenshot.getHardwareBuffer();
                    try {
                        ColorSpace cs = screenshot.getColorSpace();
                        if (cs == null) cs = ColorSpace.get(ColorSpace.Named.SRGB);
                        Bitmap hw = Bitmap.wrapHardwareBuffer(buffer, cs);
                        if (hw != null) soft = hw.copy(Bitmap.Config.ARGB_8888, false);
                    } catch (Exception ignored) {
                        // fall back to default inline style
                    } finally {
                        try {
                            buffer.close();
                        } catch (Exception ignored) {
                            // already closed
                        }
                    }
                    boolean changed = false;
                    for (InlineEntry e : new ArrayList<>(inlineEntries.values())) {
                        if (e.styled || e.translation == null || e.translation.isEmpty()) continue;
                        int[] style = soft != null ? sampleStyle(soft, e.bounds) : new int[]{DEFAULT_INLINE_BG, DEFAULT_INLINE_TEXT};
                        e.bgColor = style[0];
                        e.textColor = style[1];
                        e.styled = true;
                        if (soft != null && e.styleKey != null) styleCache.put(e.styleKey, style);
                        changed = true;
                    }
                    if (soft != null) lastShot = soft;
                    if (changed) renderInline();
                }

                @Override
                public void onFailure(int errorCode) {
                    handler.removeCallbacks(shotTimeoutRunnable);
                    shotPending = false;
                    applyFallbackStyles();
                    renderInline();
                }
            });
        } catch (Exception e) {
            handler.removeCallbacks(shotTimeoutRunnable);
            shotPending = false;
            applyFallbackStyles();
            renderInline();
        }
    }

    private int[] sampleStyle(Bitmap bmp, Rect bounds) {
        int left = Math.max(0, bounds.left);
        int top = Math.max(0, bounds.top);
        int right = Math.min(bmp.getWidth(), bounds.right);
        int bottom = Math.min(bmp.getHeight(), bounds.bottom);
        if (right - left < 6 || bottom - top < 6) {
            return new int[]{DEFAULT_INLINE_BG, DEFAULT_INLINE_TEXT};
        }
        int insetX = Math.max(2, (right - left) / 10);
        int insetY = Math.max(2, (bottom - top) / 8);
        int sx = left + insetX;
        int ex = right - insetX;
        int sy = top + insetY;
        int ey = bottom - insetY;
        if (ex <= sx) {
            sx = left;
            ex = right - 1;
        }
        if (ey <= sy) {
            sy = top;
            ey = bottom - 1;
        }
        int cols = 9;
        int rows = 5;
        HashMap<Integer, int[]> buckets = new HashMap<>();
        for (int row = 0; row < rows; row++) {
            int y = rows == 1 ? sy : sy + (ey - sy) * row / (rows - 1);
            y = Math.min(bmp.getHeight() - 1, Math.max(0, y));
            for (int col = 0; col < cols; col++) {
                int x = cols == 1 ? sx : sx + (ex - sx) * col / (cols - 1);
                x = Math.min(bmp.getWidth() - 1, Math.max(0, x));
                int p = bmp.getPixel(x, y);
                if (((p >>> 24) & 0xFF) < 200) continue;
                int bucket = (((p >> 16) & 0xF0) << 4) | ((p >> 8) & 0xF0) | ((p >> 4) & 0x0F);
                int[] acc = buckets.get(bucket);
                if (acc == null) {
                    acc = new int[]{0, 0, 0, 0};
                    buckets.put(bucket, acc);
                }
                acc[0]++;
                acc[1] += (p >> 16) & 0xFF;
                acc[2] += (p >> 8) & 0xFF;
                acc[3] += p & 0xFF;
            }
        }
        int bestCount = 0;
        int[] best = null;
        for (int[] acc : buckets.values()) {
            if (acc[0] > bestCount) {
                bestCount = acc[0];
                best = acc;
            }
        }
        int bg = DEFAULT_INLINE_BG;
        if (best != null && best[0] > 0) {
            int r = best[1] / best[0];
            int g = best[2] / best[0];
            int b = best[3] / best[0];
            bg = 0xFF000000 | (r << 16) | (g << 8) | b;
        }
        double lum = (0.299 * ((bg >> 16) & 0xFF) + 0.587 * ((bg >> 8) & 0xFF) + 0.114 * (bg & 0xFF)) / 255.0;
        int text = lum > 0.58 ? 0xFF111111 : 0xFFFFFFFF;
        return new int[]{bg, text};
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
        pruneMap(seen, now);
        pruneMap(translatedSeen, now);
    }

    private void pruneMap(LinkedHashMap<String, Long> map, long now) {
        List<String> stale = new ArrayList<>();
        for (Map.Entry<String, Long> e : map.entrySet()) {
            if (now - e.getValue() > SEEN_TTL_MS) stale.add(e.getKey());
            else break;
        }
        for (String k : stale) map.remove(k);
    }
}
