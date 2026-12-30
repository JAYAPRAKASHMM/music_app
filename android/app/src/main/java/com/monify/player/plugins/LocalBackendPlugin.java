package com.monify.player.plugins;

import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.schabi.newpipe.extractor.MediaFormat;
import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.ServiceList;
import org.schabi.newpipe.extractor.downloader.Downloader;
import org.schabi.newpipe.extractor.downloader.Request;
import org.schabi.newpipe.extractor.downloader.Response;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.StreamInfo;

import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;

import android.Manifest;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.PermissionState;

@CapacitorPlugin(
    name = "LocalBackendPlugin",
    permissions = {
        @Permission(
            alias = "storage_legacy",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
        ),
        @Permission(
            alias = "storage_media",
            strings = {
                Manifest.permission.READ_MEDIA_AUDIO
            }
        )
    }
)
public class LocalBackendPlugin extends Plugin {
    private static final String TAG = "LocalBackendPlugin";
    static {
        System.setProperty("java.net.preferIPv4Stack", "true");
    }
    private static final long STREAM_CACHE_TTL_MS = 10 * 60 * 1000L;
    private final Map<String, CachedStream> streamCache = new HashMap<>();
    private final Map<String, Future<AudioSelection>> streamResolutionJobs = new HashMap<>();
    private final ExecutorService streamResolver = Executors.newCachedThreadPool();
    private static final String USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
            "AppleWebKit/537.36 (KHTML, like Gecko) " +
            "Chrome/124.0.0.0 Safari/537.36";
    private static volatile boolean initialized = false;

    @Override
    public void load() {
        super.load();
        if (!initialized) {
            try {
                NewPipe.init(new SimpleDownloader());
                initialized = true;
                Log.d(TAG, "NewPipeExtractor initialized");
            } catch (Exception e) {
                Log.e(TAG, "NewPipeExtractor init failed", e);
            }
        }
    }

    @PluginMethod
    public void getStreamUrl(PluginCall call) {
        String videoUrl = call.getString("url");
        if (videoUrl == null || videoUrl.isEmpty()) {
            call.reject("Must provide a video url");
            return;
        }

        if (!initialized) {
            call.reject("NewPipeExtractor not initialized yet");
            return;
        }

        getBridge().execute(() -> {
            try {
                AudioSelection selection = resolvePreferredAudioStream(videoUrl);
                JSObject result = new JSObject();
                result.put("url", selection.url);
                result.put("mimeType", selection.mimeType);
                result.put("extension", selection.extension);
                JSArray fallbackUrls = new JSArray();
                for (String fallbackUrl : selection.fallbackUrls) fallbackUrls.put(fallbackUrl);
                result.put("fallbackUrls", fallbackUrls);
                call.resolve(result);
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                Log.e(TAG, "getStreamUrl failed", e);
                call.reject("Failed to resolve stream URL: " + msg);
            }
        });
    }

