package com.monify.player.voice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.content.pm.ServiceInfo;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.monify.player.MainActivity;
import com.monify.player.R;

import java.util.ArrayList;
import java.util.Locale;

public class VoiceControlService extends Service {
    public static final String ACTION_START = "com.monify.player.voice.START";
    public static final String ACTION_STOP = "com.monify.player.voice.STOP";
    public static final String ACTION_EVENT = "com.monify.player.voice.EVENT";
    private static final String TAG = "MusicJPVoiceService";
    private static final String CHANNEL_ID = "music_voice_control";
    private static final int NOTIFICATION_ID = 6107;

    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean sessionRequested;
    private boolean listening;
    private boolean destroyed;
    private boolean usingOnDeviceRecognition;
    private int retryCount;
    private long generation;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_START.equals(intent.getAction())) {
            if (sessionRequested) return START_STICKY;
            sessionRequested = true;
            retryCount = 0;
            startVoiceForeground();
            scheduleRecognition(500);
        } else if (ACTION_STOP.equals(intent.getAction())) {
            stopSession();
        }
        return START_NOT_STICKY;
    }

    private void scheduleRecognition(long delayMs) {
        main.removeCallbacksAndMessages(null);
        if (!sessionRequested || destroyed) return;
        long expected = generation;
        main.postDelayed(() -> {
            if (expected == generation) startRecognition(expected);
        }, delayMs);
    }

    private void startRecognition(long expected) {
        if (!sessionRequested || destroyed || listening || expected != generation) return;
        try {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                emit("error", "", "No speech recognition provider is available", -1);
                scheduleRecognition(15000);
                return;
            }
            if (recognizer == null) {
                if (Build.VERSION.SDK_INT >= 31
                        && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                    recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
                    usingOnDeviceRecognition = true;
                    Log.i(TAG, "Using on-device speech recognition");
                } else {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(this);
                    usingOnDeviceRecognition = false;
                    Log.i(TAG, "Using network speech recognition");
                }
            }
            recognizer.setRecognitionListener(new Listener(expected));
            Intent request = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            request.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            request.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            request.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            listening = true;
            recognizer.startListening(request);
            Log.i(TAG, "Recognition started");
            emit("state", "", "Listening", -9999);
        } catch (RuntimeException error) {
            listening = false;
            Log.e(TAG, "Recognition start failed", error);
            emit("error", "", "Voice recognition could not start", -2);
            scheduleRecognition(1000);
        }
    }

    private final class Listener implements RecognitionListener {
        private final long expected;
        Listener(long expected) { this.expected = expected; }
        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onPartialResults(Bundle partialResults) {
            main.post(() -> {
                ArrayList<String> matches = partialResults == null
                        ? null
                        : partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) return;
                emit("partial", matches.get(0), "Heard: " + matches.get(0), -9999);
            });
        }
        @Override public void onEvent(int eventType, Bundle params) {}

        @Override public void onError(int error) {
            main.post(() -> {
                listening = false;
                Log.w(TAG, "Recognition error=" + error);
                if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    if (usingOnDeviceRecognition) {
                        scheduleRecognition(1400);
                    } else {
                        emit("state", "", "Listening stopped after no speech match", error);
                        stopSession();
                    }
                    return;
                }
                emit("error", "", "Speech recognition error " + error, error);
                scheduleRecognition(2000);
            });
        }

        @Override public void onResults(Bundle results) {
            main.post(() -> {
                listening = false;
                ArrayList<String> matches = results == null
                        ? null
                        : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) {
                    scheduleRecognition(1200);
                    return;
                }
                String transcript = matches.get(0);
                Log.i(TAG, "Recognition result: " + transcript);
                emit("result", transcript, "Heard: " + transcript, -9999);
                scheduleRecognition(1200);
            });
        }
    }

    private void emit(String event, String transcript, String message, int errorCode) {
        Intent intent = new Intent(ACTION_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("transcript", transcript);
        intent.putExtra("message", message);
        intent.putExtra("state", event);
        intent.putExtra("errorCode", errorCode);
        sendBroadcast(intent);
    }

    private void startVoiceForeground() {
        createNotificationChannel();
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, NOTIFICATION_ID, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Intent stop = new Intent(this, VoiceControlService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(
                this, NOTIFICATION_ID + 1, stop,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        Notification notification = builder
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("MusicJP voice control")
                .setContentText("Listening while MusicJP is active")
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setDefaults(0)
                .addAction(android.R.drawable.ic_media_pause, "Turn off", stopIntent)
                .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Voice control", NotificationManager.IMPORTANCE_LOW
            );
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.enableLights(false);
            manager.createNotificationChannel(channel);
        }
    }

    private void stopSession() {
        sessionRequested = false;
        generation++;
        main.removeCallbacksAndMessages(null);
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (RuntimeException ignored) {}
            recognizer = null;
        }
        listening = false;
        emit("state", "", "Voice listening stopped", -9999);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        destroyed = true;
        stopSession();
        super.onDestroy();
    }
}
