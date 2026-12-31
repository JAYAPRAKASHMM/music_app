package com.monify.player.plugins;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.util.Log;
import android.content.IntentFilter;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.monify.player.voice.VoiceControlService;
import com.monify.player.voice.WakeWordService;

@CapacitorPlugin(name = "VoiceControlPlugin")
public class VoiceControlPlugin extends Plugin {
    private boolean registered;
    private boolean wakeReceiverRegistered;
    private final BroadcastReceiver wakeReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            JSObject data = new JSObject();
            data.put("event", intent.getStringExtra("event"));
            data.put("message", intent.getStringExtra("message"));
            notifyListeners("wakeWordEvent", data);
        }
    };
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            JSObject data = new JSObject();
            data.put("transcript", intent.getStringExtra("transcript"));
            data.put("message", intent.getStringExtra("message"));
            data.put("state", intent.getStringExtra("state"));
            data.put("errorCode", intent.getIntExtra("errorCode", -9999));
            notifyListeners("voiceResult", data);
        }
    };

    @Override
    public void load() {
        ContextCompat.registerReceiver(
                getContext(),
                receiver,
                new IntentFilter(VoiceControlService.ACTION_EVENT),
                ContextCompat.RECEIVER_NOT_EXPORTED
        );
        registered = true;
        ContextCompat.registerReceiver(getContext(), wakeReceiver, new IntentFilter(WakeWordService.ACTION_EVENT), ContextCompat.RECEIVER_NOT_EXPORTED);
        wakeReceiverRegistered = true;
    }

    @PluginMethod
    public void startWakeWord(PluginCall call) {
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), WakeWordService.class).setAction(WakeWordService.ACTION_START));
            call.resolve();
        } catch (RuntimeException error) {
            Log.e("MusicJPWakeWord", "Could not start wake-word service", error);
            call.reject("Could not start wake-word detection: " + error.getMessage());
        }
    }

    @PluginMethod
    public void stopWakeWord(PluginCall call) {
        getContext().startService(new Intent(getContext(), WakeWordService.class).setAction(WakeWordService.ACTION_STOP));
        call.resolve();
    }

    @PluginMethod
    public void startSession(PluginCall call) {
        try {
            ContextCompat.startForegroundService(
                    getContext(),
                    new Intent(getContext(), VoiceControlService.class)
                            .setAction(VoiceControlService.ACTION_START)
            );
            call.resolve();
        } catch (RuntimeException error) {
            Log.e("MusicJPVoice", "Could not start native voice session", error);
            call.reject("Could not start voice recognition: " + error.getMessage());
        }
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        getContext().sendBroadcast(
                new Intent(VoiceControlService.ACTION_STOP).setPackage(getContext().getPackageName())
        );
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (registered) {
            try { getContext().unregisterReceiver(receiver); } catch (RuntimeException ignored) {}
            registered = false;
        }
        if (wakeReceiverRegistered) {
            try { getContext().unregisterReceiver(wakeReceiver); } catch (RuntimeException ignored) {}
            wakeReceiverRegistered = false;
        }
        super.handleOnDestroy();
    }
}