    @PluginMethod
    public void download(PluginCall call) {
        String videoUrl = call.getString("url");
        if (videoUrl == null || videoUrl.isEmpty()) {
            call.reject("Must provide a video url");
            return;
        }

        if (!initialized) {
            call.reject("NewPipeExtractor not initialized yet");
            return;
        }

        final String requestedTitle = call.getString("title", "song");
        getBridge().execute(() -> {
            try {
                AudioSelection selection = resolvePreferredAudioStream(videoUrl);
                String safeTitle = sanitizeFileName(requestedTitle);
                String fileName = safeTitle + "." + selection.extension;

                DownloadManager downloadManager =
                        (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                if (downloadManager == null) {
                    call.reject("Android DownloadManager is unavailable");
                    return;
                }

                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(selection.url));
                request.setTitle(safeTitle);
                request.setDescription("Monify audio download");
                request.setMimeType(selection.mimeType);
                request.addRequestHeader("User-Agent", USER_AGENT);
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(true);
                request.setVisibleInDownloadsUi(true);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);

                long downloadId = downloadManager.enqueue(request);

                JSObject result = new JSObject();
                result.put("downloadId", downloadId);
                result.put("filename", fileName);
                result.put("mimeType", selection.mimeType);
                call.resolve(result);
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                Log.e(TAG, "download failed", e);
                call.reject("Failed to start download: " + msg);
            }
        });
    }

    @PluginMethod
    public void getSavedSongs(PluginCall call) {
        String alias = (android.os.Build.VERSION.SDK_INT >= 33) ? "storage_media" : "storage_legacy";
        
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias, call, "getSavedSongsCallback");
            return;
        }
        executeGetSavedSongs(call, true);
    }

    @PermissionCallback
    private void getSavedSongsCallback(PluginCall call) {
        String alias = (android.os.Build.VERSION.SDK_INT >= 33) ? "storage_media" : "storage_legacy";
        
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            executeGetSavedSongs(call, true);
        } else {
            call.reject("Storage permission denied");
        }
    }

    @PluginMethod
    public void getSavedSongsFast(PluginCall call) {
        String alias = (android.os.Build.VERSION.SDK_INT >= 33) ? "storage_media" : "storage_legacy";
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias, call, "getSavedSongsFastCallback");
            return;
        }
        executeGetSavedSongs(call, false);
    }

    @PermissionCallback
    private void getSavedSongsFastCallback(PluginCall call) {
        String alias = (android.os.Build.VERSION.SDK_INT >= 33) ? "storage_media" : "storage_legacy";
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            executeGetSavedSongs(call, false);
        } else {
            call.reject("Storage permission denied");
        }
    }

    private void executeGetSavedSongs(PluginCall call, boolean includeArtwork) {
        getBridge().execute(() -> {
            try {
                java.io.File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                com.getcapacitor.JSArray results = new com.getcapacitor.JSArray();
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    Uri collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    String[] columns = {
                            MediaStore.Audio.Media._ID,
                            MediaStore.Audio.Media.DISPLAY_NAME,
                            MediaStore.Audio.Media.DATE_MODIFIED,
                            MediaStore.Audio.Media.RELATIVE_PATH
                    };
                    String downloadPrefix = Environment.DIRECTORY_DOWNLOADS + "/%";
                    try (Cursor cursor = getContext().getContentResolver().query(
                            collection, columns, MediaStore.Audio.Media.RELATIVE_PATH + " LIKE ?",
                            new String[]{downloadPrefix}, MediaStore.Audio.Media.DATE_MODIFIED + " DESC")) {
                        if (cursor != null) {
                            int idColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                            int nameColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
                            int modifiedColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED);
                            while (cursor.moveToNext()) {
                                long id = cursor.getLong(idColumn);
                                Uri itemUri = Uri.withAppendedPath(collection, String.valueOf(id));
                                addSavedSong(results, itemUri, cursor.getString(nameColumn), cursor.getLong(modifiedColumn) * 1000L, includeArtwork);
                            }
                        }
                    }
                } else if (dir != null && dir.exists() && dir.isDirectory()) {
                    java.io.File[] files = dir.listFiles((parent, name) -> {
                        String lower = name.toLowerCase(Locale.US);
                        return lower.endsWith(".mp3") || lower.endsWith(".m4a") || lower.endsWith(".aac")
                                || lower.endsWith(".webm") || lower.endsWith(".opus");
                    });
                    if (files != null) {
                        java.util.Arrays.sort(files, (first, second) -> Long.compare(second.lastModified(), first.lastModified()));
                        for (java.io.File file : files) addSavedSong(results, Uri.fromFile(file), file.getName(), file.lastModified(), includeArtwork);
                    }
                }

                JSObject ret = new JSObject();
                ret.put("songs", results);
                call.resolve(ret);
            } catch (Exception e) {
                Log.e(TAG, "getSavedSongs failed", e);
                call.reject("Failed to read downloads: " + e.getMessage());
            }
        });
    }

    private void addSavedSong(com.getcapacitor.JSArray results, Uri uri, String title, long lastModified, boolean includeArtwork) {
        com.getcapacitor.JSObject song = new com.getcapacitor.JSObject();
        song.put("title", title == null ? "Audio" : title);
        song.put("path", uri.toString());
        song.put("lastModified", lastModified);
        if (includeArtwork) {
            android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
            try {
                retriever.setDataSource(getContext(), uri);
                byte[] art = retriever.getEmbeddedPicture();
                if (art != null) song.put("thumbnail", "data:image/jpeg;base64," + android.util.Base64.encodeToString(art, android.util.Base64.NO_WRAP));
            } catch (Exception ex) {
                Log.w(TAG, "Failed to extract thumbnail for " + title, ex);
            } finally {
                try { retriever.release(); } catch (Exception ignored) {}
            }
        }
        results.put(song);
    }

    private AudioSelection resolvePreferredAudioStream(String videoUrl) throws Exception {
        synchronized (streamCache) {
            CachedStream cached = streamCache.get(videoUrl);
            if (cached != null) {
                if (System.currentTimeMillis() - cached.cachedAtMs < STREAM_CACHE_TTL_MS) {
                    Log.i(TAG, "Stream URL reused from native cache");
                    return cached.selection;
                }
                streamCache.remove(videoUrl);
            }
        }
        Future<AudioSelection> job;
        synchronized (streamResolutionJobs) {
            job = streamResolutionJobs.get(videoUrl);
            if (job == null) {
                job = streamResolver.submit(() -> resolvePreferredAudioStreamInternal(videoUrl));
                streamResolutionJobs.put(videoUrl, job);
            } else {
                Log.i(TAG, "Stream URL reused shared native extraction");
            }
        }
        try {
            AudioSelection selection = job.get(30, TimeUnit.SECONDS);
            synchronized (streamResolutionJobs) { streamResolutionJobs.remove(videoUrl); }
            return selection;
        } catch (TimeoutException timeout) {
            job.cancel(true);
            synchronized (streamResolutionJobs) { streamResolutionJobs.remove(videoUrl); }
            throw new IOException("Stream extraction timed out after 30 seconds", timeout);
        } catch (ExecutionException failure) {
            synchronized (streamResolutionJobs) { streamResolutionJobs.remove(videoUrl); }
            Throwable cause = failure.getCause();
            if (cause instanceof Exception) throw (Exception) cause;
            throw new IOException("Stream extraction failed", cause);
        }
    }

    private AudioSelection resolvePreferredAudioStreamInternal(String videoUrl) throws Exception {
        final int maxAttempts = 2;
        Exception lastException = null;

        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                AudioSelection selection = resolvePreferredAudioStreamOnce(videoUrl);
                synchronized (streamCache) {
                    streamCache.put(videoUrl, new CachedStream(selection, System.currentTimeMillis()));
                }
                return selection;
            } catch (IllegalStateException e) {
                lastException = e;
                String msg = e.getMessage();
                if (attempt < maxAttempts && msg != null && msg.contains("No audio streams found")) {
                    Log.w(TAG, "Attempt " + attempt + " failed (transient), retrying in 500ms...", e);
                    Thread.sleep(500);
                } else {
                    throw e;
                }
            }
        }
        throw lastException;
    }

    private AudioSelection resolvePreferredAudioStreamOnce(String videoUrl) throws Exception {
        long started = System.currentTimeMillis();
        Log.i(TAG, "Stream extraction started; url=" + videoUrl);
        StreamInfo info = StreamInfo.getInfo(ServiceList.YouTube, videoUrl);
        Log.i(TAG, "StreamInfo loaded in " + (System.currentTimeMillis() - started) + " ms");
        List<AudioStream> audioStreams = info.getAudioStreams();

        if (audioStreams == null || audioStreams.isEmpty()) {
            throw new IllegalStateException("No audio streams found for: " + videoUrl);
        }

        AudioStream selectedStream = null;

        for (AudioStream stream : audioStreams) {
            if (stream.isUrl() && stream.getContent() != null
                    && stream.getFormat() == MediaFormat.M4A) {
                selectedStream = stream;
                break;
            }
        }

        if (selectedStream == null) {
            for (AudioStream stream : audioStreams) {
                if (stream.isUrl() && stream.getContent() != null
                        && !stream.getContent().isEmpty()) {
                    selectedStream = stream;
                    break;
                }
            }
        }

        if (selectedStream == null) {
            throw new IllegalStateException("No direct stream URL found (all streams are manifests)");
        }

        String streamUrl = selectedStream.getContent();
        String extension = inferExtension(selectedStream.getFormat());
        String mimeType = inferMimeType(extension);
        List<String> fallbackUrls = new ArrayList<>();
        for (AudioStream stream : audioStreams) {
            if (stream == selectedStream || !stream.isUrl() || stream.getContent() == null) continue;
            String candidate = stream.getContent();
            if (!candidate.isEmpty() && fallbackUrls.size() < 3) fallbackUrls.add(candidate);
        }

        Log.d(TAG, "Resolved audio stream format=" + extension + " url="
                + streamUrl.substring(0, Math.min(100, streamUrl.length())));

        return new AudioSelection(streamUrl, extension, mimeType, fallbackUrls);
    }

    private static String sanitizeFileName(String rawValue) {
        String normalized = String.valueOf(rawValue == null ? "song" : rawValue)
                .replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", " ")
                .replaceAll("\\s+", " ")
                .trim();

        if (normalized.isEmpty()) {
            return "song";
        }

        return normalized.length() > 120 ? normalized.substring(0, 120).trim() : normalized;
    }

    private static String inferExtension(MediaFormat format) {
        String normalized = String.valueOf(format).toLowerCase(Locale.US);
        if (normalized.contains("m4a")) {
            return "m4a";
        }
        if (normalized.contains("webm") || normalized.contains("weba")) {
            return "webm";
        }
        if (normalized.contains("opus")) {
            return "opus";
        }
        if (normalized.contains("mp3")) {
            return "mp3";
        }
        return "m4a";
    }

    private static String inferMimeType(String extension) {
        switch (extension) {
            case "webm":
                return "audio/webm";
            case "opus":
                return "audio/ogg";
            case "mp3":
                return "audio/mpeg";
            case "m4a":
            default:
                return "audio/mp4";
        }
    }

    private static final class AudioSelection {
        final String url;
        final String extension;
        final String mimeType;
        final List<String> fallbackUrls;

        AudioSelection(String url, String extension, String mimeType) {
            this(url, extension, mimeType, new ArrayList<String>());
        }

        AudioSelection(String url, String extension, String mimeType, List<String> fallbackUrls) {
            this.url = url;
            this.extension = extension;
            this.mimeType = mimeType;
            this.fallbackUrls = fallbackUrls;
        }
    }

    private static final class CachedStream {
        final AudioSelection selection;
        final long cachedAtMs;

        CachedStream(AudioSelection selection, long cachedAtMs) {
            this.selection = selection;
            this.cachedAtMs = cachedAtMs;
        }
    }

    private static class SimpleDownloader extends Downloader {
        private static final int TIMEOUT_MS = 10_000;

        @Override
        public Response execute(Request request) throws IOException {
            HttpURLConnection conn =
                    (HttpURLConnection) new URL(request.url()).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);

            String method = request.httpMethod();
            conn.setRequestMethod(method != null ? method : "GET");
            conn.setRequestProperty("User-Agent", USER_AGENT);

            for (Map.Entry<String, List<String>> h : request.headers().entrySet()) {
                if (h.getKey() == null) continue;
                for (String v : h.getValue()) {
                    conn.setRequestProperty(h.getKey(), v);
                }
            }

            byte[] body = request.dataToSend();
            if (body != null && body.length > 0) {
                conn.setDoOutput(true);
                conn.getOutputStream().write(body);
            }

            conn.connect();
            int code = conn.getResponseCode();

            InputStream is = code < 400 ? conn.getInputStream() : conn.getErrorStream();
            String responseBody = "";
            if (is != null) {
                try {
                    ByteArrayOutputStream response = new ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    int count;
                    while ((count = is.read(chunk)) != -1) {
                        response.write(chunk, 0, count);
                    }
                    byte[] bytes = response.toByteArray();
                    responseBody = new String(bytes, StandardCharsets.UTF_8);
                } catch (Exception ignored) {
                } finally {
                    is.close();
                }
            }

            Map<String, List<String>> filteredHeaders = new HashMap<>();
            for (Map.Entry<String, List<String>> e : conn.getHeaderFields().entrySet()) {
                if (e.getKey() != null) {
                    filteredHeaders.put(e.getKey(), new ArrayList<>(e.getValue()));
                }
            }

            return new Response(
                    code,
                    conn.getResponseMessage(),
                    filteredHeaders,
                    responseBody,
                    conn.getURL().toString()
            );
        }
    }
}
