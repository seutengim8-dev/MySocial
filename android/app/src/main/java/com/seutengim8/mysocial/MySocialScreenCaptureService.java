package com.seutengim8.mysocial;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.WindowManager;
import android.content.pm.PackageManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

final class ScreenCaptureEvents {
    interface FrameListener {
        void onFrame(byte[] frame, int width, int height, String mime);
    }

    interface MessageListener {
        void onMessage(String message);
    }

    interface AudioFrameListener {
        void onAudioFrame(byte[] frame, int sampleRate, int channels);
    }

    interface AudioStateListener {
        void onAudioState(boolean available);
    }

    static volatile FrameListener onFrame;
    static volatile AudioFrameListener onAudioFrame;
    static volatile AudioStateListener onAudioState;
    static volatile Runnable onEnded;
    static volatile MessageListener onError;

    private ScreenCaptureEvents() {}

    static void clear() {
        onFrame = null;
        onAudioFrame = null;
        onAudioState = null;
        onEnded = null;
        onError = null;
    }
}

public class MySocialScreenCaptureService extends Service {
    public static final String EXTRA_RESULT_CODE = "screen_result_code";
    public static final String EXTRA_RESULT_DATA = "screen_result_data";

    private static final String CHANNEL_ID = "mysocial_screen_capture";
    private static final int NOTIFICATION_ID = 4217;
    // 폰 세로 화면(1080x2400)을 원본 폭 그대로 보내 글자 선명도를 유지한다.
    private static final int MAX_EDGE = 2400;
    private static final long FRAME_INTERVAL_MS = 33L;
    private static final String WEBP_MIME = "image/webp";
    private static final String JPEG_MIME = "image/jpeg";

    private MediaProjection projection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread imageThread;
    private Handler imageHandler;
    private ExecutorService encoder;
    private AudioRecord playbackAudio;
    private Thread playbackAudioThread;
    private volatile boolean playbackAudioRunning;
    private long lastFrameAt;
    private boolean stopping;
    private final AtomicBoolean frameEncoding = new AtomicBoolean(false);

