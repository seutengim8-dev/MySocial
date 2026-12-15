package com.seutengim8.mysocial;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class SnsAccessibilityService extends AccessibilityService {
    private static volatile boolean connected = false;
    private static final long DEBOUNCE_MS = 320;
    private static final int SEEN_CAP = 300;
    private static final long SEEN_TTL_MS = 60_000;
    private static final int MAX_NODES = 150;
    private static final int MAX_BATCH_LINES = 6;
    private static final int MAX_LINE_CHARS = 90;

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
    private String batchPkg = "";
    private final LinkedHashMap<String, String> batchLines = new LinkedHashMap<String, String>(16, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > MAX_BATCH_LINES;
        }
    };
    private boolean scanScheduled = false;
    private String lastToneText = "";
    private boolean lastTranslateAll = true;
    private String lastMyLang = "ko";
    private String lastPartnerLang = "en";

    private final Runnable scanRunnable = new Runnable() {
        @Override
        public void run() {
            scanScheduled = false;
            scan();
        }
    };

    public static boolean isConnected() {
        return connected;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        connected = true;
        scanScheduled = false;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        String pkg = event.getPackageName() == null ? "" : event.getPackageName().toString();
        if (shouldIgnorePackage(pkg)) return;
        if (!scanScheduled) {
            scanScheduled = true;
            handler.postDelayed(scanRunnable, DEBOUNCE_MS);
        }
    }

    @Override
    public void onInterrupt() {
        handler.removeCallbacks(scanRunnable);
        scanScheduled = false;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        connected = false;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        connected = false;
        handler.removeCallbacks(scanRunnable);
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

    private void scan() {
        AccessibilityNodeInfo root;
        try {
            root = getRootInActiveWindow();
        } catch (Exception e) {
            return;
        }
        if (root == null) return;
        String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
        if (shouldIgnorePackage(pkg)) return;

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
        }
        if (!pkg.equals(batchPkg)) {
            batchPkg = pkg;
            batchLines.clear();
        }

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
            String transKey = key + "|" + target;
            Long prevTrans = translatedSeen.get(transKey);
            if (prevTrans != null && now - prevTrans < SEEN_TTL_MS) continue;
            translatedSeen.put(transKey, now);

            final String finalText = text;
            final String finalTarget = target;
            final boolean finalFull = translateAll;
            final boolean finalFromMe = fromMe;
            final String finalKey = key;
            TranslationHelper.translate(text, detected, finalTarget, (translated, src, error) -> {
                if (error != null || translated == null) return;
                if (translated.trim().equals(finalText.trim())) return;
                if (finalFull) {
                    String prefix = finalFromMe ? "나" : "상대";
                    batchLines.remove(finalKey);
                    batchLines.put(finalKey, prefix + ": " + shorten(translated.trim(), MAX_LINE_CHARS));
                    StringBuilder sb = new StringBuilder();
                    for (String line : batchLines.values()) {
                        if (sb.length() > 0) sb.append("\n");
                        sb.append(line);
                    }
                    SnsOverlayService.showAllTranslations(getApplicationContext(), pkg, sb.toString());
                } else {
                    SnsOverlayService.showTranslation(getApplicationContext(), pkg, finalText, translated);
                }
            });
        }

        if (added) {
            RealtimeAnalyzer.TempResult temp = RealtimeAnalyzer.analyzeTemperature(ChatLog.recent(this, 40));
            SnsOverlayService.showLiveState(getApplicationContext(), temp.temperature, temp.icon, temp.label);
        }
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

    private static String shorten(String text, int max) {
        if (text == null) return "";
        return text.length() <= max ? text : text.substring(0, max - 1) + "…";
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
