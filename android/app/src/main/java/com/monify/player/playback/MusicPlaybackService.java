package com.monify.player.playback;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.SearchManager;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.browse.MediaBrowser;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.service.media.MediaBrowserService;
import android.util.Log;

import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;

import com.monify.player.MainActivity;
import com.monify.player.R;
import com.monify.player.voice.VoiceControlService;

import java.util.HashMap;
import java.util.Collections;
import java.util.List;
import java.util.Map;

public class MusicPlaybackService extends MediaBrowserService {
    public static final String ACTION_PLAY = "com.monify.player.PLAY";
    public static final String ACTION_PAUSE = "com.monify.player.PAUSE";
    public static final String ACTION_RESUME = "com.monify.player.RESUME";
    public static final String ACTION_STOP = "com.monify.player.STOP";
    public static final String ACTION_TOGGLE = "com.monify.player.TOGGLE";
    public static final String ACTION_NEXT = "com.monify.player.NEXT";
    public static final String ACTION_PREVIOUS = "com.monify.player.PREVIOUS";
    public static final String ACTION_SEEK = "com.monify.player.SEEK";
    public static final String EVENT_ACTION = "com.monify.player.MEDIA_EVENT";
    private static final String TAG = "MusicPlaybackService";
    private static final String CHANNEL_ID = "music_playback";
    private static final int NOTIFICATION_ID = 4107;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaSession session;
    private ExoPlayer player;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean prepared;
    private final Runnable prepareWatchdog = () -> {
        if (!prepared) {
            Log.w(TAG, "MediaPlayer prepare timed out after 12 seconds");
            failPlayback("Audio preparation timed out");
        }
    };
    private boolean resumeOnFocusGain;
    private boolean duckedForVoice;
    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
        Log.i(TAG, "Audio focus change=" + change + ", voiceSession=" + VoiceControlService.isVoiceSessionActive()
                + ", audioMode=" + (audioManager == null ? -1 : audioManager.getMode()));
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (VoiceControlService.isVoiceSessionActive() && audioManager != null
                    && audioManager.getMode() == AudioManager.MODE_NORMAL
                    && change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                if (player != null) {
                    player.setVolume(0.12f);
                    duckedForVoice = true;
                }
                Log.i(TAG, "Ducking instead of pausing for voice recognition focus");
                return;
            }
            boolean shouldResume = change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT && isPlaying();
            pause();
            resumeOnFocusGain = shouldResume;
        } else if (change == AudioManager.AUDIOFOCUS_GAIN && resumeOnFocusGain) {
            resumeOnFocusGain = false;
            resume();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK && player != null) {
            player.setVolume(0.25f);
        } else if (change == AudioManager.AUDIOFOCUS_GAIN && player != null) {
            player.setVolume(1f);
            duckedForVoice = false;
        }
    };
    private String title = "MusicJP";
    private String artist = "";
    private String mediaUrl = "";

    private final Runnable progressTask = new Runnable() {
        @Override public void run() {
            if (player != null && prepared) {
                publish("progress", player.isPlaying(), position(), duration());
                handler.postDelayed(this, 1000);
            }
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        createNotificationChannel();
        session = new MediaSession(this, "MusicJP playback");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(); }
            @Override public void onStop() { stopPlayback(true); }
            @Override public void onSkipToNext() { publish("next", isPlaying(), position(), duration()); }
            @Override public void onSkipToPrevious() { publish("previous", isPlaying(), position(), duration()); }
            @Override public void onSeekTo(long pos) { seek((int) pos); }
            @Override public void onPlayFromSearch(String query, Bundle extras) {
                forwardAssistantSearch(query, false);
            }
            @Override public void onPrepareFromSearch(String query, Bundle extras) { forwardAssistantSearch(query, true); }
        });
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this, 4107, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        session.setActive(true);
        setSessionToken(session.getSessionToken());
        publishState(false);
    }

    private void forwardAssistantSearch(String query, boolean prepareOnly) {
        Intent open = new Intent(this, MainActivity.class)
                .setAction(prepareOnly ? MainActivity.ACTION_ASSISTANT_PREPARE : MainActivity.ACTION_ASSISTANT_SEARCH)
                .putExtra(SearchManager.QUERY, query == null ? "" : query)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent request = PendingIntent.getActivity(this, 4108, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try { request.send(); }
        catch (PendingIntent.CanceledException exception) { Log.e(TAG, "Could not forward Assistant search", exception); }
    }

    @Override public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        if (!isGoogleAssistant(clientPackageName)) {
            Log.i(TAG, "Rejected media browser client " + clientPackageName);
            return null;
        }
        return new BrowserRoot("musicjp_root", null);
    }

    @Override public void onLoadChildren(String parentId, Result<List<MediaBrowser.MediaItem>> result) {
        result.sendResult(Collections.emptyList());
    }

    private boolean isGoogleAssistant(String packageName) {
        if (!"com.google.android.googlequicksearchbox".equals(packageName)) return false;
        try {
            android.content.pm.PackageInfo info;
            if (Build.VERSION.SDK_INT >= 28) {
                info = getPackageManager().getPackageInfo(packageName, android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                android.content.pm.Signature[] signatures = info.signingInfo.hasMultipleSigners()
                        ? info.signingInfo.getApkContentsSigners() : info.signingInfo.getSigningCertificateHistory();
                return info.signingInfo != null && hasAssistantSignature(signatures);
            }
            info = getPackageManager().getPackageInfo(packageName, android.content.pm.PackageManager.GET_SIGNATURES);
            return hasAssistantSignature(info.signatures);
        } catch (Exception exception) {
            Log.w(TAG, "Could not verify Google Assistant media browser", exception);
            return false;
        }
    }

    private boolean hasAssistantSignature(android.content.pm.Signature[] signatures) throws Exception {
        if (signatures == null) return false;
        java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
        for (android.content.pm.Signature signature : signatures) {
            byte[] hash = digest.digest(signature.toByteArray());
            StringBuilder hex = new StringBuilder();
            for (byte value : hash) hex.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
            String value = hex.toString();
            if ("f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83".equals(value)
                    || "1975b2f17177bc89a5dff31f9e64a6cae281a53dc1d1d59b1d147fe1c82afa00".equals(value)) return true;
        }
        return false;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            String url = intent.getStringExtra("url");
            if (url == null || url.trim().isEmpty()) {
                publish("error", false, 0, 0, "Missing audio URL");
                return START_NOT_STICKY;
            }
            title = intent.getStringExtra("title") == null ? "Unknown title" : intent.getStringExtra("title");
            artist = intent.getStringExtra("artist") == null ? "" : intent.getStringExtra("artist");
            playUrl(url);
        } else if (ACTION_PAUSE.equals(action)) {
            pause();
        } else if (ACTION_RESUME.equals(action) || ACTION_TOGGLE.equals(action)) {
            if (player != null && isPlaying()) pause(); else resume();
        } else if (ACTION_STOP.equals(action)) {
            stopPlayback(true);
        } else if (ACTION_NEXT.equals(action)) {
            publish("next", isPlaying(), position(), duration());
        } else if (ACTION_PREVIOUS.equals(action)) {
            publish("previous", isPlaying(), position(), duration());
        } else if (ACTION_SEEK.equals(action)) {
            seek(intent.getIntExtra("position", 0));
        }
        return START_NOT_STICKY;
    }

    private void playUrl(String url) {
        long playbackStartedAt = System.currentTimeMillis();
        Log.i(TAG, "Native playback started; url=" + url.substring(0, Math.min(120, url.length())));
        abandonFocus();
        if (!requestFocus()) {
            publish("error", false, 0, 0, "Audio focus is unavailable");
            return;
        }
        releasePlayer();
        mediaUrl = url;
        publish("loading", false, 0, 0);
        startForegroundCompat(buildNotification(false));
        Uri source = Uri.parse(url);
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(androidx.media3.common.C.USAGE_MEDIA)
                .setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), true);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    handler.removeCallbacks(prepareWatchdog);
                    prepared = true;
                    Log.i(TAG, "ExoPlayer ready in " + (System.currentTimeMillis() - playbackStartedAt) + " ms");
                    if (requestFocus()) {
                        player.play();
                        publishState(true);
                        updateNotification(true);
                        handler.removeCallbacks(progressTask);
                        handler.post(progressTask);
                    }
                } else if (playbackState == Player.STATE_ENDED) {
                    publish("ended", false, duration(), duration());
                    stopPlayback(false);
                }
            }
            @Override public void onPlayerError(PlaybackException error) {
                handler.removeCallbacks(prepareWatchdog);
                Log.e(TAG, "ExoPlayer failed code=" + error.errorCode
                        + " name=" + error.getErrorCodeName()
                        + " url=" + mediaUrl.substring(0, Math.min(160, mediaUrl.length())), error);
                failPlayback("Unable to play this audio stream");
            }
        });
        try {
            if ("content".equals(source.getScheme()) || "file".equals(source.getScheme())) {
                player.setMediaItem(MediaItem.fromUri(source));
            } else {
                Map<String, String> headers = new HashMap<>();
                headers.put("User-Agent", "Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36");
                headers.put("Referer", "https://www.youtube.com/");
                headers.put("Origin", "https://www.youtube.com");
                headers.put("Accept", "*/*");
                headers.put("Accept-Encoding", "identity");
                headers.put("Range", "bytes=0-");
                DefaultHttpDataSource.Factory dataSourceFactory =
                        new DefaultHttpDataSource.Factory()
                                .setUserAgent(headers.get("User-Agent"))
                                .setDefaultRequestProperties(headers)
                                .setAllowCrossProtocolRedirects(true)
                                .setConnectTimeoutMs(8000)
                                .setReadTimeoutMs(8000);
                ProgressiveMediaSource.Factory mediaSourceFactory =
                        new ProgressiveMediaSource.Factory(dataSourceFactory);
                player.setMediaSource(mediaSourceFactory.createMediaSource(MediaItem.fromUri(source)));
            }
            player.prepare();
            handler.removeCallbacks(prepareWatchdog);
            handler.postDelayed(prepareWatchdog, 12000);
        } catch (Exception error) {
            handler.removeCallbacks(prepareWatchdog);
            Log.e(TAG, "Could not open ExoPlayer source", error);
            failPlayback("Unable to open this audio source");
        }
    }

    private void failPlayback(String message) {
        publish("error", false, 0, 0, message);
        stopPlayback(false);
        stopSelf();
    }

    private void pause() {
        if (player != null && prepared && player.isPlaying()) player.pause();
        resumeOnFocusGain = false;
        publishState(false);
        updateNotification(false);
    }

    private void resume() {
        if (player == null || !prepared) {
            if (!mediaUrl.isEmpty()) playUrl(mediaUrl);
            return;
        }
        if (requestFocus()) {
            player.play();
            publishState(true);
            updateNotification(true);
            handler.removeCallbacks(progressTask);
            handler.post(progressTask);
        }
    }

    private void seek(int position) {
        if (player != null && prepared) {
            player.seekTo(Math.max(0, Math.min(position, duration())));
            publish("progress", isPlaying(), position(), duration());
        }
    }

    private void stopPlayback(boolean stopService) {
        handler.removeCallbacks(progressTask);
        releasePlayer();
        abandonFocus();
        mediaUrl = "";
        if (stopService) {
            publishState(false);
            publish("stopped", false, 0, 0);
        } else if (session != null) {
            session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY)
                    .setState(PlaybackState.STATE_STOPPED, 0, 0f).build());
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        if (stopService) stopSelf();
    }

    private void releasePlayer() {
        prepared = false;
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
    }

    private boolean requestFocus() {
        if (audioManager == null) return true;
        if (Build.VERSION.SDK_INT >= 26) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setOnAudioFocusChangeListener(focusListener).build();
            return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        //noinspection deprecation
        return audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
                == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
            focusRequest = null;
        } else {
            //noinspection deprecation
            audioManager.abandonAudioFocus(focusListener);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager notificationManager = getSystemService(NotificationManager.class);
            NotificationChannel existing = notificationManager.getNotificationChannel(CHANNEL_ID);
            if (existing != null && existing.getSound() != null) {
                notificationManager.deleteNotificationChannel(CHANNEL_ID);
            }
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Music playback", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Playback controls for MusicJP");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.enableLights(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(boolean playing) {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 10, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        builder.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(artist.isEmpty() ? "MusicJP" : artist)
                .setDefaults(0)
                .setContentIntent(contentIntent)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(action("Previous", ACTION_PREVIOUS, 11, android.R.drawable.ic_media_previous))
                .addAction(action(playing ? "Pause" : "Play", playing ? ACTION_PAUSE : ACTION_RESUME, 12,
                        playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play))
                .addAction(action("Next", ACTION_NEXT, 13, android.R.drawable.ic_media_next))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        return builder.build();
    }

    private Notification.Action action(String label, String action, int requestCode, int icon) {
        Intent intent = new Intent(this, MusicPlaybackService.class).setAction(action);
        PendingIntent pending = PendingIntent.getService(this, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(icon, label, pending).build();
    }

    private void updateNotification(boolean playing) {
        if (player == null) return;
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(playing));
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION_ID, notification);
    }

    private boolean isPlaying() { return player != null && prepared && player.isPlaying(); }
    private int position() { return player != null && prepared ? (int) player.getCurrentPosition() : 0; }
    private int duration() { return player != null && prepared ? (int) player.getDuration() : 0; }

    private void publishState(boolean playing) {
        if (session != null) {
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP
                    | PlaybackState.ACTION_PLAY_FROM_SEARCH | PlaybackState.ACTION_PREPARE_FROM_SEARCH;
            session.setMetadata(new android.media.MediaMetadata.Builder()
                    .putString(android.media.MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(android.media.MediaMetadata.METADATA_KEY_ARTIST, artist)
                    .putLong(android.media.MediaMetadata.METADATA_KEY_DURATION, duration()).build());
            session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : (mediaUrl.isEmpty() ? PlaybackState.STATE_STOPPED : PlaybackState.STATE_PAUSED),
                            position(), playing ? 1f : 0f).build());
        }
        publish(playing ? "playing" : "paused", playing, position(), duration());
    }

    private void publish(String event, boolean playing, int position, int duration) {
        publish(event, playing, position, duration, null);
    }

    private void publish(String event, boolean playing, int position, int duration, String error) {
        Intent intent = new Intent(EVENT_ACTION).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("playing", playing);
        intent.putExtra("position", position);
        intent.putExtra("duration", duration);
        if (error != null) intent.putExtra("error", error);
        if ("loading".equals(event) && session != null) {
            session.setMetadata(new android.media.MediaMetadata.Builder()
                    .putString(android.media.MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(android.media.MediaMetadata.METADATA_KEY_ARTIST, artist).build());
            session.setPlaybackState(new PlaybackState.Builder().setState(PlaybackState.STATE_BUFFERING, 0, 0f).build());
        }
        sendBroadcast(intent);
    }

    @Override public void onDestroy() {
        handler.removeCallbacks(progressTask);
        releasePlayer();
        abandonFocus();
        if (session != null) { session.setActive(false); session.release(); session = null; }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return super.onBind(intent); }
}
