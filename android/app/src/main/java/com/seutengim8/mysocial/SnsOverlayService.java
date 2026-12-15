package com.seutengim8.mysocial;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import java.util.HashMap;
import java.util.Map;

public class SnsOverlayService extends Service {
    private static final String CHANNEL_ID = "mysocial_overlay";
    private static final int NOTIF_ID = 4201;
    private static final String ACTION_SHOW = "com.seutengim8.mysocial.action.OVERLAY_SHOW";
    private static final String ACTION_SHOW_ALL = "com.seutengim8.mysocial.action.OVERLAY_SHOW_ALL";
    private static final String ACTION_LIVE = "com.seutengim8.mysocial.action.OVERLAY_LIVE";
    private static final String ACTION_TONE = "com.seutengim8.mysocial.action.OVERLAY_TONE";
    private static final String ACTION_TONE_CLEAR = "com.seutengim8.mysocial.action.OVERLAY_TONE_CLEAR";
    private static final String EXTRA_PKG = "pkg";
    private static final String EXTRA_ORIGINAL = "original";
    private static final String EXTRA_TRANSLATED = "translated";
    private static final String EXTRA_LINES = "lines";
    private static final String EXTRA_TEMP = "temp";
    private static final String EXTRA_ICON = "icon";
    private static final String EXTRA_LABEL = "label";
    private static final String EXTRA_LEVEL = "level";
    private static final String EXTRA_SCORE = "score";
    private static final String EXTRA_TONE_LABEL = "toneLabel";
    private static final String EXTRA_SUGGESTION = "suggestion";
    private static final String EXTRA_SOFTENED = "softened";
    private static final long AUTO_HIDE_MS = 6000;
    private static final long AUTO_HIDE_ALL_MS = 10000;

    private static final Map<String, String> APP_NAMES = new HashMap<>();
    static {
        APP_NAMES.put("com.kakao.talk", "카카오톡");
        APP_NAMES.put("jp.naver.line.android", "라인");
        APP_NAMES.put("com.discord", "디스코드");
        APP_NAMES.put("com.nhn.android.band", "밴드");
        APP_NAMES.put("com.instagram.android", "인스타그램");
        APP_NAMES.put("com.facebook.orca", "메신저");
        APP_NAMES.put("com.facebook.katana", "페이스북");
        APP_NAMES.put("com.twitter.android", "X");
        APP_NAMES.put("com.slack", "슬랙");
        APP_NAMES.put("com.whatsapp", "왓츠앱");
        APP_NAMES.put("org.telegram.messenger", "텔레그램");
        APP_NAMES.put("com.Slack", "슬랙");
        APP_NAMES.put("com.samsung.android.messaging", "메시지");
    }

    private WindowManager windowManager;
    private View bubbleView;
    private GradientDrawable bubbleBg;
    private TextView pillView;
    private View cardView;
    private TextView headerView;
    private TextView tempView;
    private TextView translatedView;
    private TextView originalView;
    private boolean cardVisible = false;
    private String cardMode = "";
    private boolean hasTemp = false;
    private int lastTemp = 50;
    private String lastTempIcon = "🌤️";
    private String lastTempLabel = "미지근함";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable hideRunnable = this::hideCard;

    public static void showTranslation(Context ctx, String pkg, String original, String translated) {
        try {
            Intent i = new Intent(ctx, SnsOverlayService.class);
            i.setAction(ACTION_SHOW);
            i.putExtra(EXTRA_PKG, pkg);
            i.putExtra(EXTRA_ORIGINAL, original);
            i.putExtra(EXTRA_TRANSLATED, translated);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
            // overlay is optional
        }
    }

    public static void showAllTranslations(Context ctx, String pkg, String lines) {
        try {
            Intent i = new Intent(ctx, SnsOverlayService.class);
            i.setAction(ACTION_SHOW_ALL);
            i.putExtra(EXTRA_PKG, pkg);
            i.putExtra(EXTRA_LINES, lines == null ? "" : lines);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
            // overlay is optional
        }
    }

    public static void showLiveState(Context ctx, int temp, String icon, String label) {
        try {
            Intent i = new Intent(ctx, SnsOverlayService.class);
            i.setAction(ACTION_LIVE);
            i.putExtra(EXTRA_TEMP, temp);
            i.putExtra(EXTRA_ICON, icon == null ? "" : icon);
            i.putExtra(EXTRA_LABEL, label == null ? "" : label);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
            // overlay is optional
        }
    }

