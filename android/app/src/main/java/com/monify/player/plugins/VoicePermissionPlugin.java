package com.monify.player.plugins;

import android.Manifest;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

@CapacitorPlugin(
        name = "VoicePermissionPlugin",
        permissions = {
                @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO}),
                @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
                @Permission(alias = "storage_media", strings = {Manifest.permission.READ_MEDIA_AUDIO})
        }
)
public class VoicePermissionPlugin extends Plugin {
    @PluginMethod
    public void check(PluginCall call) {
        JSObject result = new JSObject();
        result.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED);
        result.put("notifications", android.os.Build.VERSION.SDK_INT < 33
                || getPermissionState("notifications") == PermissionState.GRANTED);
        result.put("music", android.os.Build.VERSION.SDK_INT < 33
                || getPermissionState("storage_media") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void request(PluginCall call) {
        requestPermissionForAliases(
                new String[] {"microphone", "notifications", "storage_media"},
                call,
                "voicePermissionCallback"
        );
    }

    @com.getcapacitor.annotation.PermissionCallback
    private void voicePermissionCallback(PluginCall call) {
        check(call);
    }
}
