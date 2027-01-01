# MusicJP

MusicJP is a hybrid music player built with a Capacitor 8 Android app, a vanilla HTML/CSS/JavaScript client, and an Express backend.

## Features and runtime paths

- Search: Android queries YouTube Data API v3 from the client; web search uses the Express API.
- Android playback: NewPipeExtractor resolves a direct audio URL, then the WebView audio element plays it.
- Web playback: Express streams audio through yt-dlp and FFmpeg.
- Downloads: Android uses DownloadManager; web downloads use the backend streaming route.
- Local library: the Android plugin scans the public Downloads directory and returns supported audio files and optional embedded artwork.
- Lyrics: LRCLIB is primary. The web backend can use Musixmatch as an optional secondary provider. Android queries LRCLIB directly because the Capacitor WebView does not use the Express origin.
- Hands-free voice: Sherpa-ONNX performs local wake-word spotting; Vosk recognizes the follow-up command.

See [ARCHITECTURE_HOTPATH.md](ARCHITECTURE_HOTPATH.md) for the current component boundaries, request flows, and design constraints.

## Requirements

- Node.js 22 and npm for the root project and Capacitor 8 tooling.
- JDK 21 and Android SDK for Android builds.
- Android Studio is optional; command-line SDK tools and ADB are sufficient.

## Setup

Install root dependencies and the Express backend dependencies:

```sh
npm ci
npm run install:server
```

The backend loads the project-root `.env` file (not `server/.env`). Example:

```env
YOUTUBE_DATA_API_KEY=your_key
# Optional; access depends on the Musixmatch API plan.
MUSIXMATCH_API_KEY=
```

The Android client also needs a YouTube Data API key for its direct native search path. The client configuration is browser-readable; treat that key as public and restrict it by the APIs and usage limits supported by your Google Cloud project. Do not place private credentials in client assets.

Start the web app and backend:

```sh
npm run dev
```

## Android build and install

From the repository root:

```sh
npx cap sync android
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

On Windows, use `gradlew.bat` and the Windows path separator as appropriate. The debug APK is a development build, not a Play Store release.

For full device setup and troubleshooting, see [ANDROID_LOCAL_BUILD_SETUP.md](ANDROID_LOCAL_BUILD_SETUP.md).

## Tests

Run the repository test suite:

```sh
npm test
```

The GitHub Actions workflow additionally runs JavaScript syntax checks, Android unit tests, lint, and a debug APK build. A passing CI build does not replace physical-device checks for audio, downloads, microphone permission, wake-word detection, and background behavior.

## Configuration and safety

- Keep server-side keys in the project-root `.env` file; it is ignored by Git.
- Never commit signing credentials or private model files.
- The Android wake-word models are downloaded on first activation and stored in app-private storage. See [docs/musicjp-wake-word.md](docs/musicjp-wake-word.md).
- The backend accepts supported YouTube URLs for stream and download endpoints; do not expose an unrestricted media proxy.
