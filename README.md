# MusicJP

MusicJP is a Capacitor 8 Android music player with a vanilla JavaScript interface and an Express backend. It supports online YouTube search and playback, local downloaded audio, voice commands, and lyrics with synchronized line tracking when timestamped lyrics are available.

## Architecture

- `client/` contains the player UI, search and queue behavior, local downloads interface, voice command handling, and lyrics display.
- `server/` contains Express search, stream, resolve, download, and lyrics routes/services. Keep `YOUTUBE_DATA_API_KEY` and the optional `MUSIXMATCH_API_KEY` in the server's local `.env`; never put provider secrets in client code or Android assets.
- `android/` contains the Capacitor app and Java plugins for native media, downloads, playback/session integration, and voice control.
- `docs/musicjp-wake-word.md` describes the current offline wake-word and speech-recognition implementation.

## Lyrics

LRCLIB is the primary lyrics source. Musixmatch is an optional secondary provider when `MUSIXMATCH_API_KEY` is configured on the server and the API plan permits access.

- Timestamped LRC results synchronize to audio playback and seek position.
- Plain-text results display without synchronized highlighting.
- Matching uses title, artist, and duration signals to reduce incorrect-version matches.
- Catalogue misses are distinguished from provider/network failures.
- Automatic audio transcription is not enabled by default.

Lyrics availability and synchronized timing depend on provider catalogue coverage and the particular recording.

## Hands-free wake word

Android uses Sherpa-ONNX keyword spotting for local “MUSIC JP” wake-word detection and Vosk for the follow-up command. The model archives are downloaded on first activation and stored in app-private storage. No Picovoice AccessKey or .ppn file is required by this implementation.

Hands-free mode is controlled by the settings toggle and requires microphone permission. Android shows a persistent foreground-service notification while it is active. Background behavior remains subject to Android and device-vendor restrictions.

See [docs/musicjp-wake-word.md](docs/musicjp-wake-word.md) for model setup, lifecycle, and limitations.

## Setup

Install Node.js 22 and JDK 21 for the Capacitor 8 Android toolchain.

For backend search, create `server/.env`:

```env
YOUTUBE_DATA_API_KEY=your_key
# Optional; availability depends on your Musixmatch API plan.
MUSIXMATCH_API_KEY=
```

Install dependencies and start the backend/web app from the repository root:

```sh
npm ci
npm run dev
```

Build Android:

```sh
npx cap sync android
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
```

On Windows, use `gradlew.bat` instead of `./gradlew`.

The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. Install it on a USB-debugging-enabled device with:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Do not commit API keys, signing secrets, or machine-specific Android SDK paths.

## Checks

Run the JavaScript test suite with `npm test`. The Android CI workflow also runs Gradle unit tests, lint, and a debug APK build. Hardware testing is required for device-specific playback, downloads, microphone permissions, wake-word detection, speech recognition, and lock-screen/media-session behavior.

See [ANDROID_LOCAL_BUILD_SETUP.md](ANDROID_LOCAL_BUILD_SETUP.md) for detailed build and installation instructions.
