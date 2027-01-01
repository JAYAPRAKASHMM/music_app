# MusicJP Architecture and Runtime Flows

This document describes the implementation currently present in the repository. It is the source of truth for component ownership and runtime paths; older project notes should not override the code.

## 1. System boundaries

| Layer | Owns | Must not own |
|---|---|---|
| Browser client (`client/`) | UI, player state, search presentation, queue, local preferences, lyrics rendering, voice-command parsing | Native Android lifecycle or backend process management |
| Capacitor Android plugins | Android permissions, local media access, stream extraction, downloads, microphone service integration | UI rendering or business decisions that belong in the client |
| Express API (`server/src/routes/`) | HTTP input validation, status codes, response serialization | Provider-specific orchestration or process lifecycle |
| Backend services (`server/src/services/`) | YouTube/lyrics provider calls, stream pipeline creation, capacity control | DOM access or Android APIs |
| Shared utilities/config (`server/src/utils/`, `server/src/config/`) | Small reusable parsing, validation, cache, and configuration concerns | Cross-feature orchestration |

Dependency direction is intentionally simple: routes call services and utilities; services consume configuration and utilities; the client calls either the web API or the Android plugin boundary. Avoid adding generic repositories, factories, dependency-injection frameworks, or extra abstraction layers unless a concrete second implementation or test seam requires them.

## 2. Runtime architecture

### Web

- Express serves `client/` as static content and mounts the API routes.
- Search: `GET /api/search` validates the query, applies the music-oriented query suffix and duration threshold, then calls the YouTube Data API service for search and video details.
- Playback: `GET /api/stream` -> validated YouTube URL and quality -> stream-capacity slot -> yt-dlp stdout -> FFmpeg stdin -> MP3 response.
- Download: `GET /api/download` uses the same streaming pipeline and adds an attachment filename.
- Metadata: `GET /api/resolve` currently performs a small YouTube oEmbed lookup in the route; this is a deliberate lightweight exception to the route/service split until provider-specific orchestration or independent tests justify extraction.
- Lyrics: `GET /api/lyrics` -> LRCLIB first -> optional Musixmatch fallback. `GET /api/lyrics/providers` reports provider configuration.

### Android

- Search calls YouTube Data API v3 from the client.
- Playback calls `LocalBackendPlugin.getStreamUrl`; NewPipeExtractor selects a direct audio URL. The WebView audio element remains the playback engine.
- Download calls `LocalBackendPlugin.download`; Android DownloadManager owns the transfer.
- Local library calls `getSavedSongs` or `getSavedSongsFast` to scan Downloads. Artwork extraction is optional on the fast path.
- Voice control crosses the `VoiceControlPlugin` boundary. Sherpa-ONNX performs local “MUSIC JP” keyword spotting, then Vosk handles the command. Model files are downloaded on first use and kept in app-private storage.

### Lyrics platform split

The browser/web path calls the Express lyrics route. The Android WebView calls LRCLIB directly through `lyrics-provider.js`, because the Express API is not hosted at the WebView's local origin. Both paths return the normalized lyrics shape consumed by `lyrics.js`; provider matching implementations are separate today and must be regression-tested together if changed.

## 3. Important ownership and invariants

- `client/assets/app.js` owns selected-track, playback, queue, search, and UI state. Keep DOM operations out of backend services.
- `client/assets/lyrics.js` owns LRC parsing, active-line selection, scrolling, and panel state. The provider module only retrieves and scores catalogue results.
- `stream.routes.js` owns request validation and response lifecycle. `streaming.service.js` owns child-process construction and idempotent cleanup. `stream-capacity.service.js` owns concurrency slots.
- Every acquired stream slot must be released exactly once, including client disconnect and process failure paths.
- Native media access and microphone operation require Android permission checks. Do not move these responsibilities into JavaScript-only code.
- Wake-word detection and speech recognition are separate stages: Sherpa-ONNX detects the phrase; Vosk recognizes the command.
- The client YouTube key is delivered to a WebView and is therefore public. Restrict it in Google Cloud; never put private server credentials in client assets.

## 4. Backend design

The backend uses a small route -> service -> utility structure:

- Routes validate HTTP inputs and translate service outcomes into HTTP responses.
- Services contain provider orchestration and external process work.
- Utilities are limited to reusable low-level operations such as YouTube URL/quality validation, ISO duration parsing, and timed LRU caching.
- Configuration is loaded once through `config/env.js`; `config/youtube.js` reads the resolved process environment for its API key.

Keep provider-specific behavior in its service. Do not make route modules reach directly into provider APIs or child processes.

## 5. Failure and lifecycle handling

- A web stream is a pair of child processes connected by pipes. A response close, request abort, or process failure must converge on idempotent cleanup.
- Native stream resolution can fail independently of WebView playback; preserve the existing fallback/error boundary rather than silently changing the player engine.
- Lyrics misses are distinct from provider/network failures. Keep `LYRICS_NOT_FOUND` separate from temporary provider errors.
- Voice model download, microphone startup, and wake-word recognition can fail independently. Surface the failure and let the user disable hands-free mode.
- Background microphone behavior is Android-version and device-vendor dependent; CI cannot establish physical-device behavior.

## 6. Test strategy

- Run `npm test` for voice command, lyrics parsing/provider, and backend lyrics service tests.
- Run `node --check` for changed JavaScript modules.
- Run `cd android && ./gradlew testDebugUnitTest lintDebug assembleDebug` for Android checks.
- Validate playback, downloads, local media listing, microphone permission, wake-word detection, command recognition, and screen-off behavior on a physical device.

When refactoring a hot path, add or update a regression test before changing its behavior. A line-count reduction is not a quality improvement if it obscures lifecycle ownership or removes a guard.

## 7. Refactoring rules

1. Prefer deleting genuinely unused code over renaming or wrapping it.
2. Extract a helper only when it removes meaningful duplication and makes ownership clearer; do not create one-use abstractions just to reduce line count.
3. Keep public route paths, Capacitor plugin names/methods, event names, persisted localStorage keys, and response shapes stable unless a separately reviewed migration is included.
4. Avoid broad rewrites of the player or native voice service in cleanup-only changes.
5. Update this document and the README whenever a runtime boundary or setup requirement changes.