    public static void showTone(Context ctx, String pkg, String level, int score, String label, String suggestion, String softened) {
        try {
            Intent i = new Intent(ctx, SnsOverlayService.class);
            i.setAction(ACTION_TONE);
            i.putExtra(EXTRA_PKG, pkg);
            i.putExtra(EXTRA_LEVEL, level == null ? "caution" : level);
            i.putExtra(EXTRA_SCORE, score);
            i.putExtra(EXTRA_TONE_LABEL, label == null ? "" : label);
            i.putExtra(EXTRA_SUGGESTION, suggestion == null ? "" : suggestion);
            i.putExtra(EXTRA_SOFTENED, softened == null ? "" : softened);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
            // overlay is optional
        }
    }

    public static void dismissTone(Context ctx) {
        try {
            Intent i = new Intent(ctx, SnsOverlayService.class);
            i.setAction(ACTION_TONE_CLEAR);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
            // overlay is optional
        }
    }

    public static void hide(Context ctx) {
        try {
            ctx.stopService(new Intent(ctx, SnsOverlayService.class));
        } catch (Exception ignored) {
            // ignore
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        ensureChannel();
        Notification notif = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID, notif);
        }
        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        addBubble();
        addPill();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_SHOW.equals(action)) {
                String pkg = intent.getStringExtra(EXTRA_PKG);
                String original = intent.getStringExtra(EXTRA_ORIGINAL);
                String translated = intent.getStringExtra(EXTRA_TRANSLATED);
                if (original == null) original = "";
                if (translated == null) translated = "";
                if (Settings.canDrawOverlays(this)) {
                    ensureCard();
                    if (cardView == null) return START_STICKY;
                    cardMode = "translation";
                    headerView.setText("MySocial 통역 · " + appLabel(pkg));
                    translatedView.setText(translated);
                    originalView.setText(original);
                    showCard();
                }
            } else if (ACTION_SHOW_ALL.equals(action)) {
                String pkg = intent.getStringExtra(EXTRA_PKG);
                String lines = intent.getStringExtra(EXTRA_LINES);
                if (Settings.canDrawOverlays(this)) {
                    ensureCard();
                    if (cardView == null) return START_STICKY;
                    cardMode = "translateAll";
                    headerView.setText("MySocial 전체 번역 · " + appLabel(pkg));
                    translatedView.setText(lines == null ? "" : lines);
                    originalView.setText("전체 번역 ON · 새 메시지도 자동으로 번역돼요");
                    showCard(AUTO_HIDE_ALL_MS);
                }
            } else if (ACTION_LIVE.equals(action)) {
                hasTemp = true;
                lastTemp = intent.getIntExtra(EXTRA_TEMP, 50);
                String icon = intent.getStringExtra(EXTRA_ICON);
                String label = intent.getStringExtra(EXTRA_LABEL);
                lastTempIcon = icon == null || icon.isEmpty() ? "🌡" : icon;
                lastTempLabel = label == null ? "" : label;
                updateTempViews();
            } else if (ACTION_TONE.equals(action)) {
                if (Settings.canDrawOverlays(this)) {
                    ensureCard();
                    if (cardView == null) return START_STICKY;
                    String pkg = intent.getStringExtra(EXTRA_PKG);
                    String level = intent.getStringExtra(EXTRA_LEVEL);
                    int score = intent.getIntExtra(EXTRA_SCORE, 0);
                    String label = intent.getStringExtra(EXTRA_TONE_LABEL);
                    String suggestion = intent.getStringExtra(EXTRA_SUGGESTION);
                    String softened = intent.getStringExtra(EXTRA_SOFTENED);
                    cardMode = "tone";
                    headerView.setText("⚠ MySocial 톤 " + ("warning".equals(level) ? "경고" : "주의")
                            + " · " + score + "점 · " + appLabel(pkg));
                    translatedView.setText(softened != null && !softened.isEmpty()
                            ? softened
                            : (suggestion == null || suggestion.isEmpty() ? "표현을 조금 부드럽게 바꿔 보세요." : suggestion));
                    String detail = (label == null ? "" : label);
                    if (suggestion != null && !suggestion.isEmpty() && softened != null && !softened.isEmpty()) {
                        detail = detail.isEmpty() ? suggestion : detail + " · " + suggestion;
                    }
                    originalView.setText(detail);
                    showCard();
                }
            } else if (ACTION_TONE_CLEAR.equals(action)) {
                if ("tone".equals(cardMode)) hideCard();
            }
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(hideRunnable);
        removeView(pillView);
        removeView(bubbleView);
        removeView(cardView);
        pillView = null;
        bubbleView = null;
        cardView = null;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "MySocial 실시간 도우미", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("다른 앱 위에 실시간 번역·관계 온도·톤 경고를 표시합니다.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_mysocial)
                .setContentTitle("MySocial 실시간 도우미")
                .setContentText("번역·관계 온도·톤 경고를 실시간으로 표시하고 있어요.")
                .setContentIntent(pi)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private String appLabel(String pkg) {
        if (pkg != null && APP_NAMES.containsKey(pkg)) return APP_NAMES.get(pkg);
        if (pkg == null || pkg.isEmpty()) return "SNS";
        try {
            String label = getPackageManager().getApplicationLabel(
                    getPackageManager().getApplicationInfo(pkg, 0)).toString();
            return label == null || label.isEmpty() ? pkg : label;
        } catch (Exception e) {
            return pkg;
        }
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private WindowManager.LayoutParams baseParams() {
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams();
        lp.type = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        lp.format = PixelFormat.TRANSLUCENT;
        lp.gravity = Gravity.TOP | Gravity.START;
        return lp;
    }

    private void addBubble() {
        TextView bubble = new TextView(this);
        bubble.setText("M");
        bubble.setTextColor(0xFFFFFFFF);
        bubble.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        bubble.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(0xFF6C5CE7);
        bubble.setBackground(bg);
        bubble.setElevation(dp(6));
        bubbleBg = bg;

        WindowManager.LayoutParams lp = baseParams();
        lp.width = dp(42);
        lp.height = dp(42);
        lp.x = dp(8);
        lp.y = dp(180);

        final WindowManager.LayoutParams flp = lp;
        final int touchSlop = dp(6);
        final float[] down = new float[3];
        bubble.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        down[0] = e.getRawX();
                        down[1] = e.getRawY();
                        lastX[0] = e.getRawX();
                        lastY[0] = e.getRawY();
                        down[2] = 0;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - down[0];
                        float dy = e.getRawY() - down[1];
                        if (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop) down[2] = 1;
                        flp.x = Math.max(0, flp.x + (int) (e.getRawX() - lastX[0]));
                        flp.y = Math.max(0, flp.y + (int) (e.getRawY() - lastY[0]));
                        lastX[0] = e.getRawX();
                        lastY[0] = e.getRawY();
                        try {
                            windowManager.updateViewLayout(v, flp);
                        } catch (Exception ignored) {
                            // view detached
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (down[2] == 0) {
                            if (cardVisible) hideCard();
                            else {
                                ensureCard();
                                if (cardMode.isEmpty()) {
                                    cardMode = "idle";
                                    headerView.setText("MySocial 실시간 도우미");
                                    translatedView.setText(tempLine());
                                    originalView.setText("SNS 대화가 감지되면 번역·관계 온도·톤 경고가 자동으로 표시돼요.");
                                }
                                showCard();
                            }
                        }
                        return true;
                }
                return false;
            }
        });
        bubbleView = bubble;
        try {
            windowManager.addView(bubble, lp);
        } catch (Exception e) {
            bubbleView = null;
        }
    }

    private String tempLine() {
        if (!hasTemp) return "🌡 관계 온도 측정 중";
        return lastTempIcon + " 관계 온도 " + lastTemp + "°C · " + lastTempLabel;
    }

    private void addPill() {
        TextView pill = new TextView(this);
        pill.setText("🌡 --°");
        pill.setTextColor(0xFFEDF3FF);
        pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        pill.setPadding(dp(8), dp(3), dp(8), dp(3));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(12));
        bg.setColor(0xE61E1B2E);
        bg.setStroke(dp(1), 0xFF6C5CE7);
        pill.setBackground(bg);
        pill.setVisibility(View.GONE);
        pill.setOnClickListener(v -> {
            if (cardVisible) hideCard();
            else {
                ensureCard();
                if (!"tone".equals(cardMode) && !"translation".equals(cardMode)) {
                    cardMode = "idle";
                    headerView.setText("MySocial 실시간 관계 온도");
                    translatedView.setText(tempLine());
                    originalView.setText("SNS 메시지를 주고받을수록 온도가 실시간으로 바뀌어요.");
                }
                showCard();
            }
        });
        WindowManager.LayoutParams lp = baseParams();
        lp.width = WindowManager.LayoutParams.WRAP_CONTENT;
        lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
        lp.x = dp(56);
        lp.y = dp(190);
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        pillView = pill;
        try {
            windowManager.addView(pill, lp);
        } catch (Exception e) {
            pillView = null;
        }
    }

    private void updateTempViews() {
        if (pillView != null) {
            try {
                pillView.setText(lastTempIcon + " " + lastTemp + "°");
                pillView.setVisibility(View.VISIBLE);
            } catch (Exception ignored) {
                // view detached
            }
        }
        if (tempView != null) {
            try {
                tempView.setText(tempLine());
            } catch (Exception ignored) {
                // view detached
            }
        }
        if (bubbleBg != null && bubbleView != null) {
            int color;
            if (lastTemp <= 25) color = 0xFF3B82F6;
            else if (lastTemp <= 45) color = 0xFF0EA5E9;
            else if (lastTemp <= 60) color = 0xFF6C5CE7;
            else if (lastTemp <= 78) color = 0xFFF59E0B;
            else color = 0xFFEF4444;
            bubbleBg.setColor(color);
            try {
                bubbleView.setBackground(bubbleBg);
            } catch (Exception ignored) {
                // view detached
            }
        }
    }

    private final float[] lastX = new float[]{0};
    private final float[] lastY = new float[]{0};

    private void ensureCard() {
        if (cardView != null) return;
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(14));
        bg.setColor(0xF21E1B2E);
        card.setBackground(bg);
        card.setPadding(dp(14), dp(10), dp(14), dp(12));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        TextView headerText = new TextView(this);
        headerText.setTextColor(0xFFB8B3E8);
        headerText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        header.addView(headerText, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView close = new TextView(this);
        close.setText("✕");
        close.setTextColor(0xFF9E9AB8);
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        close.setPadding(dp(8), dp(2), dp(2), dp(2));
        close.setOnClickListener(v -> hideCard());
        header.addView(close);

        TextView tempLineView = new TextView(this);
        tempLineView.setText(tempLine());
        tempLineView.setTextColor(0xFFD6D2FF);
        tempLineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tempLineView.setPadding(0, dp(4), 0, 0);

        TextView trans = new TextView(this);
        trans.setTextColor(0xFFFFFFFF);
        trans.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        trans.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        trans.setPadding(0, dp(4), 0, dp(2));

        TextView orig = new TextView(this);
        orig.setTextColor(0xFF9E9AB8);
        orig.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);

        card.addView(header);
        card.addView(tempLineView);
        card.addView(trans);
        card.addView(orig);

        WindowManager.LayoutParams lp = baseParams();
        lp.width = dp(280);
        lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
        lp.x = dp(12);
        lp.y = dp(232);
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;

        headerView = headerText;
        tempView = tempLineView;
        translatedView = trans;
        originalView = orig;
        cardView = card;
        try {
            windowManager.addView(card, lp);
            card.setVisibility(View.GONE);
        } catch (Exception e) {
            cardView = null;
        }
    }

    private void showCard() {
        showCard(AUTO_HIDE_MS);
    }

    private void showCard(long durationMs) {
        if (cardView == null) ensureCard();
        if (cardView == null) return;
        handler.removeCallbacks(hideRunnable);
        try {
            cardView.setVisibility(View.VISIBLE);
            cardVisible = true;
        } catch (Exception ignored) {
            // view detached
        }
        handler.postDelayed(hideRunnable, durationMs);
    }

    private void hideCard() {
        handler.removeCallbacks(hideRunnable);
        if (cardView != null) {
            try {
                cardView.setVisibility(View.GONE);
            } catch (Exception ignored) {
                // view detached
            }
        }
        cardVisible = false;
        cardMode = "";
    }

    private void removeView(View v) {
        if (v == null || windowManager == null) return;
        try {
            windowManager.removeView(v);
        } catch (Exception ignored) {
            // not attached
        }
    }
}
