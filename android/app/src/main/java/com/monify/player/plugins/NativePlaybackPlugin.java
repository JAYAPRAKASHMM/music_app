package com.monify.player.plugins;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.Manifest;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import com.monify.player.playback.MusicPlaybackService;

@CapacitorPlugin(name = "NativePlaybackPlugin", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class NativePlaybackPlugin extends Plugin {
    private boolean receiverRegistered;
    private final BroadcastReceiver mediaReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            JSObject event = new JSObject();
            event.put("event", intent.getStringExtra("event"));
            event.put("playing", intent.getBooleanExtra("playing", false));
            event.put("position", intent.getIntExtra("position", 0));
            event.put("duration", intent.getIntExtra("duration", 0));
            String error = intent.getStringExtra("error");
            if (error != null) event.put("error", error);
            notifyListeners("playbackEvent", event);
        }
    };

    @Override public void load() {
        IntentFilter filter = new IntentFilter(MusicPlaybackService.EVENT_ACTION);
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(mediaReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else getContext().registerReceiver(mediaReceiver, filter);
        receiverRegistered = true;
    }

    @PluginMethod public void play(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionResult");
            return;
        }
        startPlayback(call);
    }

    @PermissionCallback private void notificationPermissionResult(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("Allow notifications so MusicJP can show lock-screen and playback controls.");
            return;
        }
        startPlayback(call);
    }

    private void startPlayback(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("A local file or audio stream URL is required.");
            return;
        }
        Intent intent = new Intent(getContext(), MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_PLAY)
                .putExtra("url", url)
                .putExtra("title", call.getString("title", "Unknown title"))
                .putExtra("artist", call.getString("artist", ""));
        if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(intent);
        else getContext().startService(intent);
        call.resolve();
    }

    @PluginMethod public void pause(PluginCall call) { command(call, MusicPlaybackService.ACTION_PAUSE); }
    @PluginMethod public void resume(PluginCall call) { command(call, MusicPlaybackService.ACTION_RESUME); }
    @PluginMethod public void toggle(PluginCall call) { command(call, MusicPlaybackService.ACTION_TOGGLE); }
    @PluginMethod public void stop(PluginCall call) { command(call, MusicPlaybackService.ACTION_STOP); }
    @PluginMethod public void next(PluginCall call) { command(call, MusicPlaybackService.ACTION_NEXT); }
    @PluginMethod public void previous(PluginCall call) { command(call, MusicPlaybackService.ACTION_PREVIOUS); }

    @PluginMethod public void seek(PluginCall call) {
        Intent intent = new Intent(getContext(), MusicPlaybackService.class).setAction(MusicPlaybackService.ACTION_SEEK)
                .putExtra("position", call.getInt("position", 0));
        getContext().startService(intent);
        call.resolve();
    }

    private void command(PluginCall call, String action) {
        getContext().startService(new Intent(getContext(), MusicPlaybackService.class).setAction(action));
        call.resolve();
    }

    @Override protected void handleOnDestroy() {
        if (receiverRegistered) {
            try { getContext().unregisterReceiver(mediaReceiver); } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }
}
