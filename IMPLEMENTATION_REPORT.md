# MusicJP Voice and Assistant Implementation Report

## Architecture

MusicJP uses Capacitor 8, a vanilla JavaScript client, an Express backend, and Android Java plugins. Local downloads use MediaStore through `LocalBackendPlugin`. `MusicPlaybackService` owns playback, notifications, audio focus, and the Android `MediaSession`.

## Changes in this update

- Removed automatic microphone startup. The optional microphone button starts one foreground recognition request; it ends after a result, a recognition error, or app backgrounding.
- Added Google Assistant media integration through an exported `MediaBrowserService`, restricted to the verified Google Assistant package signature. The session advertises play/prepare-from-search and transport controls.
- Assistant search preparation warms MusicJP's existing search cache. Assistant play-from-search is forwarded to the current online search and playback flow. Pause, resume, stop, next, and previous use the media session callbacks.
- Kept `MusicJP, pass` and `MusicJP, boss` as pause fallbacks for the optional mic button, with activation required.
- The command dialog and local activity entries show what Android recognized. Local activity expires after 72 hours.
- Search errors identify a missing API key, exhausted quota, or API rejection.

## Crash and device evidence

The earlier mic crash was confirmed in OnePlus 10R logcat: `SpeechRecognizer.createSpeechRecognizer()` was called on Capacitor's `CapacitorPlugins` HandlerThread and Android threw `SpeechRecognizer should be used only from the application's main thread`. Android then force-finished `MainActivity`. Recognition lifecycle calls now stay on the service main thread and are guarded.

The prior installed APK's logs showed repeated `ERROR_NO_MATCH` for ambient speech and transient audio-focus requests from Google Text-to-Speech. Those logs do not verify the current branch. The updated APK must be installed before validating one-shot mic behavior, Assistant handoff, and screen-off commands.

The GitHub Actions build for commit `209b0b7` exposed a compile error: `Locale` was referenced after its import was removed. The import was restored in commit `3da8879`; the following full Android CI run passed.

## YouTube API key status

The current `client/assets/config.js` key is empty, and the ignored local `api.apikey` file is absent. A previous Git commit (`9c92bec`) included a key, so it remains in repository history. It is not printed or restored here. Treat it as exposed and revoke or rotate it in Google Cloud Console. Android online search currently needs a new restricted key entered in MusicJP Config. A secure default requires an available backend URL with the key configured server-side; this repository has no deployed backend URL configured for the APK.

## Validation status

- `npm test`: passed all six parser/queue/activity tests. `node --check` passed for the app, parser, and activity module. AndroidManifest.xml parses as valid XML and `git diff --check` passed.
- GitHub Actions run `52340037229` for commit `3da8879` passed Android unit tests, lint, APK assembly, signature/package verification, and artifact upload. It produced the `musicjp-debug-apk` artifact (6.8 MB, 30-day retention).
- Physical-device checks remain pending. The Android SDK is not installed in this workspace.
- Google Assistant media integration is implemented and builds, but has not been verified on the OnePlus 10R. Google phrase matching and lock-screen Assistant availability depend on the Google app and device settings.
- Android package remains `com.monify.player`, version `1.0` (version code `1`).

## Platform constraints

MusicJP does not implement its own background wake-word listener. “Hey Google, open MusicJP” launches the app but does not start MusicJP microphone recognition. Google Assistant can route media search and controls through the media service/session when it recognizes MusicJP as the target. A third-party app cannot register “Hey MusicJP” as a system wake word. Google App Actions registration is a separate release path and is not claimed as complete.
