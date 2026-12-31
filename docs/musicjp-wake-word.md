# MusicJP hands-free wake word

## Implementation

The Android wake-word detector uses Picovoice Porcupine 4.0.2. Wake-word detection runs locally in a microphone foreground service; Android SpeechRecognizer is started only after the wake phrase is detected and handles one command before stopping.

The microphone is opt-in and disabled by default. The foreground notification is persistent while hands-free mode is active. The wake service does not use SpeechRecognizer for continuous listening, avoiding repeated recognition-session start/stop feedback tones.

## Required private setup

1. Create a Picovoice Console account and generate an Android keyword model for the exact phrase `MusicJP`.
2. Add the generated `.ppn` file to `android/app/src/main/assets/musicjp_android.ppn`.
3. Supply the Picovoice AccessKey through the Gradle property `PICOVOICE_ACCESS_KEY` or environment variable `PICOVOICE_ACCESS_KEY`. Do not commit the key.
4. For GitHub Actions, add repository secret `PICOVOICE_ACCESS_KEY` and expose it to the Gradle build step as an environment variable.

The SDK and service compile without the key/model, but wake-word detection intentionally reports a setup error until both are supplied.

## Lifecycle and limitations

- User explicitly enables hands-free mode in Settings.
- Android starts a microphone foreground service while the app is visible and permission is granted.
- Porcupine detects `MusicJP` locally; after detection the wake service stops and one SpeechRecognizer session captures the command.
- Screen-off/background operation is subject to Android foreground-service and OEM battery restrictions. It must be verified on target devices; it is not promised by the current scaffold.
- The app does not automatically restart a failed speech-recognition session. The wake-word engine remains the only continuous listener.
