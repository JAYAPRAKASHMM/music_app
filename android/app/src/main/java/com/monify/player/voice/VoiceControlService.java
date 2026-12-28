package com.monify.player.voice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import androidx.core.content.ContextCompat;
import com.monify.player.MainActivity;
import com.monify.player.R;
import com.monify.player.playback.MusicPlaybackService;

import java.util.ArrayList;
import java.util.Locale;

/** User-enabled microphone foreground service; only runs while voice control is enabled. */
public class VoiceControlService extends Service {
    public static final String ACTION_START = "com.monify.player.voice.START";
    public static final String ACTION_STOP = "com.monify.player.voice.STOP";
    public static final String ACTION_CONTINUE = "com.monify.player.voice.CONTINUE";
    public static final String ACTION_SET_FOREGROUND = "com.monify.player.voice.SET_FOREGROUND";
    public static final String ACTION_EVENT = "com.monify.player.voice.EVENT";
    private static final String TAG = "MusicJPVoiceService";
    private static final String CHANNEL_ID = "music_voice_control";
    private static volatile boolean voiceSessionActive;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean sessionRequested;
    private boolean appForeground = true;
    private boolean listening;
    private boolean destroyed;
    private long armedUntil;
    private int retryCount;
    private long generation;
    private boolean receiverRegistered;
    private final BroadcastReceiver commandReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) stopSession();
            else if (ACTION_CONTINUE.equals(action)) {
                if (sessionRequested && !destroyed) scheduleRecognition(500);
            } else if (ACTION_SET_FOREGROUND.equals(action)) {
                appForeground = intent.getBooleanExtra("foreground", false);
                if (appForeground && sessionRequested && !listening) scheduleRecognition(500);
            }
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_STOP);
        filter.addAction(ACTION_CONTINUE);
        filter.addAction(ACTION_SET_FOREGROUND);
        ContextCompat.registerReceiver(this, commandReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_START.equals(action)) {
            sessionRequested = true;
            voiceSessionActive = true;
            appForeground = true;
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(6107, buildNotification(), android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(6107, buildNotification());
            }
            emit("state", "listening", "Listening for MusicJP");
            scheduleRecognition(250);
        } else if (ACTION_STOP.equals(action)) {
            stopSession();
        }
        return sessionRequested ? START_STICKY : START_NOT_STICKY;
    }

    private void scheduleRecognition(long delayMs) {
        main.removeCallbacksAndMessages(null);
        if (!sessionRequested || destroyed) return;
        long expected = generation;
        main.postDelayed(() -> { if (expected == generation) startRecognition(expected); }, delayMs);
    }

    private void startRecognition(long expected) {
        if (!sessionRequested || destroyed || listening || expected != generation) return;
        try {
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                emit("error", "", "No Android speech recognition service is available");
                scheduleRecognition(15000);
                return;
            }
            if (recognizer == null) recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new Listener(expected));
            Intent request = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            request.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            request.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            request.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            listening = true;
            recognizer.startListening(request);
            emit("state", "listening", armedUntil > System.currentTimeMillis()
                    ? "Listening for your command" : "Listening for MusicJP");
            Log.i(TAG, "Recognition started; foreground=" + appForeground);
        } catch (RuntimeException exception) {
            listening = false;
            Log.e(TAG, "SpeechRecognizer failed to start", exception);
            emit("error", "", "Voice recognition could not start");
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
                scheduleRecognition(error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        ? 900 : Math.min(30000, 1000L << Math.min(retryCount++, 5)));
            });
        }
        @Override public void onResults(Bundle results) {
            main.post(() -> {
                if (expected != generation || !sessionRequested) return;
                listening = false;
                ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) { scheduleRecognition(900); return; }
                retryCount = 0;
                String transcript = matches.get(0);
                if (!appForeground) {
                    handleLockedCommand(transcript);
                    scheduleRecognition(700);
                } else {
                    emit("result", transcript, "Heard: \"" + transcript + "\"");
                }
            });
        }
    }

    private void handleLockedCommand(String transcript) {
        String text = normalize(transcript);
        boolean activated = text.matches("^(hey )?(musicjp|music jp|music jaypee|music jay pee|music j p)( .*)?$");
        if (activated) {
            text = text.replaceFirst("^(hey )?(musicjp|music jp|music jaypee|music jay pee|music j p)\\s*", "").trim();
            if (text.isEmpty()) {
                armedUntil = System.currentTimeMillis() + 8000;
                emit("state", "awaitingCommand", "MusicJP heard. Say your command");
                return;
            }
        } else if (System.currentTimeMillis() < armedUntil) {
            armedUntil = 0;
        } else {
            return;
        }

        String command = null;
        if (text.matches("^(stop|stop music|stop the music|stop playback)$")) command = MusicPlaybackService.ACTION_STOP;
        else if (text.matches("^(pause|pass|boss|pause music|pause the music)$")) command = MusicPlaybackService.ACTION_PAUSE;
        else if (text.matches("^(resume|resume music|continue|continue playing)$")) command = MusicPlaybackService.ACTION_RESUME;
        else if (text.matches("^(next|next song|next track|skip|skip song|skip track)$")) command = MusicPlaybackService.ACTION_NEXT;
        else if (text.matches("^(previous|previous song|previous track|go back|play previous)$")) command = MusicPlaybackService.ACTION_PREVIOUS;
        if (command != null) {
            armedUntil = 0;
            Log.i(TAG, "Locked-screen command accepted: " + command);
            startService(new Intent(this, MusicPlaybackService.class).setAction(command));
            emit("state", "done", "Playback command completed");
        }
    }

    private String normalize(String input) {
        return input.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim().replaceAll("\\s+", " ");
    }

    private void emit(String event, String transcript, String message) {
        Intent intent = new Intent(ACTION_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("transcript", transcript);
        intent.putExtra("message", message);
        intent.putExtra("state", "state".equals(event) ? transcript : event);
        sendBroadcast(intent);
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
        state.putExtra("message", "Voice control is off");
        sendBroadcast(state);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private Notification buildNotification() {
        createNotificationChannel();
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, 6107, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stop = new Intent(this, VoiceControlService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(this, 6108, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        return builder.setSmallIcon(R.mipmap.ic_launcher).setContentTitle("MusicJP voice control")
                .setContentText("Say MusicJP and a command")
                .setContentIntent(content).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE)
                .addAction(android.R.drawable.ic_media_pause, "Turn off voice control", stopIntent).build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Voice control", NotificationManager.IMPORTANCE_LOW));
            }
        }
    }

    @Override public void onDestroy() {
        destroyed = true;
        sessionRequested = false;
        voiceSessionActive = false;
        generation++;
        main.removeCallbacksAndMessages(null);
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
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    public static boolean isVoiceSessionActive() { return voiceSessionActive; }
}
