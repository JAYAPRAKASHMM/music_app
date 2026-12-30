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
- Bound voice online searches to five YouTube results and at most two sequential stream-extraction candidates.
- Kept the command progress dialog in the page and made completed states remain visible longer. It shows the recognized transcript and updates while searching and trying stream candidates.
- Added a short wake beep at 30% ToneGenerator volume on Android's notification stream. It does not request audio focus, so it should not interrupt playback.
- Added `getSavedSongsFast` for voice selection. It returns only title, URI, and modified time; the normal Downloads listing retains artwork. A 30-second in-memory index cache is warmed after permissions/startup and invalidated after a download is queued or Downloads is reopened.
- Deferred trending search until the Search view opens. Local voice startup no longer competes with an unnecessary YouTube trending request.
- Added timing entries to Recent Activity for local index lookup, queue construction/random selection, and native player readiness. The UI now remains in Loading until Android reports actual playback instead of treating service startup as audio playback.

## Crash and device evidence

For the reported slow start after tapping Play, the YouTube search is fast; the delayed stage is after selection, while native NewPipe stream extraction and Android `MediaPlayer` prepare the audio URL. The exact “Online audio took too long to load” message came from a new 30-second watchdog added in commit `778b6cc`; it was a cutoff, not a fix for the delayed prepare. The watchdog was removed and the native stream resolver restored to its pre-`778b6cc` implementation. For local random playback, the previous voice path extracted embedded artwork serially for every MediaStore item before selecting one. The new metadata-only voice index removes that work and reuses the result for 30 seconds. Local stage durations are recorded in Recent Activity; a OnePlus run is still needed to compare actual timings.

The earlier mic crash was confirmed in OnePlus 10R logcat: `SpeechRecognizer.createSpeechRecognizer()` was called on Capacitor's `CapacitorPlugins` HandlerThread and Android threw `SpeechRecognizer should be used only from the application's main thread`. Android then force-finished `MainActivity`. Recognition lifecycle calls now stay on the service main thread and are guarded.

The previous Android logs showed repeated `ERROR_NO_MATCH` for ambient speech and transient audio-focus requests from Google Text-to-Speech. The user reports a recognition error at 10:47 in the new APK. Source inspection confirms Recent Activity used a hard-coded generic error string and discarded the recognizer message. The current update records the service message and Android error code in the UI, activity history, and Android log. The precise 10:47 Android recognition cause is not recoverable from the generic UI row; a new reproduction with this diagnostic build is needed to identify its error code.

The GitHub Actions build for commit `209b0b7` exposed a compile error: `Locale` was referenced after its import was removed. The import was restored in commit `3da8879`; the following full Android CI run passed.

## YouTube API key status

The current `client/assets/config.js` key is empty, and the ignored local `api.apikey` file is absent. A previous Git commit (`9c92bec`) included a key, so it remains in repository history. It is not printed or restored here. Treat it as exposed and revoke or rotate it in Google Cloud Console. Android online search currently needs a new restricted key entered in MusicJP Config. A secure default requires an available backend URL with the key configured server-side; this repository has no deployed backend URL configured for the APK.

## Validation status

- `npm test`: passed all six parser/queue/activity tests. `node --check` passed for the app, parser, and activity module. AndroidManifest.xml parses as valid XML and `git diff --check` passed.
- GitHub Actions run `52340037229` for commit `3da8879` passed Android unit tests, lint, APK assembly, signature/package verification, and artifact upload. It produced the `musicjp-debug-apk` artifact (6.8 MB, 30-day retention).
- The current source update adds local song index cache tests alongside voice tests. Run `npm test`, JavaScript syntax checks, and `git diff --check` locally; local Android Gradle validation is unavailable unless an Android SDK is configured. GitHub Actions must verify Android compile/lint/test/APK for these changes.
- Google Assistant media integration is implemented and builds, but has not been verified on the OnePlus 10R. Google phrase matching and lock-screen Assistant availability depend on the Google app and device settings.
- Android package remains `com.monify.player`, version `1.0` (version code `1`).

## Platform constraints

MusicJP does not implement its own background wake-word listener. “Hey Google, open MusicJP” launches the app but does not start MusicJP microphone recognition. Google Assistant can route media search and controls through the media service/session when it recognizes MusicJP as the target. A third-party app cannot register “Hey MusicJP” as a system wake word. Google App Actions registration is a separate release path and is not claimed as complete.
