package com.monify.player.voice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import com.monify.player.MainActivity;
import com.monify.player.R;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.SpeechService;
import org.vosk.android.RecognitionListener;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class VoiceControlService extends Service implements RecognitionListener {
    public static final String ACTION_START = "com.monify.player.voice.START";
    public static final String ACTION_START_WAKE = "com.monify.player.voice.START_WAKE";
    public static final String ACTION_STOP = "com.monify.player.voice.STOP";
    public static final String ACTION_EVENT = "com.monify.player.voice.EVENT";
    public static final String ACTION_WAKE_EVENT = "com.monify.player.wake.EVENT";
    private static final String TAG = "MusicJPVosk";
    private static final String CHANNEL_ID = "music_voice_control_quiet_v2";
    private static final int NOTIFICATION_ID = 6107;
    private static final String MODEL_NAME = "vosk-model-small-en-in-0.4";
    private static final String MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip";
    private static final String MODEL_SHA256 = "20663dcac4d5cb783a579c54d98339344a688e4ec6e1b4a4b059fd1235454cc7";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean active;
    private volatile boolean commandOnly;
    private volatile boolean awaitingCommand;
    private volatile long commandDeadline;
    private Model model;
    private Recognizer recognizer;
    private SpeechService speechService;

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopListening();
        } else if (ACTION_START_WAKE.equals(action)) {
            commandOnly = false;
            if (!active) startListening();
        } else if (ACTION_START.equals(action)) {
            commandOnly = true;
            awaitingCommand = false;
            if (!active) startListening();
        }
        return START_NOT_STICKY;
    }

    private void startListening() {
        if (active) return;
        active = true;
        startVoiceForeground();
        emit("state", "", "Preparing offline voice model", -9999);
        worker.execute(() -> {
            try {
                File modelDir = ensureModelInstalled();
                if (!active) return;
                Model loadedModel = new Model(modelDir.getAbsolutePath());
                Recognizer loadedRecognizer = new Recognizer(loadedModel, 16000.0f);
                SpeechService loadedSpeech = new SpeechService(loadedRecognizer, 16000.0f);
                model = loadedModel;
                recognizer = loadedRecognizer;
                speechService = loadedSpeech;
                if (!loadedSpeech.startListening(this)) throw new IllegalStateException("Vosk microphone is already active");
                emit("state", "", "Listening", -9999);
                if (!commandOnly) emitWake("listening", "Listening locally for MusicJP");
            } catch (Exception error) {
                Log.e(TAG, "Offline voice startup failed", error);
                emit("error", "", "Offline voice setup failed: " +
                        (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()), -2);
                stopListening();
            }
        });
    }

    private File ensureModelInstalled() throws Exception {
        File root = new File(getFilesDir(), "vosk");
        File installed = new File(root, MODEL_NAME);
        if (new File(installed, "am").isDirectory() && new File(installed, "conf").isDirectory()) return installed;
        if (!root.exists() && !root.mkdirs()) throw new IllegalStateException("Cannot create model directory");
        File archive = new File(root, MODEL_NAME + ".zip.part");
        File staging = new File(root, MODEL_NAME + ".staging");
        deleteRecursively(staging);
        HttpURLConnection connection = (HttpURLConnection) new URL(MODEL_URL).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        connection.setRequestProperty("User-Agent", "MusicJP-Android");
        try {
            connection.connect();
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new IllegalStateException("Model download HTTP " + status);
            try (InputStream in = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream out = new FileOutputStream(archive)) {
                byte[] buffer = new byte[32768];
                int count;
                while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
                out.getFD().sync();
            }
        } finally { connection.disconnect(); }
        if (!MODEL_SHA256.equals(sha256(archive))) {
            archive.delete();
            throw new SecurityException("Downloaded voice model failed SHA-256 verification");
        }
        if (!staging.mkdirs()) throw new IllegalStateException("Cannot create model staging directory");
        String prefix = MODEL_NAME + "/";
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(new FileInputStream(archive)))) {
            ZipEntry entry;
            byte[] buffer = new byte[32768];
            while ((entry = zip.getNextEntry()) != null) {
                String name = entry.getName();
                if (name.startsWith("/") || name.contains("../") || name.equals("..")) throw new SecurityException("Unsafe path in model archive");
                String relative = name.startsWith(prefix) ? name.substring(prefix.length()) : name;
                if (relative.isEmpty()) continue;
                File output = new File(staging, relative);
                String canonicalRoot = staging.getCanonicalPath() + File.separator;
                if (!output.getCanonicalPath().startsWith(canonicalRoot)) throw new SecurityException("Unsafe model archive path");
                if (entry.isDirectory()) {
                    if (!output.isDirectory() && !output.mkdirs()) throw new IllegalStateException("Cannot create model folder");
                } else {
                    File parent = output.getParentFile();
                    if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IllegalStateException("Cannot create model folder");
                    try (FileOutputStream out = new FileOutputStream(output)) {
                        int count;
                        while ((count = zip.read(buffer)) != -1) out.write(buffer, 0, count);
                    }
                }
                zip.closeEntry();
            }
        }
        if (!new File(staging, "am").isDirectory() || !new File(staging, "conf").isDirectory()) throw new IllegalStateException("Model archive is incomplete");
        deleteRecursively(installed);
        if (!staging.renameTo(installed)) throw new IllegalStateException("Could not install offline voice model");
        archive.delete();
        return installed;
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[32768];
            int count;
            while ((count = in.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder result = new StringBuilder();
        for (byte b : digest.digest()) result.append(String.format(Locale.US, "%02x", b & 0xff));
        return result.toString();
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) for (File child : children) deleteRecursively(child);
        }
        file.delete();
    }

    @Override public void onResult(String hypothesis) {
        String text = extractText(hypothesis, "text");
        if (!text.isEmpty()) handleTranscript(text);
    }
    @Override public void onPartialResult(String hypothesis) {
        String partial = extractText(hypothesis, "partial");
        if (!partial.isEmpty()) emit("partial", partial, "Hearing speech", -9999);
    }
    @Override public void onFinalResult(String hypothesis) {
        String text = extractText(hypothesis, "text");
        if (!text.isEmpty()) handleTranscript(text);
    }
    @Override public void onError(Exception error) {
        Log.e(TAG, "Vosk recognition failed", error);
        emit("error", "", "Microphone recognition failed: " +
                (error.getMessage() == null ? "unknown error" : error.getMessage()), -3);
        stopListening();
    }
    @Override public void onTimeout() { }

    private static String extractText(String json, String key) {
        try { return new JSONObject(json).optString(key, "").trim(); }
        catch (Exception ignored) { return ""; }
    }

    private void handleTranscript(String transcript) {
        String normalized = transcript.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", " ").trim().replaceAll("\\s+", " ");
        int wakeAt = wakePhraseEnd(normalized);
        if (commandOnly) {
            emit("result", transcript, "Heard: " + transcript, -9999);
            stopListening();
            return;
        }
        if (wakeAt >= 0) {
            String remainder = normalized.substring(wakeAt).trim();
            if (!remainder.isEmpty()) {
                emit("result", "MusicJP " + remainder, "Heard: " + transcript, -9999);
                return;
            }
            awaitingCommand = true;
            commandDeadline = System.currentTimeMillis() + 8000L;
            emitWake("detected", "MusicJP detected; listening for a command");
            return;
        }
        if (awaitingCommand) {
            if (System.currentTimeMillis() <= commandDeadline) {
                awaitingCommand = false;
                emit("result", "MusicJP " + transcript, "Heard: " + transcript, -9999);
            } else awaitingCommand = false;
        }
    }

    private static int wakePhraseEnd(String text) {
        String[] variants = {"musicjp", "music jp", "music jay pee", "music jaypee", "music j p"};
        for (String variant : variants) {
            if (text.equals(variant)) return text.length();
            if (text.startsWith(variant + " ")) return variant.length();
        }
        return -1;
    }

    private void emitWake(String event, String message) {
        Intent intent = new Intent(ACTION_WAKE_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("message", message);
        sendBroadcast(intent);
    }
    private void emit(String event, String transcript, String message, int errorCode) {
        Intent intent = new Intent(ACTION_EVENT).setPackage(getPackageName());
        intent.putExtra("event", event);
        intent.putExtra("transcript", transcript);
        intent.putExtra("message", message);
        intent.putExtra("state", event);
        intent.putExtra("errorCode", errorCode);
        sendBroadcast(intent);
    }

    private void startVoiceForeground() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Voice control (silent)", NotificationManager.IMPORTANCE_MIN);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stop = new Intent(this, VoiceControlService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(this, NOTIFICATION_ID + 1, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        Notification notification = builder.setSmallIcon(R.mipmap.ic_launcher).setContentTitle("MusicJP voice control")
                .setContentText("Offline listening is active").setContentIntent(contentIntent)
                .setOngoing(true).setOnlyAlertOnce(true).setDefaults(0)
                .addAction(android.R.drawable.ic_media_pause, "Turn off", stopIntent).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(NOTIFICATION_ID, notification);
    }

    private void stopListening() {
        active = false;
        awaitingCommand = false;
        SpeechService currentSpeech = speechService;
        speechService = null;
        Recognizer currentRecognizer = recognizer;
        recognizer = null;
        Model currentModel = model;
        model = null;
        if (currentSpeech != null) worker.execute(() -> {
            try { currentSpeech.cancel(); } catch (RuntimeException ignored) { }
            try { currentSpeech.shutdown(); } catch (RuntimeException ignored) { }
        });
        if (currentRecognizer != null) worker.execute(() -> { try { currentRecognizer.close(); } catch (RuntimeException ignored) { } });
        if (currentModel != null) worker.execute(() -> { try { currentModel.close(); } catch (RuntimeException ignored) { } });
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        stopListening();
        worker.shutdown();
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
