# MusicJP Voice and Assistant Implementation Report

## Architecture

MusicJP uses Capacitor 8, a vanilla JavaScript client, an Express backend, and Android Java plugins. Local downloads use MediaStore through `LocalBackendPlugin`. `MusicPlaybackService` owns playback, notifications, audio focus, and the Android `MediaSession`.

## Changes in this update

- On first launch, request microphone, music-library, and notification permissions, then start the user-visible microphone foreground service automatically when required permissions are granted. The ongoing notification and mic button both turn it off. The service keeps listening after Activity pause and screen lock, prefers on-device recognition, and retries recognition failures with backoff.
- Added Google Assistant media integration through an exported `MediaBrowserService`, restricted to the verified Google Assistant package signature. The session advertises play/prepare-from-search and transport controls.
- Assistant search preparation warms MusicJP's existing search cache. Assistant play-from-search is forwarded to the current online search and playback flow. Pause, resume, stop, next, and previous use the media session callbacks.
- The in-app session accepts the wake phrase and command together, or a wake phrase followed by one command within eight seconds. It continues after commands. `pass` and `boss` remain pause fallbacks only after activation.
- The command dialog and local activity entries show what Android recognized. Local activity expires after 72 hours.
- Search errors identify a missing API key, exhausted quota, or API rejection.
- Bound voice online searches to five YouTube results and at most two sequential stream-extraction candidates. Added 12-second API request timeouts and a 45-second overall NewPipe extraction deadline; reduced extractor connect/read timeouts from 15 to 10 seconds and stopped swallowing extractor response-read failures. This addresses the inspected code path that could serially attempt up to 20 stream resolutions, each with multiple long network waits.
- Kept the command progress dialog in the page and made completed states remain visible longer. It shows the recognized transcript and updates while searching and trying stream candidates.

## Crash and device evidence

For the reported slow start after tapping Play, the code path is now identified: the YouTube search completes first, then `startPlayback()` waits on native NewPipe `StreamInfo` extraction before starting `MediaPlayer`. The extractor had 15-second per-request timeouts, a native retry, and a second JavaScript retry, with no end-to-end deadline; `MediaPlayer.prepareAsync()` also had no timeout. This can leave the loading state open through several serialized network waits. Extraction now has a 45-second total deadline, the duplicate no-stream retry is removed, network waits are shorter, and native player preparation fails visibly after 30 seconds. This is a code-level root cause analysis; exact timing and whether network/source behavior adds more delay still need a device run.

The earlier mic crash was confirmed in OnePlus 10R logcat: `SpeechRecognizer.createSpeechRecognizer()` was called on Capacitor's `CapacitorPlugins` HandlerThread and Android threw `SpeechRecognizer should be used only from the application's main thread`. Android then force-finished `MainActivity`. Recognition lifecycle calls now stay on the service main thread and are guarded.

The previous Android logs showed repeated `ERROR_NO_MATCH` for ambient speech and transient audio-focus requests from Google Text-to-Speech. The user reports a recognition error at 10:47 in the new APK. Source inspection confirms Recent Activity used a hard-coded generic error string and discarded the recognizer message. The current update records the service message and Android error code in the UI, activity history, and Android log. The precise 10:47 Android recognition cause is not recoverable from the generic UI row; a new reproduction with this diagnostic build is needed to identify its error code.

The GitHub Actions build for commit `209b0b7` exposed a compile error: `Locale` was referenced after its import was removed. The import was restored in commit `3da8879`; the following full Android CI run passed.

## YouTube API key status

The current `client/assets/config.js` key is empty, and the ignored local `api.apikey` file is absent. A previous Git commit (`9c92bec`) included a key, so it remains in repository history. It is not printed or restored here. Treat it as exposed and revoke or rotate it in Google Cloud Console. Android online search currently needs a new restricted key entered in MusicJP Config. A secure default requires an available backend URL with the key configured server-side; this repository has no deployed backend URL configured for the APK.

## Validation status

- `npm test`: passed all six parser/queue/activity tests. `node --check` passed for the app, parser, and activity module. AndroidManifest.xml parses as valid XML and `git diff --check` passed.
- GitHub Actions run `52340037229` for commit `3da8879` passed Android unit tests, lint, APK assembly, signature/package verification, and artifact upload. It produced the `musicjp-debug-apk` artifact (6.8 MB, 30-day retention).
- The current source update passes seven Node tests, JavaScript syntax validation, and `git diff --check`. Local Android Gradle validation could not start because this workspace has no Android SDK configured (`SDK location not found`). GitHub Actions must verify Android compile/lint/test/APK for these changes.
- Google Assistant media integration is implemented and builds, but has not been verified on the OnePlus 10R. Google phrase matching and lock-screen Assistant availability depend on the Google app and device settings.
- Android package remains `com.monify.player`, version `1.0` (version code `1`).

## Platform constraints

MusicJP does not implement its own background wake-word listener. “Hey Google, open MusicJP” launches the app but does not start MusicJP microphone recognition. Google Assistant can route media search and controls through the media service/session when it recognizes MusicJP as the target. A third-party app cannot register “Hey MusicJP” as a system wake word. Google App Actions registration is a separate release path and is not claimed as complete.