    private final MediaProjection.Callback projectionCallback = new MediaProjection.Callback() {
        @Override
        public void onStop() {
            stopCapture(false, true);
            stopSelf();
        }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        try {
            startAsForegroundService();
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent data = getProjectionData(intent);
            if (resultCode != Activity.RESULT_OK || data == null) {
                throw new IllegalStateException("화면 공유 권한 응답이 없어.");
            }
            startCapture(resultCode, data);
        } catch (Exception error) {
            Log.e("MySocialScreenCapture", "Unable to start projection", error);
            ScreenCaptureEvents.MessageListener listener = ScreenCaptureEvents.onError;
            if (listener != null) {
                listener.onMessage(error.getMessage() == null
                        ? "화면 캡처를 시작하지 못했어."
                        : error.getMessage());
            }
            stopCapture(true, false);
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    private Intent getProjectionData(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
        }
        return intent.getParcelableExtra(EXTRA_RESULT_DATA);
    }

    private void startAsForegroundService() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(new NotificationChannel(
                    CHANNEL_ID,
                    "화면 공유",
                    NotificationManager.IMPORTANCE_LOW));
        }
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_mysocial)
                .setContentTitle("MySocial 화면 공유 중")
                .setContentText("화면 공유를 중지하려면 MySocial로 돌아와 종료해줘.")
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @SuppressWarnings("deprecation")
    private void startCapture(int resultCode, Intent data) {
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(
                Context.MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(resultCode, data);
        if (projection == null) {
            throw new IllegalStateException("화면 공유 권한을 받지 못했어.");
        }

        DisplayMetrics metrics = new DisplayMetrics();
        WindowManager windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        windowManager.getDefaultDisplay().getRealMetrics(metrics);

        float scale = Math.min(1f, (float) MAX_EDGE / Math.max(metrics.widthPixels, metrics.heightPixels));
        int width = Math.max(2, ((int) (metrics.widthPixels * scale)) & ~1);
        int height = Math.max(2, ((int) (metrics.heightPixels * scale)) & ~1);

        imageThread = new HandlerThread("MySocialScreenCapture");
        imageThread.start();
        imageHandler = new Handler(imageThread.getLooper());
        encoder = Executors.newSingleThreadExecutor();
        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3);
        imageReader.setOnImageAvailableListener(this::onImageAvailable, imageHandler);

        projection.registerCallback(projectionCallback, imageHandler);
        virtualDisplay = projection.createVirtualDisplay(
                "MySocialScreenCapture",
                width,
                height,
                metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                imageHandler);
        if (virtualDisplay == null) {
            throw new IllegalStateException("화면 캡처 디스플레이를 만들지 못했어.");
        }
        startPlaybackAudioCapture();
    }

    private void startPlaybackAudioCapture() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
                ContextCompat.checkSelfPermission(this, android.Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
            notifyAudioState(false);
            return;
        }

        AudioRecord recorder = null;
        try {
            AudioPlaybackCaptureConfiguration captureConfig =
                    new AudioPlaybackCaptureConfiguration.Builder(projection)
                            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                            .addMatchingUsage(AudioAttributes.USAGE_GAME)
                            .build();
            AudioFormat format = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(48000)
                    .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .build();
            int minimumBufferSize = AudioRecord.getMinBufferSize(
                    48000,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT);
            if (minimumBufferSize <= 0) {
                throw new IllegalStateException("시스템 오디오 입력을 초기화하지 못했어.");
            }

            recorder = new AudioRecord.Builder()
                    .setAudioPlaybackCaptureConfig(captureConfig)
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(Math.max(minimumBufferSize, 4096))
                    .build();
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                throw new IllegalStateException("시스템 오디오 캡처를 시작할 수 없어.");
            }
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                throw new IllegalStateException("시스템 오디오 캡처가 시작되지 않았어.");
            }

            playbackAudio = recorder;
            playbackAudioRunning = true;
            notifyAudioState(true);
            AudioRecord activeRecorder = recorder;
            playbackAudioThread = new Thread(() -> readPlaybackAudio(activeRecorder), "MySocialPlaybackAudio");
            playbackAudioThread.start();
        } catch (SecurityException | IllegalStateException | IllegalArgumentException error) {
            Log.i("MySocialScreenCapture", "System audio capture unavailable", error);
            if (recorder != null) {
                recorder.release();
            }
            notifyAudioState(false);
        }
    }

    private void readPlaybackAudio(AudioRecord recorder) {
        byte[] buffer = new byte[1920];
        while (playbackAudioRunning && !Thread.currentThread().isInterrupted()) {
            int bytesRead = recorder.read(buffer, 0, buffer.length);
            if (bytesRead < 0) {
                Log.i("MySocialScreenCapture", "System audio capture read failed: " + bytesRead);
                playbackAudioRunning = false;
                notifyAudioState(false);
                break;
            }
            if (bytesRead == 0) {
                continue;
            }
            int alignedLength = bytesRead & ~1;
            if (alignedLength == 0) continue;
            byte[] frame = new byte[alignedLength];
            System.arraycopy(buffer, 0, frame, 0, alignedLength);
            ScreenCaptureEvents.AudioFrameListener listener = ScreenCaptureEvents.onAudioFrame;
            if (listener != null) listener.onAudioFrame(frame, 48000, 1);
        }
    }

    private void notifyAudioState(boolean available) {
        ScreenCaptureEvents.AudioStateListener listener = ScreenCaptureEvents.onAudioState;
        if (listener != null) listener.onAudioState(available);
    }

    private void onImageAvailable(ImageReader source) {
        Image image = source.acquireLatestImage();
        if (image == null) {
            return;
        }

        Bitmap bitmap;
        try {
            bitmap = imageToBitmap(image);
        } catch (RuntimeException error) {
            Log.w("MySocialScreenCapture", "Could not read projected frame", error);
            return;
        } finally {
            image.close();
        }

        long now = SystemClock.elapsedRealtime();
        if (now - lastFrameAt < FRAME_INTERVAL_MS) {
            bitmap.recycle();
            return;
        }
        lastFrameAt = now;

        ExecutorService frameEncoder = encoder;
        if (frameEncoder == null) {
            bitmap.recycle();
            return;
        }
        // 인코더가 아직 이전 프레임을 처리 중이면 새 프레임은 버린다(큐가 밀려 지연이 커지는 것 방지).
        if (!frameEncoding.compareAndSet(false, true)) {
            bitmap.recycle();
            return;
        }
        try {
            frameEncoder.execute(() -> {
                try {
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    String mime;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        mime = WEBP_MIME;
                        bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, 88, output);
                    } else {
                        mime = JPEG_MIME;
                        bitmap.compress(Bitmap.CompressFormat.JPEG, 92, output);
                    }
                    ScreenCaptureEvents.FrameListener listener = ScreenCaptureEvents.onFrame;
                    if (listener != null) {
                        listener.onFrame(output.toByteArray(), bitmap.getWidth(), bitmap.getHeight(), mime);
                    }
                } catch (RuntimeException error) {
                    Log.w("MySocialScreenCapture", "Could not encode projected frame", error);
                } finally {
                    bitmap.recycle();
                    frameEncoding.set(false);
                }
            });
        } catch (RuntimeException error) {
            frameEncoding.set(false);
            bitmap.recycle();
            Log.w("MySocialScreenCapture", "Frame encoder is stopping", error);
        }
    }

    private Bitmap imageToBitmap(Image image) {
        Image.Plane[] planes = image.getPlanes();
        if (planes.length == 0) {
            throw new IllegalStateException("화면 프레임이 비어 있어.");
        }
        Image.Plane plane = planes[0];
        int pixelStride = plane.getPixelStride();
        int paddedWidth = image.getWidth()
                + (plane.getRowStride() - pixelStride * image.getWidth()) / pixelStride;
        Bitmap padded = Bitmap.createBitmap(paddedWidth, image.getHeight(), Bitmap.Config.ARGB_8888);
        padded.copyPixelsFromBuffer(plane.getBuffer());
        Bitmap result = Bitmap.createBitmap(padded, 0, 0, image.getWidth(), image.getHeight());
        if (result != padded) {
            padded.recycle();
        }
        return result;
    }

    private void stopCapture(boolean stopProjection, boolean notifyEnded) {
        if (stopping) {
            return;
        }
        stopping = true;

        stopPlaybackAudioCapture();
        if (virtualDisplay != null) {
            virtualDisplay.release();
            virtualDisplay = null;
        }
        if (imageReader != null) {
            imageReader.setOnImageAvailableListener(null, null);
            imageReader.close();
            imageReader = null;
        }
        if (encoder != null) {
            encoder.shutdownNow();
            encoder = null;
        }
        frameEncoding.set(false);
        if (imageThread != null) {
            imageThread.quitSafely();
            imageThread = null;
            imageHandler = null;
        }

        MediaProjection activeProjection = projection;
        projection = null;
        if (activeProjection != null) {
            if (stopProjection) {
                activeProjection.stop();
            }
            activeProjection.unregisterCallback(projectionCallback);
        }
        if (notifyEnded) {
            Runnable listener = ScreenCaptureEvents.onEnded;
            if (listener != null) {
                listener.run();
            }
        }
        stopping = false;
    }

    private void stopPlaybackAudioCapture() {
        playbackAudioRunning = false;
        AudioRecord recorder = playbackAudio;
        playbackAudio = null;
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (IllegalStateException ignored) {
                // The recorder may not have reached the recording state.
            }
        }
        Thread thread = playbackAudioThread;
        playbackAudioThread = null;
        if (thread != null && thread != Thread.currentThread()) {
            thread.interrupt();
            try {
                thread.join(250);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
        }
        if (recorder != null) recorder.release();
    }

    @Override
    public void onDestroy() {
        stopCapture(true, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
