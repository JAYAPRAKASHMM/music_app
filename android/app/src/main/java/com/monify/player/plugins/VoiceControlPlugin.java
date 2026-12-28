package com.monify.player.plugins;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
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

@CapacitorPlugin(name = "VoiceControlPlugin", permissions = {
    @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO}),
    @Permission(alias = "audio_media", strings = {Manifest.permission.READ_MEDIA_AUDIO}),
    @Permission(alias = "storage_legacy", strings = {Manifest.permission.READ_EXTERNAL_STORAGE}),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class VoiceControlPlugin extends Plugin {
    private static final String TAG = "MusicJPVoice";
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean receiverRegistered;
    private final BroadcastReceiver serviceReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            JSObject data = new JSObject();
            String event = intent.getStringExtra("event");
            data.put("state", intent.getStringExtra("state"));
            data.put("message", intent.getStringExtra("message"));
            data.put("transcript", intent.getStringExtra("transcript"));
            if ("result".equals(event)) notifyListeners("voiceResult", data);
            else if ("error".equals(event)) notifyListeners("voiceError", data);
            else notifyListeners("voiceSessionState", data);
        }
    };

    @Override public void load() {
        IntentFilter filter = new IntentFilter(VoiceControlService.ACTION_EVENT);
        ContextCompat.registerReceiver(getContext(), serviceReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
    }

    @PluginMethod public void requestStartupPermissions(PluginCall call) {
        String[] aliases;
        if (Build.VERSION.SDK_INT >= 33) {
            aliases = new String[] {"microphone", "audio_media", "notifications"};
        } else {
            aliases = new String[] {"microphone", "storage_legacy"};
        }
        requestPermissionForAliases(aliases, call, "startupPermissionsResult");
    }

    @PermissionCallback private void startupPermissionsResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED);
        result.put("audio", Build.VERSION.SDK_INT >= 33
                ? getPermissionState("audio_media") == PermissionState.GRANTED
                : getPermissionState("storage_legacy") == PermissionState.GRANTED);
        result.put("notifications", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod public void startSession(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Allow microphone access to start voice control.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Allow notifications so Android can show the active voice-control service.");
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

    private void setServiceForeground(boolean foreground) {
        Intent intent = new Intent(VoiceControlService.ACTION_SET_FOREGROUND)
                .setPackage(getContext().getPackageName()).putExtra("foreground", foreground);
        getContext().sendBroadcast(intent);
    }

    @Override protected void handleOnPause() {
        super.handleOnPause();
        runMain(() -> setServiceForeground(false));
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        runMain(() -> setServiceForeground(true));
    }

    @Override protected void handleOnDestroy() {
        if (receiverRegistered) {
            try { getContext().unregisterReceiver(serviceReceiver); }
            catch (RuntimeException exception) { Log.w(TAG, "Could not unregister voice receiver", exception); }
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }

    private void runMain(Runnable runnable) {
        if (Looper.myLooper() == Looper.getMainLooper()) runnable.run(); else main.post(runnable);
    }
}
