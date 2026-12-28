package com.monify.player.plugins;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

@CapacitorPlugin(name = "VoiceControlPlugin", permissions = {
    @Permission(alias = "microphone", strings = {android.Manifest.permission.RECORD_AUDIO})
})
public class VoiceControlPlugin extends Plugin {
    private static final String TAG = "MusicJPVoice";
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean sessionRequested;
    private boolean foreground = true;
    private boolean listening;
    private boolean destroyed;
    private int retryCount;
    private long generation;

    @PluginMethod
    public void startSession(PluginCall call) {
        runMain(() -> {
            if (destroyed) { call.reject("Voice control is unavailable because the screen is closing."); return; }
            if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
                requestPermissionForAlias("microphone", call, "microphonePermissionResult");
                return;
            }
            sessionRequested = true;
            foreground = true;
            retryCount = 0;
            call.resolve();
            emitState("starting", "Starting voice recognition");
            scheduleRecognition(250);
        });
    }

    @PermissionCallback
    private void microphonePermissionResult(PluginCall call) {
        runMain(() -> {
            if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
                emitError("Microphone permission was denied. Allow it in Android settings to use voice control.");
                call.reject("Microphone permission was denied.");
                return;
            }
            sessionRequested = true;
            foreground = true;
            retryCount = 0;
            call.resolve();
            emitState("starting", "Starting voice recognition");
            scheduleRecognition(250);
        });
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        runMain(() -> {
            sessionRequested = false;
            retryCount = 0;
            generation++;
            cancelRecognizer();
            emitState("stopped", "Voice control stopped");
            call.resolve();
        });
    }

    @PluginMethod
    public void continueSession(PluginCall call) {
        runMain(() -> {
            if (sessionRequested && foreground && !destroyed) scheduleRecognition(900);
            call.resolve();
        });
    }

    private void scheduleRecognition(long delayMs) {
        main.removeCallbacksAndMessages(null);
        if (!sessionRequested || !foreground || destroyed) return;
        long expected = generation;
        main.postDelayed(() -> {
            if (expected == generation) startRecognition(expected);
        }, delayMs);
    }

    private void startRecognition(long expected) {
        if (!sessionRequested || !foreground || destroyed || listening || expected != generation) return;
        try {
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                fail("No Android speech recognition service is available.", expected, false);
                return;
            }
            if (recognizer == null) recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new Listener(expected));
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            listening = true;
            emitState("listening", "Listening for “MusicJP”");
            recognizer.startListening(intent);
            Log.i(TAG, "Speech recognition started; SDK=" + android.os.Build.VERSION.SDK_INT);
        } catch (RuntimeException exception) {
            listening = false;
            Log.e(TAG, "Unable to start SpeechRecognizer", exception);
            fail("Voice recognition could not start: " + safeMessage(exception), expected, true);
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
        @Override public void onError(int error) {
            runMain(() -> {
                if (expected != generation || !sessionRequested || !foreground) return;
                listening = false;
                Log.w(TAG, "SpeechRecognizer error code=" + error);
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    fail("Android denied microphone access. Check MusicJP's microphone permission.", expected, false);
                } else if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    scheduleRecognition(1200);
                } else {
                    fail("Speech recognition ended (Android error " + error + "). Retrying shortly.", expected, true);
                }
            });
        }
        @Override public void onResults(Bundle results) {
            runMain(() -> {
                if (expected != generation || !sessionRequested || !foreground) return;
                listening = false;
                ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) {
                    JSObject data = new JSObject();
                    JSArray array = new JSArray();
                    for (String value : matches) array.put(value);
                    data.put("matches", array);
                    data.put("transcript", matches.get(0));
                    notifyListeners("voiceResult", data);
                    retryCount = 0;
                } else {
                    scheduleRecognition(1200);
                }
            });
        }
        @Override public void onPartialResults(Bundle partialResults) { }
        @Override public void onEvent(int eventType, Bundle params) { }
    }

    private void fail(String message, long expected, boolean retry) {
        emitError(message);
        if (retry && sessionRequested && foreground && expected == generation) {
            long delay = Math.min(30000, 1000L << Math.min(retryCount++, 5));
            scheduleRecognition(delay);
        }
    }

    private void cancelRecognizer() {
        listening = false;
        if (recognizer != null) {
            try { recognizer.cancel(); }
            catch (RuntimeException exception) { Log.w(TAG, "SpeechRecognizer cancel failed", exception); }
        }
    }

    private void emitState(String state, String message) {
        JSObject data = new JSObject();
        data.put("state", state);
        data.put("message", message);
        notifyListeners("voiceSessionState", data);
    }

    private void emitError(String message) {
        Log.w(TAG, message);
        JSObject data = new JSObject();
        data.put("message", message);
        notifyListeners("voiceError", data);
    }

    private String safeMessage(RuntimeException exception) {
        String message = exception.getMessage();
        return message == null || message.isEmpty() ? exception.getClass().getSimpleName() : message;
    }

    private void runMain(Runnable runnable) {
        if (Looper.myLooper() == Looper.getMainLooper()) runnable.run(); else main.post(runnable);
    }

    @Override protected void handleOnPause() {
        super.handleOnPause();
        runMain(() -> {
            foreground = false;
            generation++;
            main.removeCallbacksAndMessages(null);
            cancelRecognizer();
            emitState("paused", "Voice recognition paused while MusicJP is in the background");
        });
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        runMain(() -> {
            foreground = true;
            if (sessionRequested && !destroyed) {
                generation++;
                retryCount = 0;
                emitState("starting", "Resuming voice recognition");
                scheduleRecognition(1000);
            }
        });
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        sessionRequested = false;
        generation++;
        main.removeCallbacksAndMessages(null);
        runMain(() -> {
            cancelRecognizer();
            if (recognizer != null) {
                try { recognizer.destroy(); }
                catch (RuntimeException exception) { Log.w(TAG, "SpeechRecognizer destroy failed", exception); }
                recognizer = null;
            }
        });
        super.handleOnDestroy();
    }
}
