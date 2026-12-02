param(
    [string]$ServerUrl = ''
)

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path

function Write-Utf8NoBom([string]$RelativePath, [string]$Content) {
    $full = Join-Path $root $RelativePath
    $dir = Split-Path -Parent $full
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [IO.File]::WriteAllText($full, $Content, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "  written: $RelativePath"
}

# ---------- 0. sanity checks ----------
$manifestRel = 'android\app\src\main\AndroidManifest.xml'
$gradleRel   = 'android\app\build.gradle'
$googleRel   = 'android\app\google-services.json'
$javaDirRel  = 'android\app\src\main\java\com\seutengim\mysocial'

if (-not (Test-Path (Join-Path $root $manifestRel))) {
    throw "android 폴더를 못 찾았어. package.json이 있는 프로젝트 폴더에서 실행했는지, npx cap add android를 했는지 확인해줘."
}
if (-not (Test-Path (Join-Path $root $googleRel))) {
    throw "android\app\google-services.json 이 없어. 먼저 복사해줘."
}
$gs = [IO.File]::ReadAllText((Join-Path $root $googleRel))
if ($gs -notmatch '"package_name":\s*"com\.seutengim\.mysocial"') {
    throw "google-services.json 의 package_name 이 com.seutengim.mysocial 이 아니야."
}
Write-Host "[1/5] 확인 완료"

# ---------- 1. Java sources ----------
Write-Host "[2/5] Java 파일 생성"

$callRingService = @'
package com.seutengim.mysocial;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Foreground service that rings (looping ringtone + vibration) and shows the full-screen incoming call UI. */
public class CallRingService extends Service {
    static final String ACTION_START = "com.seutengim.mysocial.CALL_START";
    static final String ACTION_STOP = "com.seutengim.mysocial.CALL_STOP";
    static final String EXTRA_CALL_ID = "callId";
    static final String EXTRA_CALLER = "caller";

    private static final String CHANNEL_ID = "mysocial_call_ring_v1";
    private static final int NOTIFICATION_ID = 7001;
    private static final long RING_TIMEOUT_MS = 45000L;

    static volatile boolean ringing = false;
    private static volatile CallRingService instance;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;
    private String callId = "";

    static void start(Context context, String callId, String caller) {
        Intent intent = new Intent(context, CallRingService.class)
                .setAction(ACTION_START)
                .putExtra(EXTRA_CALL_ID, callId)
                .putExtra(EXTRA_CALLER, caller);
        ContextCompat.startForegroundService(context, intent);
    }

    /** Stops ringing if the service is currently running (and, when callId is non-empty, only for that call). */
    static void stop(String onlyCallId) {
        final CallRingService service = instance;
        if (service == null) return;
        if (onlyCallId != null && !onlyCallId.isEmpty() && !onlyCallId.equals(service.callId)) return;
        service.handler.post(new Runnable() {
            @Override public void run() { service.stopRinging(); }
        });
    }

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopRinging();
            return START_NOT_STICKY;
        }
        callId = intent.getStringExtra(EXTRA_CALL_ID) == null ? "" : intent.getStringExtra(EXTRA_CALL_ID);
        String caller = intent.getStringExtra(EXTRA_CALLER);
        if (caller == null || caller.isEmpty()) caller = "MySocial";

        ringing = true;
        ensureChannel();
        Notification notification = buildNotification(caller);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        startAlerts();
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(new Runnable() {
            @Override public void run() { stopRinging(); }
        }, RING_TIMEOUT_MS);
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "MySocial \uC218\uC2E0 \uC804\uD654", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(null, null);          // sound is played by this service (looping)
        channel.enableVibration(false);        // vibration is handled by this service
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
    }

    private PendingIntent activityIntent(boolean answer, int requestCode, String caller) {
        Intent intent = new Intent(this, IncomingCallActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(EXTRA_CALL_ID, callId)
                .putExtra(EXTRA_CALLER, caller)
                .putExtra(IncomingCallActivity.EXTRA_ANSWER, answer);
        return PendingIntent.getActivity(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification buildNotification(String caller) {
        PendingIntent fullScreen = activityIntent(false, 1, caller);
        PendingIntent answer = activityIntent(true, 2, caller);
        PendingIntent decline = PendingIntent.getService(this, 3,
                new Intent(this, CallRingService.class).setAction(ACTION_STOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(caller)
                .setContentText("\uC218\uC2E0 \uC804\uD654 \u00B7 MySocial \uC74C\uC131 \uD1B5\uD654")
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setOnlyAlertOnce(true)
                .setTimeoutAfter(RING_TIMEOUT_MS)
                .setFullScreenIntent(fullScreen, true)
                .setContentIntent(fullScreen)
                .addAction(0, "\uAC70\uC808", decline)
                .addAction(0, "\uBC1B\uAE30", answer)
                .build();
    }

    private void startAlerts() {
        releaseAlerts();
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        int mode = audio == null ? AudioManager.RINGER_MODE_NORMAL : audio.getRingerMode();

        if (mode == AudioManager.RINGER_MODE_NORMAL) {
            try {
                Uri uri = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_RINGTONE);
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                player = new MediaPlayer();
                player.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build());
                player.setDataSource(this, uri);
                player.setLooping(true);
                player.prepare();
                player.start();
            } catch (Exception e) {
                releasePlayer();
            }
        }

        if (mode != AudioManager.RINGER_MODE_SILENT) {
            try {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null) {
                    long[] pattern = new long[]{0, 1000, 1000};
                    if (Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                    } else {
                        vibrator.vibrate(pattern, 0);
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void releasePlayer() {
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) { }
            try { player.release(); } catch (Exception ignored) { }
            player = null;
        }
    }

    private void releaseAlerts() {
        releasePlayer();
        if (vibrator != null) {
            try { vibrator.cancel(); } catch (Exception ignored) { }
            vibrator = null;
        }
    }

    private void stopRinging() {
        handler.removeCallbacksAndMessages(null);
        releaseAlerts();
        ringing = false;
        stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        releaseAlerts();
        ringing = false;
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Nullable @Override public IBinder onBind(Intent intent) {
        return null;
    }
}
'@

$incomingCallActivity = @'
package com.seutengim.mysocial;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Full-screen incoming call UI shown over the lock screen. */
public class IncomingCallActivity extends Activity {
    static final String EXTRA_ANSWER = "answer";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView nameView;
    private String callId = "";
    private String caller = "MySocial";
    private boolean answering = false;

    private final Runnable watchdog = new Runnable() {
        @Override public void run() {
            if (!CallRingService.ringing && !answering) {
                finish();
                return;
            }
            handler.postDelayed(this, 1000);
        }
    };

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        buildUi();
        handleIntent(getIntent());
        handler.postDelayed(watchdog, 1500);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView text(String value, int sp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private Button circleButton(String label, int color, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setTextSize(16);
        button.setAllCaps(false);
        GradientDrawable background = new GradientDrawable();
        background.setShape(GradientDrawable.OVAL);
        background.setColor(color);
        button.setBackground(background);
        button.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(dp(88), dp(88));
        params.setMargins(dp(24), 0, dp(24), 0);
        button.setLayoutParams(params);
        return button;
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(0xFF111827);
        root.setPadding(dp(24), dp(48), dp(24), dp(48));

        TextView label = text("\uC218\uC2E0 \uC804\uD654", 16, 0xFF9CA3AF, false);
        nameView = text(caller, 32, Color.WHITE, true);

        View spacer = new View(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(1, dp(96)));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.addView(circleButton("\uAC70\uC808", 0xFFEF4444, new View.OnClickListener() {
            @Override public void onClick(View v) { decline(); }
        }));
        row.addView(circleButton("\uBC1B\uAE30", 0xFF22C55E, new View.OnClickListener() {
            @Override public void onClick(View v) { answer(); }
        }));

        root.addView(label);
        root.addView(nameView);
        root.addView(spacer);
        root.addView(row);
        setContentView(root);
    }

    private void handleIntent(Intent intent) {
        String id = intent.getStringExtra(CallRingService.EXTRA_CALL_ID);
        callId = id == null ? "" : id;
        String name = intent.getStringExtra(CallRingService.EXTRA_CALLER);
        if (name != null && !name.isEmpty()) caller = name;
        nameView.setText(caller);
        if (intent.getBooleanExtra(EXTRA_ANSWER, false)) answer();
    }

    private void decline() {
        CallRingService.stop(callId);
        finish();
    }

    private void answer() {
        if (answering) return;
        answering = true;
        CallRingService.stop(callId);
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (keyguard != null && keyguard.isKeyguardLocked() && Build.VERSION.SDK_INT >= 26) {
            keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { openApp(); }
                @Override public void onDismissError() { openApp(); }
                @Override public void onDismissCancelled() { answering = false; }
            });
        } else {
            openApp();
        }
    }

    private void openApp() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launch.putExtra("mysocial_call_id", callId);
            startActivity(launch);
        }
        finish();
    }
}
'@

$messagingService = @'
package com.seutengim.mysocial;

import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Replaces the Capacitor push plugin's default FCM service (higher intent-filter priority).
 * Incoming calls ring natively; everything else is forwarded to the Capacitor plugin.
 */
public class MySocialMessagingService extends FirebaseMessagingService {
    private static final String MESSAGE_CHANNEL_ID = "mysocial_messages_v1";

    @Override public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        PushNotificationsPlugin.onNewToken(token);
    }

    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String kind = data.get("kind");
        String callId = data.get("callId") == null ? "" : data.get("callId");

        // Hook for a future server-side "caller hung up" push.
        if ("call-ended".equals(kind) || "call-cancelled".equals(kind)) {
            CallRingService.stop(callId);
            return;
        }

        boolean foreground = isAppInForeground();

        if ("incoming-call".equals(kind)) {
            PushNotificationsPlugin.sendRemoteMessage(message);
            if (!foreground) {
                String title = data.get("title");
                String caller = title == null ? "MySocial" : title.replace("\uD83D\uDCDE", "").trim();
                if (caller.isEmpty()) caller = "MySocial";
                try {
                    CallRingService.start(this, callId, caller);
                } catch (Exception e) {
                    showMessageNotification(data);
                }
            }
            return;
        }

        PushNotificationsPlugin.sendRemoteMessage(message);
        if (!foreground) showMessageNotification(data);
    }

    private boolean isAppInForeground() {
        ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(info);
        return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }

    private void showMessageNotification(Map<String, String> data) {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch == null) return;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel(
                    MESSAGE_CHANNEL_ID, "MySocial \uC54C\uB9BC", NotificationManager.IMPORTANCE_DEFAULT));
        }

        String title = data.get("title") == null ? "MySocial" : data.get("title");
        String body = data.get("body") == null ? "" : data.get("body");
        String tag = data.get("tag") == null ? title : data.get("tag");

        PendingIntent pending = PendingIntent.getActivity(this, tag.hashCode(), launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        try {
            NotificationManagerCompat.from(this).notify(tag.hashCode(),
                    new NotificationCompat.Builder(this, MESSAGE_CHANNEL_ID)
                            .setSmallIcon(getApplicationInfo().icon)
                            .setContentTitle(title)
                            .setContentText(body)
                            .setAutoCancel(true)
                            .setContentIntent(pending)
                            .build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS not granted
        }
    }
}
'@

