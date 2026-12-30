package com.monify.player.voice;

import android.app.Service;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.media.AudioManager;
import android.media.ToneGenerator;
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

/** User-enabled microphone session. The foreground notification keeps it available after screen lock. */
public class VoiceControlService extends Service {
    public static final String ACTION_START = "com.monify.player.voice.START";
    public static final String ACTION_STOP = "com.monify.player.voice.STOP";
    public static final String ACTION_CONTINUE = "com.monify.player.voice.CONTINUE";
    public static final String ACTION_EVENT = "com.monify.player.voice.EVENT";
    private static final String TAG = "MusicJPVoiceService";
    private static final String CHANNEL_ID = "music_voice_control";
    private static final int NOTIFICATION_ID = 6107;
    private static volatile boolean voiceSessionActive;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean sessionRequested;
    private boolean listening;
    private boolean destroyed;
    private int retryCount;
    private long generation;
    private boolean receiverRegistered;
    private ToneGenerator wakeTone;
    private long lastWakeBeepAtMs;
    private final BroadcastReceiver commandReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) stopSession();
            else if (ACTION_CONTINUE.equals(action)) {
                if (sessionRequested && !destroyed && !listening) scheduleRecognition(250);
            }
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_STOP);
        filter.addAction(ACTION_CONTINUE);
        ContextCompat.registerReceiver(this, commandReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_START.equals(intent.getAction())) {
            sessionRequested = true;
            voiceSessionActive = true;
            retryCount = 0;
            try {
                startVoiceForeground();
            } catch (RuntimeException exception) {
                Log.e(TAG, "Could not start microphone foreground service", exception);
                emit("error", "", "Android could not keep voice listening active: " + exception.getMessage(), -3);
                stopSession();
                return START_NOT_STICKY;
            }
            emit("state", "listening", "Listening for MusicJP until you turn voice control off");
            scheduleRecognition(200);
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
                emit("error", "", "No Android speech recognition service is available", -1);
                scheduleRecognition(15000);
                return;
            }
            if (recognizer == null) {
                if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                    recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
                    Log.i(TAG, "Using on-device speech recognition");
                } else {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(this);
                    Log.i(TAG, "Using Android speech recognition provider");
                }
            }
            recognizer.setRecognitionListener(new Listener(expected));
            Intent request = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            request.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            request.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            request.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            listening = true;
            recognizer.startListening(request);
            Log.i(TAG, "Recognition started; foreground-only session active");
        } catch (RuntimeException exception) {
            listening = false;
            Log.e(TAG, "SpeechRecognizer failed to start", exception);
            emit("error", "", "Voice recognition could not start. It will retry while MusicJP stays open.", -2);
            scheduleRecognition(Math.min(30000, 1000L << Math.min(retryCount++, 5)));
        }
    }

    private final class Listener implements RecognitionListener {
        private final long expected;
        Listener(long expected) { this.expected = expected; }
        @Override public void onReadyForSpeech(Bundle params) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float rmsdB) { }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onPartialResults(Bundle partialResults) { }
        @Override public void onEvent(int eventType, Bundle params) { }
        @Override public void onError(int error) {
            main.post(() -> {
                if (expected != generation || !sessionRequested) return;
                listening = false;
                Log.w(TAG, "Recognition error=" + error);
                if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    retryCount = 0;
                    scheduleRecognition(450);
                    return;
                }
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    emit("error", "", "Android denied microphone access. Check MusicJP permissions.", error);
                    stopSession();
                    return;
                }
                emit("error", "", "Speech recognition stopped (Android error " + error + "). Retrying while voice control is enabled.", error);
                scheduleRecognition(Math.min(30000, 1000L << Math.min(retryCount++, 5)));
            });
        }
        @Override public void onResults(Bundle results) {
            main.post(() -> {
                if (expected != generation || !sessionRequested) return;
                listening = false;
                ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) { scheduleRecognition(450); return; }
                retryCount = 0;
                String transcript = matches.get(0);
                Log.i(TAG, "Recognition result received; transcript=\"" + transcript + "\"");
                float[] confidenceScores = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                float confidence = confidenceScores != null && confidenceScores.length > 0
                        ? confidenceScores[0] : -1f;
                Log.i(TAG, "Recognition confidence=" + confidence);
                boolean exactWake = isExactWakePhrase(transcript);
                if (exactWake && (confidence < 0f || confidence >= 0.85f)) {
                    playWakeBeep();
                }
                emit("result", transcript, "Heard: \"" + transcript + "\"");
                scheduleRecognition(350);
            });
        }
    }

    private void startVoiceForeground() {
        createNotificationChannel();
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, NOTIFICATION_ID, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stop = new Intent(this, VoiceControlService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(this, NOTIFICATION_ID + 1, stop,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        Notification notification = builder.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("MusicJP voice control is on")
                .setContentText("Say MusicJP and a command. Tap Turn off to stop listening.")
                .setDefaults(0)
                .setOnlyAlertOnce(true)
                .setContentIntent(contentIntent).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE)
                .addAction(android.R.drawable.ic_media_pause, "Turn off", stopIntent).build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
            if (existing != null && existing.getSound() != null) {
                manager.deleteNotificationChannel(CHANNEL_ID);
            }
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                    "Voice control", NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.enableLights(false);
            manager.createNotificationChannel(channel);
        }
    }

    private void emit(String event, String transcript, String message) {
        emit(event, transcript, message, Integer.MIN_VALUE);
    }

    private boolean isExactWakePhrase(String transcript) {
        if (transcript == null) return false;
        String normalized = transcript.toLowerCase(Locale.US)
                .replaceAll("[^a-z0-9]+", " ").trim();
        return normalized.equals("music jp")
                || normalized.equals("musicjp")
                || normalized.equals("hey music jp")
                || normalized.equals("hey musicjp")
                || normalized.startsWith("music jp play ")
                || normalized.startsWith("musicjp play ")
                || normalized.startsWith("hey music jp play ")
                || normalized.startsWith("hey musicjp play ")
                || normalized.startsWith("music jp pause")
                || normalized.startsWith("musicjp pause")
                || normalized.startsWith("music jp resume")
                || normalized.startsWith("musicjp resume")
                || normalized.startsWith("music jp stop")
                || normalized.startsWith("musicjp stop")
                || normalized.startsWith("music jp next")
                || normalized.startsWith("musicjp next")
                || normalized.startsWith("music jp previous")
                || normalized.startsWith("musicjp previous");
    }

    private void playWakeBeep() {
        main.post(() -> {
            long now = System.currentTimeMillis();
            if (now - lastWakeBeepAtMs < 30000) {
                Log.i(TAG, "Wake beep suppressed during repeat cooldown");
                return;
            }
            lastWakeBeepAtMs = now;
            try {
                if (wakeTone != null) {
                    wakeTone.release();
                    wakeTone = null;
                }
                ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 40);
                wakeTone = tone;
                if (!tone.startTone(ToneGenerator.TONE_PROP_BEEP, 140)) {
                    Log.w(TAG, "Native wake beep startTone returned false");
                    tone.release();
                    wakeTone = null;
                    return;
                }
                Log.i(TAG, "Native wake beep started at 40 percent");
                main.postDelayed(() -> {
                    if (wakeTone == tone) {
                        tone.stopTone();
                        tone.release();
                        wakeTone = null;
                    }
                }, 200);
            } catch (RuntimeException exception) {
                Log.w(TAG, "Native wake beep failed", exception);
            }
        });
    }

    private void emit(String event, String transcript, String message, int errorCode) {
        Intent intent = new Intent(ACTION_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("transcript", transcript);
        intent.putExtra("message", message);
        intent.putExtra("state", "state".equals(event) ? transcript : event);
        if (errorCode != Integer.MIN_VALUE) intent.putExtra("errorCode", errorCode);
        sendBroadcast(intent);
        if ("error".equals(event)) Log.e(TAG, "Voice error code=" + errorCode + ": " + message);
    }

    private void stopSession() {
        sessionRequested = false;
        voiceSessionActive = false;
        generation++;
        main.removeCallbacksAndMessages(null);
        if (recognizer != null) {
            try { recognizer.cancel(); recognizer.destroy(); }
            catch (RuntimeException exception) { Log.w(TAG, "Recognizer cleanup failed", exception); }
            recognizer = null;
        }
        listening = false;
        Intent state = new Intent(ACTION_EVENT).setPackage(getPackageName());
        state.putExtra("event", "state");
        state.putExtra("state", "stopped");
        state.putExtra("message", "Voice listening is off");
        sendBroadcast(state);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        destroyed = true;
        sessionRequested = false;
        voiceSessionActive = false;
        generation++;
        main.removeCallbacksAndMessages(null);
        if (wakeTone != null) {
            try { wakeTone.release(); }
            catch (RuntimeException exception) { Log.w(TAG, "Wake beep cleanup failed", exception); }
            wakeTone = null;
        }
        if (recognizer != null) {
            try { recognizer.cancel(); recognizer.destroy(); }
            catch (RuntimeException exception) { Log.w(TAG, "Recognizer destroy failed", exception); }
            recognizer = null;
        }
        if (receiverRegistered) {
            try { unregisterReceiver(commandReceiver); }
            catch (RuntimeException exception) { Log.w(TAG, "Voice service receiver cleanup failed", exception); }
            receiverRegistered = false;
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    public static boolean isVoiceSessionActive() { return voiceSessionActive; }
}
