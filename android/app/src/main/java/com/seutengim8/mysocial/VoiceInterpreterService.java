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
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import java.util.ArrayList;
import java.util.Locale;

public class VoiceInterpreterService extends Service implements RecognitionListener {
    private static final String CHANNEL_ID = "mysocial_voice";
    private static final int NOTIF_ID = 4202;
    private static final long RESTART_DELAY_MS = 500;

    public static volatile boolean isRunning = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean stopping = false;
    private WindowManager windowManager;
    private View panel;
    private TextView statusView;
    private TextView originalView;
    private TextView translatedView;

    public static void start(Context ctx) {
        Intent i = new Intent(ctx, VoiceInterpreterService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
        else ctx.startService(i);
    }

    public static void stop(Context ctx) {
        try {
            ctx.stopService(new Intent(ctx, VoiceInterpreterService.class));
        } catch (Exception ignored) {
            // ignore
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        stopping = false;
        isRunning = true;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        ensureChannel();
        Notification notif = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIF_ID, notif);
        }
        initTts();
        addPanel();
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            setStatus("이 기기에서는 음성 인식을 사용할 수 없어요.");
            return;
        }
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(this);
        startListening();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent != null && "com.seutengim8.mysocial.action.VOICE_STOP".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        stopping = true;
        isRunning = false;
        handler.removeCallbacksAndMessages(null);
        if (recognizer != null) {
            try {
                recognizer.stopListening();
                recognizer.destroy();
            } catch (Exception ignored) {
                // recognizer already gone
            }
            recognizer = null;
        }
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // tts already gone
            }
            tts = null;
        }
        removePanel();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "MySocial 음성 통역", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("마이크로 듣는 상대방 말을 실시간으로 통역합니다.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 1, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stopIntent = new Intent(this, VoiceInterpreterService.class);
        stopIntent.setAction("com.seutengim8.mysocial.action.VOICE_STOP");
        PendingIntent stopPi = PendingIntent.getService(this, 2, stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_mysocial)
                .setContentTitle("MySocial 음성 통역")
                .setContentText("상대방의 말을 듣고 통역하고 있어요. 스피커폰으로 사용해 주세요.")
                .setContentIntent(pi)
                .addAction(0, "중지", stopPi)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void initTts() {
        try {
            tts = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    String myLang = AssistantPrefs.myLang(VoiceInterpreterService.this);
                    tts.setLanguage(Locale.forLanguageTag(LanguageUtil.speechLocale(myLang)));
                    ttsReady = true;
                }
            });
        } catch (Exception e) {
            tts = null;
        }
    }

    private void addPanel() {
        if (windowManager == null || !Settings.canDrawOverlays(this)) return;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(16));
        bg.setColor(0xF21E1B2E);
        box.setBackground(bg);
        box.setPadding(dp(16), dp(12), dp(16), dp(14));

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);

        TextView status = new TextView(this);
        status.setTextColor(0xFFB8B3E8);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        status.setText("🎙 음성 통역 듣는 중…");
        top.addView(status, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView stopBtn = new TextView(this);
        stopBtn.setText("■ 중지");
        stopBtn.setTextColor(0xFFFF8A8A);
        stopBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        stopBtn.setPadding(dp(8), dp(4), dp(4), dp(4));
        stopBtn.setOnClickListener(v -> stopSelf());
        top.addView(stopBtn);

        TextView original = new TextView(this);
        original.setTextColor(0xFF9E9AB8);
        original.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        original.setPadding(0, dp(6), 0, dp(2));
        original.setText("듣고 있어요…");

        TextView translated = new TextView(this);
        translated.setTextColor(0xFFFFFFFF);
        translated.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        translated.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        translated.setText("");

        box.addView(top);
        box.addView(original);
        box.addView(translated);

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams();
        lp.type = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL;
        lp.format = PixelFormat.TRANSLUCENT;
        lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        lp.width = WindowManager.LayoutParams.MATCH_PARENT;
        lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
        lp.x = 0;
        lp.y = dp(24);
        lp.horizontalMargin = 0.05f;

        statusView = status;
        originalView = original;
        translatedView = translated;
        panel = box;
        try {
            windowManager.addView(panel, lp);
        } catch (Exception e) {
            panel = null;
        }
    }

    private void removePanel() {
        if (panel == null || windowManager == null) return;
        try {
            windowManager.removeView(panel);
        } catch (Exception ignored) {
            // already removed
        }
        panel = null;
    }

    private void setStatus(String text) {
        if (statusView != null && !text.contentEquals(statusView.getText())) statusView.setText(text);
    }

    private void setOriginal(String text) {
        if (originalView != null && !text.contentEquals(originalView.getText())) originalView.setText(text);
    }

    private void setTranslated(String text) {
        if (translatedView != null && !text.contentEquals(translatedView.getText())) translatedView.setText(text);
    }

    private void startListening() {
        if (stopping || recognizer == null) return;
        String partner = AssistantPrefs.partnerLang(this);
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, LanguageUtil.speechLocale(partner));
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        try {
            recognizer.startListening(intent);
            setStatus("🎙 음성 통역 듣는 중…");
        } catch (Exception e) {
            scheduleRestart();
        }
    }

    private void scheduleRestart() {
        if (stopping) return;
        handler.postDelayed(() -> {
            if (!stopping) startListening();
        }, RESTART_DELAY_MS);
    }

    private void handleFinal(String text) {
        if (text == null || text.trim().isEmpty()) return;
        final String heard = text.trim();
        setOriginal(heard);
        String partner = AssistantPrefs.partnerLang(this);
        String myLang = AssistantPrefs.myLang(this);
        TranslationHelper.translate(heard, partner, myLang, (translated, src, error) -> {
            if (error != null || translated == null) {
                setStatus("통역 실패: " + (error == null ? "알 수 없는 오류" : error));
                return;
            }
            setTranslated(translated);
            setStatus("🎙 음성 통역 듣는 중…");
            if (AssistantPrefs.tts(VoiceInterpreterService.this) && ttsReady && tts != null) {
                try {
                    tts.speak(translated, TextToSpeech.QUEUE_FLUSH, null, "mysocial_voice");
                } catch (Exception ignored) {
                    // tts failure is non-fatal
                }
            }
        });
    }

    @Override
    public void onReadyForSpeech(Bundle params) {
        setStatus("🎙 듣는 중…");
    }

    @Override
    public void onBeginningOfSpeech() {}

    @Override
    public void onRmsChanged(float rmsdB) {}

    @Override
    public void onBufferReceived(byte[] buffer) {}

    @Override
    public void onEndOfSpeech() {
        setStatus("🎙 인식 중…");
    }

    @Override
    public void onError(int error) {
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            setStatus("마이크 권한이 필요해요.");
            stopSelf();
            return;
        }
        if (error == SpeechRecognizer.ERROR_CLIENT) return;
        scheduleRestart();
    }

    @Override
    public void onResults(Bundle results) {
        ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list != null && !list.isEmpty()) {
            handleFinal(list.get(0));
        }
        scheduleRestart();
    }

    @Override
    public void onPartialResults(Bundle partialResults) {
        ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list != null && !list.isEmpty()) {
            setOriginal(list.get(0));
        }
    }

    @Override
    public void onEvent(int eventType, Bundle params) {}
}