Write-Utf8NoBom "$javaDirRel\CallRingService.java" $callRingService
Write-Utf8NoBom "$javaDirRel\IncomingCallActivity.java" $incomingCallActivity
Write-Utf8NoBom "$javaDirRel\MySocialMessagingService.java" $messagingService

# ---------- 2. AndroidManifest ----------
Write-Host "[3/5] AndroidManifest.xml 수정"
$manifestPath = Join-Path $root $manifestRel
$manifest = [IO.File]::ReadAllText($manifestPath)

$permissions = @(
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.USE_FULL_SCREEN_INTENT',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.VIBRATE',
    'android.permission.WAKE_LOCK'
)
$permXml = ''
foreach ($p in $permissions) {
    if ($manifest.IndexOf($p) -lt 0) {
        $permXml += '    <uses-permission android:name="' + $p + '" />' + "`n"
    }
}
if ($permXml) {
    $i = $manifest.IndexOf('<application')
    if ($i -lt 0) { throw "AndroidManifest.xml 에서 <application 을 못 찾았어." }
    $manifest = $manifest.Insert($i, $permXml + '    ')
}

if ($manifest.IndexOf('CallRingService') -lt 0) {
    $components = @'
        <service
            android:name="com.seutengim.mysocial.MySocialMessagingService"
            android:exported="false">
            <intent-filter android:priority="100">
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>

        <service
            android:name="com.seutengim.mysocial.CallRingService"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />

        <activity
            android:name="com.seutengim.mysocial.IncomingCallActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:excludeFromRecents="true"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:taskAffinity=""
            android:theme="@android:style/Theme.Material.NoActionBar" />

'@
    $j = $manifest.LastIndexOf('</application>')
    if ($j -lt 0) { throw "AndroidManifest.xml 에서 </application> 을 못 찾았어." }
    $manifest = $manifest.Insert($j, $components)
}
[IO.File]::WriteAllText($manifestPath, $manifest, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "  updated: $manifestRel"

# ---------- 3. Gradle dependency ----------
Write-Host "[4/5] build.gradle 수정"
$gradlePath = Join-Path $root $gradleRel
$gradle = [IO.File]::ReadAllText($gradlePath)
if ($gradle.IndexOf('firebase-messaging') -lt 0) {
    $marker = 'dependencies {'
    $k = $gradle.IndexOf($marker)
    if ($k -lt 0) { throw "app/build.gradle 에서 dependencies { 를 못 찾았어." }
    $line = "`n    implementation 'com.google.firebase:firebase-messaging:24.0.0'"
    $gradle = $gradle.Insert($k + $marker.Length, $line)
    [IO.File]::WriteAllText($gradlePath, $gradle, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "  updated: $gradleRel"
} else {
    Write-Host "  (이미 firebase-messaging 이 있어서 건너뜀)"
}

# ---------- 4. capacitor.config.json server.url ----------
if ($ServerUrl) {
    $cfgPath = Join-Path $root 'capacitor.config.json'
    $cfg = [IO.File]::ReadAllText($cfgPath) | ConvertFrom-Json
    if (-not $cfg.server) { $cfg | Add-Member -NotePropertyName server -NotePropertyValue ([pscustomobject]@{}) }
    $cfg.server | Add-Member -NotePropertyName url -NotePropertyValue $ServerUrl -Force
    [IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "  capacitor.config.json server.url = $ServerUrl"
}

# ---------- 5. cap sync ----------
Write-Host "[5/5] npx cap sync android"
npx cap sync android

Write-Host ""
Write-Host "완료! 다음은 JDK / Android SDK 설치 후 gradlew assembleDebug 야."
