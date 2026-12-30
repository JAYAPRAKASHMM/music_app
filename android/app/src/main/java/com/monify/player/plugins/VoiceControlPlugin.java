package com.monify.player.plugins;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.monify.player.voice.VoiceControlService;
import com.monify.player.MainActivity;

@CapacitorPlugin(name = "VoiceControlPlugin", permissions = {
    @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO}),
    @Permission(alias = "audio_media", strings = {Manifest.permission.READ_MEDIA_AUDIO}),
    @Permission(alias = "storage_legacy", strings = {Manifest.permission.READ_EXTERNAL_STORAGE}),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class VoiceControlPlugin extends Plugin {
    private static final String TAG = "MusicJPVoice";
    private final Handler main = new Handler(Looper.getMainLooper());
    private ToneGenerator wakeTone;
    private boolean receiverRegistered;
    private final BroadcastReceiver serviceReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (MainActivity.ACTION_ASSISTANT_REQUEST.equals(intent.getAction())) {
                JSObject request = new JSObject();
                request.put("query", intent.getStringExtra(Intent.EXTRA_TEXT));
                request.put("prepareOnly", intent.getBooleanExtra("prepareOnly", false));
                notifyListeners("assistantRequest", request);
                return;
            }
            JSObject data = new JSObject();
            String event = intent.getStringExtra("event");
            data.put("state", intent.getStringExtra("state"));
            data.put("message", intent.getStringExtra("message"));
            data.put("transcript", intent.getStringExtra("transcript"));
            if (intent.hasExtra("errorCode")) data.put("errorCode", intent.getIntExtra("errorCode", -9999));
            if ("result".equals(event)) notifyListeners("voiceResult", data);
            else if ("error".equals(event)) {
                Log.e(TAG, "Voice service emitted errorCode=" + intent.getIntExtra("errorCode", -9999)
                        + ", messagePresent=" + (intent.getStringExtra("message") != null));
                notifyListeners("voiceError", data);
            }
            else notifyListeners("voiceSessionState", data);
        }
    };

    @Override public void load() {
        IntentFilter filter = new IntentFilter(VoiceControlService.ACTION_EVENT);
        filter.addAction(MainActivity.ACTION_ASSISTANT_REQUEST);
        ContextCompat.registerReceiver(getContext(), serviceReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
    }

    @PluginMethod public void consumeAssistantRequest(PluginCall call) {
        Intent intent = getActivity().getIntent();
        JSObject result = new JSObject();
        boolean available = MainActivity.isAssistantRequest(intent)
                && !intent.getBooleanExtra("musicjpAssistantConsumed", false);
        result.put("available", available);
        result.put("query", available ? MainActivity.assistantQuery(intent) : "");
        result.put("prepareOnly", available && MainActivity.ACTION_ASSISTANT_PREPARE.equals(intent.getAction()));
        if (available) intent.putExtra("musicjpAssistantConsumed", true);
        call.resolve(result);
    }

    @PluginMethod public void requestVoicePermissions(PluginCall call) {
        String[] aliases;
        if (Build.VERSION.SDK_INT >= 33) {
            aliases = new String[] {"microphone", "audio_media", "notifications"};
        } else {
            aliases = new String[] {"microphone", "storage_legacy"};
        }
        requestPermissionForAliases(aliases, call, "voicePermissionsResult");
    }

    @PermissionCallback private void voicePermissionsResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED);
        result.put("audio", Build.VERSION.SDK_INT >= 33
                ? getPermissionState("audio_media") == PermissionState.GRANTED
                : getPermissionState("storage_legacy") == PermissionState.GRANTED);
        result.put("notifications", Build.VERSION.SDK_INT < 33
                || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod public void checkVoicePermissions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED);
        result.put("audio", Build.VERSION.SDK_INT >= 33
                ? getPermissionState("audio_media") == PermissionState.GRANTED
                : getPermissionState("storage_legacy") == PermissionState.GRANTED);
        result.put("notifications", Build.VERSION.SDK_INT < 33
                || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod public void startSession(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Allow microphone access to start voice control.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Allow notifications so Android can show the active voice-listening control.");
            return;
        }
        try {
            Intent intent = new Intent(getContext(), VoiceControlService.class).setAction(VoiceControlService.ACTION_START);
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (RuntimeException exception) {
            Log.e(TAG, "Unable to start voice foreground service", exception);
            call.reject("Voice control could not start: " + exception.getMessage());
        }
    }

    @PluginMethod public void stopSession(PluginCall call) {
        getContext().sendBroadcast(new Intent(VoiceControlService.ACTION_STOP).setPackage(getContext().getPackageName()));
        call.resolve();
    }

    @PluginMethod public void continueSession(PluginCall call) {
        getContext().sendBroadcast(new Intent(VoiceControlService.ACTION_CONTINUE).setPackage(getContext().getPackageName()));
        call.resolve();
    }

    @PluginMethod public void playWakeBeep(PluginCall call) {
        try {
            if (wakeTone != null) {
                wakeTone.release();
                wakeTone = null;
            }
            ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 40);
            wakeTone = tone;
            if (!tone.startTone(ToneGenerator.TONE_PROP_BEEP, 140)) {
                tone.release();
                wakeTone = null;
                Log.w(TAG, "Wake beep ToneGenerator startTone returned false");
                call.reject("The wake-up beep could not be played.");
                return;
            }
            Log.i(TAG, "Wake beep started at 40 percent on STREAM_NOTIFICATION");
            main.postDelayed(() -> {
                if (wakeTone == tone) {
                    tone.stopTone();
                    tone.release();
                    wakeTone = null;
                }
            }, 200);
            call.resolve();
        } catch (RuntimeException exception) {
            Log.w(TAG, "Could not play the MusicJP wake beep", exception);
            call.reject("The wake-up beep could not be played.", exception);
        }
    }

    @Override protected void handleOnDestroy() {
        if (wakeTone != null) {
            try { wakeTone.release(); }
            catch (RuntimeException exception) { Log.w(TAG, "Wake beep cleanup failed", exception); }
            wakeTone = null;
        }
        if (receiverRegistered) {
            try { getContext().unregisterReceiver(serviceReceiver); }
            catch (RuntimeException exception) { Log.w(TAG, "Could not unregister voice receiver", exception); }
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }
}
