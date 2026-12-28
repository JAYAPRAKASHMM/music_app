package com.monify.player.voice;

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

import java.util.ArrayList;
import java.util.Locale;

/** Explicitly enabled recognizer that only runs while the MusicJP activity is foregrounded. */
public class VoiceControlService extends Service {
    public static final String ACTION_START = "com.monify.player.voice.START";
    public static final String ACTION_STOP = "com.monify.player.voice.STOP";
    public static final String ACTION_CONTINUE = "com.monify.player.voice.CONTINUE";
    public static final String ACTION_SET_FOREGROUND = "com.monify.player.voice.SET_FOREGROUND";
    public static final String ACTION_EVENT = "com.monify.player.voice.EVENT";
    private static final String TAG = "MusicJPVoiceService";
    private static volatile boolean voiceSessionActive;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean sessionRequested;
    private boolean appForeground = true;
    private boolean listening;
    private boolean destroyed;
    private int retryCount;
    private long generation;
    private boolean receiverRegistered;
    private final BroadcastReceiver commandReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) stopSession();
            else if (ACTION_CONTINUE.equals(action)) {
                if (sessionRequested && appForeground && !destroyed && !listening) scheduleRecognition(250);
            } else if (ACTION_SET_FOREGROUND.equals(action)) {
                appForeground = intent.getBooleanExtra("foreground", false);
                if (!appForeground && sessionRequested) stopSession();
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
        if (ACTION_START.equals(intent.getAction())) {
            sessionRequested = true;
            voiceSessionActive = true;
            appForeground = true;
            retryCount = 0;
            emit("state", "listening", "Listening for MusicJP while the app is open");
            scheduleRecognition(200);
        } else if (ACTION_STOP.equals(intent.getAction())) {
            stopSession();
        }
        return START_NOT_STICKY;
    }

    private void scheduleRecognition(long delayMs) {
        main.removeCallbacksAndMessages(null);
        if (!sessionRequested || !appForeground || destroyed) return;
        long expected = generation;
        main.postDelayed(() -> {
            if (expected == generation) startRecognition(expected);
        }, delayMs);
    }

    private void startRecognition(long expected) {
        if (!sessionRequested || !appForeground || destroyed || listening || expected != generation) return;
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
                if (expected != generation || !sessionRequested || !appForeground) return;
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
                emit("error", "", "Speech recognition stopped (Android error " + error + "). Retrying while MusicJP is open.", error);
                scheduleRecognition(Math.min(30000, 1000L << Math.min(retryCount++, 5)));
            });
        }
        @Override public void onResults(Bundle results) {
            main.post(() -> {
                if (expected != generation || !sessionRequested || !appForeground) return;
                listening = false;
                ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) { scheduleRecognition(450); return; }
                retryCount = 0;
                String transcript = matches.get(0);
                emit("result", transcript, "Heard: \"" + transcript + "\"");
                // JavaScript calls continueSession after it finishes this command.
            });
        }
    }

    private void emit(String event, String transcript, String message) {
        emit(event, transcript, message, Integer.MIN_VALUE);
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
        stopSelf();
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
