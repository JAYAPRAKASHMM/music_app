# MusicJP Voice Control Implementation Report

## Technical summary

MusicJP uses Capacitor 8, a vanilla JavaScript client, an Express backend, and Android Java plugins. The existing `LocalBackendPlugin` discovers downloaded audio through MediaStore and extracts online audio streams. `MusicPlaybackService` provides background playback, media session integration, audio focus, and notification/lock-screen controls. Voice commands reuse the existing search, stream resolution, local-song and queue functions.

## Changes in this update

- Replaced the unsafe speech recognition bridge with main-thread `SpeechRecognizer` lifecycle management. Calls that can fail are guarded, failures are logged under `MusicJPVoice`, and errors are reported to the UI instead of escaping as uncaught runtime exceptions.
- Added a foreground voice session that starts when the app launches (including an Assistant app launch), requests microphone permission when needed, pauses on backgrounding, and resumes when the app returns. Recognition retries use backoff; recognition is not run by a background microphone service.
- Added a required “MusicJP” activation phrase. The activation phrase and command must be present in the same recognition result. A standalone phrase does not arm later speech. Commands without activation are ignored; the phrase does not identify the speaker.
- Recognition waits for JavaScript command handling to finish before starting another recognition request. The microphone button toggles the session. Existing playback and search paths are retained.
- Added a voice command guide beside the microphone button with example phrases and the same-utterance activation rule.
- Expanded parser and session tests for activation phrase variants, rejecting unprefixed “Stop” and “Next”, and requiring activation and command in the same utterance.

## Crash root cause and device evidence

The OnePlus 10R logcat confirmed the cause. The old APK called `SpeechRecognizer.createSpeechRecognizer()` from the `CapacitorPlugins` HandlerThread. Android threw `RuntimeException: SpeechRecognizer should be used only from the application's main thread`. It propagated through `VoiceControlPlugin.beginRecognition()` and `listen()`, then Capacitor's reflection invocation; Android force-finished `MainActivity`. There was no explicit activity finish/minimize call. The new implementation moves recognizer setup, start, cancel, and destroy onto the main looper and catches runtime failures. This addresses the observed crash path. The replacement APK still needs to be built and exercised on the phone.

## Assistant and wake phrase limitations

The launcher label is MusicJP, allowing Android Assistant to open the app by name when Assistant recognizes it. The app then starts its foreground recognition session, subject to the first-time microphone permission prompt. A third-party app cannot register a custom system wake word such as “Hey MusicJP”. Continuous recognition is limited to the foreground. Music playback can continue while locked via the existing media service; voice recognition pauses while the app is backgrounded/locked and resumes on return. An activation phrase is not speaker verification.

## Validation

- `npm test`: passed, 5 tests (activation/parser, one-command wake session, random selection, queue wraparound, first playable online result).
- `node --check client/assets/app.js`: passed.
- `node --check client/assets/voice-commands.js`: passed.
- `git diff --check`: passed.
- Android Gradle unit tests, lint, APK build, signature/package verification and artifact upload: passed in [GitHub Actions run 52320474677](https://github.com/JAYAPRAKASHMM/music_app/actions/runs/52320474677) for commit `998a9149c47d15f651b93c39a85e1ef5cbc811cb`. The verified app remains package `com.monify.player`, version `1.0` (version code `1`), as configured in Gradle.
- `npm test`: passed in GitHub Actions (5 tests).
- OnePlus 10R physical test: the old APK mic tap reproduced the crash and confirmed the main-thread exception above. The new APK has not yet been installed. Its microphone recognition, commands, Assistant launch, and background behavior remain pending device verification.

## Remaining checks and delivery

Download the `musicjp-debug-apk` artifact from [run 52320474677](https://github.com/JAYAPRAKASHMM/music_app/actions/runs/52320474677), install it, and verify permission denial, “MusicJP, play a song”, “MusicJP, stop”, “MusicJP, next”, rejection of unprefixed commands, speech-provider errors, Assistant launch, and background playback. The prior APK artifact describes an older implementation and should not be used to verify these changes.
