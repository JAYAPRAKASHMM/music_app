package com.monify.player;

import android.os.Bundle;
import android.content.Intent;
import android.provider.MediaStore;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    public static final String ACTION_ASSISTANT_SEARCH = "com.monify.player.ASSISTANT_SEARCH";
    public static final String ACTION_ASSISTANT_PREPARE = "com.monify.player.ASSISTANT_PREPARE";
    public static final String ACTION_ASSISTANT_REQUEST = "com.monify.player.ASSISTANT_REQUEST";
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(com.monify.player.plugins.LocalBackendPlugin.class);
        registerPlugin(com.monify.player.plugins.VoiceControlPlugin.class);
        registerPlugin(com.monify.player.plugins.NativePlaybackPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (isAssistantRequest(intent)) {
            Intent request = new Intent(ACTION_ASSISTANT_REQUEST).setPackage(getPackageName());
            request.putExtra(Intent.EXTRA_TEXT, assistantQuery(intent));
            request.putExtra("prepareOnly", ACTION_ASSISTANT_PREPARE.equals(intent.getAction()));
            sendBroadcast(request);
        }
    }

    public static boolean isAssistantRequest(Intent intent) {
        return intent != null && (MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(intent.getAction())
                || ACTION_ASSISTANT_SEARCH.equals(intent.getAction())
                || ACTION_ASSISTANT_PREPARE.equals(intent.getAction()));
    }

    public static String assistantQuery(Intent intent) {
        if (intent == null) return "";
        String query = intent.getStringExtra(android.app.SearchManager.QUERY);
        if (query == null || query.trim().isEmpty()) query = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (query == null || query.trim().isEmpty()) query = intent.getStringExtra("android.intent.extra.title");
        return query == null ? "" : query.trim();
    }
}
