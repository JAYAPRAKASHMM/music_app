package com.monify.player.voice;

import ai.picovoice.porcupine.PorcupineManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import com.monify.player.MainActivity;
import com.monify.player.R;
import com.monify.player.BuildConfig;

public class WakeWordService extends Service {
    public static final String ACTION_START = "com.monify.player.wake.START";
    public static final String ACTION_STOP = "com.monify.player.wake.STOP";
    public static final String ACTION_EVENT = "com.monify.player.wake.EVENT";
    private static final String TAG = "MusicJPWakeWord";
    private static final String CHANNEL_ID = "musicjp_wake_word";
    private static final int NOTIFICATION_ID = 6108;
    private static final String KEYWORD_ASSET = "musicjp_android.ppn";
    private PorcupineManager manager;
    private boolean starting;

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_STOP.equals(intent.getAction())) {
            stopDetector();
            return START_NOT_STICKY;
        }
        if (ACTION_START.equals(intent.getAction()) && manager == null && !starting) {
            starting = true;
            startForegroundNotification();
            startDetector();
        }
        return START_NOT_STICKY;
    }

    private void startDetector() {
        try {
            if (BuildConfig.PICOVOICE_ACCESS_KEY == null || BuildConfig.PICOVOICE_ACCESS_KEY.trim().isEmpty()) {
                throw new IllegalStateException("Picovoice AccessKey is not configured");
            }
            try (java.io.InputStream ignored = getAssets().open(KEYWORD_ASSET)) { }
            manager = new PorcupineManager.Builder()
                    .setAccessKey(BuildConfig.PICOVOICE_ACCESS_KEY)
                    .setKeywordPaths(new String[]{KEYWORD_ASSET})
                    .setSensitivities(new float[]{0.55f})
                    .build(this, keywordIndex -> onWakeWordDetected());
            manager.start();
            Log.i(TAG, "Local wake-word detection started");
            emit("listening", "Listening for MusicJP");
        } catch (Exception error) {
            Log.e(TAG, "Wake-word detector could not start", error);
            emit("error", error.getMessage() == null ? "Wake-word setup failed" : error.getMessage());
            stopDetector();
        } finally {
            starting = false;
        }
    }

    private void onWakeWordDetected() {
        Log.i(TAG, "MusicJP wake phrase detected");
        emit("detected", "MusicJP detected");
        stopDetector();
    }

    private void emit(String event, String message) {
        Intent intent = new Intent(ACTION_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("message", message);
        sendBroadcast(intent);
    }

    private void startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager notificationManager = getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "MusicJP hands-free", NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            channel.enableVibration(false);
            notificationManager.createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, NOTIFICATION_ID, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        Notification notification = builder.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("MusicJP hands-free")
                .setContentText("Listening locally for “MusicJP”")
                .setContentIntent(pending).setOngoing(true).setOnlyAlertOnce(true).setDefaults(0).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(NOTIFICATION_ID, notification);
    }

    private void stopDetector() {
        if (manager != null) {
            try { manager.stop(); } catch (Exception ignored) { }
            try { manager.delete(); } catch (Exception ignored) { }
            manager = null;
        }
        starting = false;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() { stopDetector(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
