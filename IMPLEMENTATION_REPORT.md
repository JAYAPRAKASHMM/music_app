# MusicJP Voice Control Implementation Report

## Architecture review

MusicJP is a Capacitor 8 Android app with a vanilla JavaScript client and an Express backend. The existing client handled search, local song lists, playback, and recent-song navigation in a WebView. Android already supplied local file listing and NewPipe-based YouTube audio URL extraction through `LocalBackendPlugin`.

## Changes

- Added a tap-to-listen voice button using Android `SpeechRecognizer` and an in-browser speech API fallback. The app parses local random play, online search, stop, pause, resume, next, and previous commands.
- Reused the existing search and stream URL resolution code. Online voice search tries results in order and starts the first result for which stream extraction succeeds.
- Added queue navigation and random local selection. Android local audio discovery now uses MediaStore on Android 10 and newer, with the existing file scan retained for older Android versions.
- Added an Android foreground media playback service with platform MediaSession, audio focus, progress/seek events, a playback notification, and lock-screen controls. Android playback is native so it can continue while the WebView is backgrounded.
- Renamed the launcher label to MusicJP and removed the committed YouTube API key from client config.
- Added GitHub Actions tasks for JS tests, Android unit tests, Android lint, debug APK creation, signature/package verification, and a 30-day downloadable APK artifact.

## Assistant and wake word

The installed app label is MusicJP, which supports the standard Assistant “open app by name” flow. Google has deprecated App Actions for new integrations. A third-party app cannot register “Hey MusicJP” as a device wake word. MusicJP therefore listens only after a user taps its microphone button; Android may use its configured speech recognition provider for that single recognition session.

## Validation

- `npm test`: passed, 4 tests covering command parsing, random choice, queue wraparound, and first playable result selection.
- `node --check client/assets/app.js` and `node --check client/assets/voice-commands.js`: passed.
- `git diff --check`: passed.
- GitHub Actions run [52313372762](https://github.com/JAYAPRAKASHMM/music_app/actions/runs/52313372762): passed `testDebugUnitTest`, `lintDebug`, `assembleDebug`, APK signature verification, and artifact upload. Lint reported no new issues; six findings from the Capacitor dependency's own lint baseline were filtered.
- APK metadata verified by `aapt`: package `com.monify.player`, version `1.0` (version code `1`). `apksigner` verified the debug APK with APK Signature Scheme v2. The uploaded artifact is `musicjp-debug-apk` (about 6.8 MB).
- Gradle was not run locally. Java 21 was installed, but the Gradle distribution download timed out in this environment; the successful GitHub runner performed the Android checks and APK build.
- No OnePlus 10R was connected, so microphone, MediaStore, screen-lock playback, notification controls, and Assistant launch still need device verification.
- No OnePlus 10R was connected, so microphone, MediaStore, screen-lock playback, notification controls, and Assistant launch need device verification.

## APK and installation

The current workflow artifact is named `musicjp-debug-apk` and contains `app-debug.apk`. Download it from the successful [Build Android APK run](https://github.com/JAYAPRAKASHMM/music_app/actions/runs/52313372762) under the **Artifacts** section. This is a debug-signed installable APK, not a release-signed APK. Enable installation from the browser/files app if Android asks, then install it on the OnePlus 10R. Allow microphone, audio, and notification permissions when prompted.

The APK contains no checked-in API key. Native Android search still uses the app's existing device-local YouTube API key setting; the server `.env` key is separate and stays on the server.
