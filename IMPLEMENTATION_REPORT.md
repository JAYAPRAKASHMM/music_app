# MusicJP Voice Control Implementation Report

## Architecture

MusicJP uses Capacitor 8, a vanilla JavaScript client, an Express backend, and Android Java plugins. Local downloads use the existing MediaStore-backed `LocalBackendPlugin`. Online search uses the existing YouTube search and stream extraction path. `MusicPlaybackService` owns background playback, media controls, notifications, and audio focus.

## Changes in this update

- Reworked voice recognition into a user-enabled Android microphone foreground service. `SpeechRecognizer` creation, callbacks, retry, cancellation, and cleanup run on the service main thread with exception handling and diagnostic logs.
- Requests microphone, audio-library, and Android 13+ notification permissions together on first launch. A notification offers a way to turn voice control off.
- Supports wake phrase plus command in one utterance, or a separate `MusicJP` wake phrase followed by one command within eight seconds. Unprefixed speech is ignored outside that short window.
- Added `pass` and `boss` as pause fallbacks, only after activation. The foreground parser and locked-screen command handler use the same fallback. Locked-screen pause, resume, stop, next, and previous are dispatched to the existing playback service.
- Avoids forwarding locked-screen results into the WebView, preventing duplicate execution when the service handles the command.
- While voice control holds transient audio focus for recognition, playback ducks instead of pausing. Other focus losses retain the existing pause behavior. Focus transitions are logged for device diagnosis.
- Added a compact voice status pill, a lightweight state dialog, a command guide, and a local activity view pruned to the last 72 hours.
- Search failures now show an actionable YouTube key, quota, or permission message instead of only a generic load error.
- Voice dialogs and local activity entries include the recognized transcript, so an unrecognized phrase shows what Android heard.

## RCA and phone log evidence

The earlier microphone crash was confirmed in OnePlus 10R logcat: `SpeechRecognizer.createSpeechRecognizer()` was called on Capacitor's `CapacitorPlugins` HandlerThread and Android threw `SpeechRecognizer should be used only from the application's main thread`. Android then force-finished `MainActivity`. This implementation moves recognizer lifecycle work to the service main thread and catches runtime failures.

In the latest captured reproduction from the previously installed APK, Android speech recognition repeatedly reported `ERROR_NO_MATCH` for ambient speech. Logcat also showed Google Text-to-Speech transient audio-focus requests while MusicJP repeatedly requested focus. This is consistent with the reported unexpected pause and motivated transient-focus ducking. That capture did not include a recognized command transcript or a focus callback from this revised implementation, so the fix needs another physical-device run.

The reported “Unable to load songs” path is the initial trending search when the Search view opens. On Android, native YouTube search requires a configured YouTube Data API key. The revised UI now surfaces the actual missing-key, quota, or API rejection reason; a valid key and quota are still required for online search.

## YouTube API key status

The current `client/assets/config.js` has an empty key, and the ignored local `api.apikey` file is absent. A previous Git commit (`9c92bec`) did contain a key in the old config, so removing it from current source did not erase it from Git history. The key is not printed or restored here. Treat it as exposed: revoke or rotate it in Google Cloud Console, then enter a new restricted key in MusicJP Config for Android search. Do not reuse the historical key.

## Validation status

- `npm test`: passed, 6 tests, including activation-required `pass`/`boss` pause fallbacks, one-command session expiry, random local selection, queue wraparound, first playable online result, and three-day activity pruning.
- `node --check` passed for `client/assets/app.js`, `client/assets/voice-commands.js`, and `client/assets/voice-activity.js`.
- `git diff --check`: passed.
- Android Gradle build, lint, device tests, APK package verification, and artifact upload have not run for this update. Android SDK is not installed in this workspace. The existing GitHub Actions workflow runs those checks and uploads `musicjp-debug-apk` for pushes to this branch.
- Previous CI success (commit `998a9149c47d15f651b93c39a85e1ef5cbc811cb`) covers an earlier implementation only; it does not validate this update.
- Physical-device verification remains needed for initial permissions, both pause fallback phrases, ambient-speech rejection, lock-screen commands, focus ducking, Assistant launch, and playback continuity.

## Platform constraints and remaining verification

Google Assistant can launch the app by its MusicJP launcher name when Assistant recognizes it. Android does not allow an ordinary third-party app to register “Hey MusicJP” as a system wake phrase. The microphone foreground service runs only during the explicit voice session, presents an ongoing notification, and may still be restricted by Android/OxygenOS battery policy. “MusicJP” is an activation phrase, not speaker identification.

The configured Android package is `com.monify.player`, version `1.0` (version code `1`). The replacement APK and its installable GitHub Actions artifact are pending the next successful branch workflow.
