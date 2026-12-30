package com.monify.player;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(com.monify.player.plugins.LocalBackendPlugin.class);
        registerPlugin(com.monify.player.plugins.VoiceControlPlugin.class);
        registerPlugin(com.monify.player.plugins.VoicePermissionPlugin.class);
        registerPlugin(com.monify.player.plugins.VoicePermissionPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
