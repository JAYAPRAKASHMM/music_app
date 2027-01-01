# Project Memory

## Current implementation (2027-01-01)

This section reflects the repository after the MusicJP wake-word feature was merged. For component boundaries and detailed flows, see [ARCHITECTURE_HOTPATH.md](../ARCHITECTURE_HOTPATH.md).

- Product: MusicJP, a hybrid Capacitor 8 Android music player with a vanilla JavaScript client and Express backend.
- Web search and playback: Express routes call YouTube Data API and stream through yt-dlp/FFmpeg.
- Android search: client calls YouTube Data API directly.
- Android playback: NewPipeExtractor resolves a direct audio URL; the WebView audio element plays it.
- Downloads: Android DownloadManager on Android; backend attachment stream on web.
- Lyrics: LRCLIB primary; optional Musixmatch fallback on the web backend. Android queries LRCLIB directly from the WebView.
- Hands-free voice: Sherpa-ONNX local keyword spotting followed by Vosk command recognition. Models download on first activation to app-private storage.
- Backend structure: routes -> services -> utilities/configuration. Avoid extra abstraction layers without a concrete need.
- Root `.env` is loaded by `server/src/config/load-env.js`; it is not `server/.env`.

## Development constraints

- Preserve the HTML audio playback path and existing Android NewPipeExtractor/DownloadManager boundaries.
- Preserve public API paths, Capacitor plugin method/event names, localStorage keys, and response shapes during cleanup.
- Keep stream process cleanup idempotent and release concurrency slots exactly once.
- Treat the client YouTube API key as public because it is shipped to the WebView; restrict it in Google Cloud. Keep private credentials server-side.
- CI builds cannot validate real microphone, audio, or device-vendor background behavior; test those on physical Android devices.

## Historical notes

The 2026-03-13 notes below are retained as history, not current setup guidance. They described an earlier version with only health/stream endpoints and a smaller feature set. Do not use them to infer the current repository layout or runtime paths.

### 2026-03-13

- The backend was first split into config, routes, services, and utilities.
- Initial work added YouTube URL/bitrate validation, TTL caching, in-flight search deduplication, stream concurrency limits, and stream lifecycle logs.
- The original product direction favored a small static frontend and one Node server serving the UI and API.
