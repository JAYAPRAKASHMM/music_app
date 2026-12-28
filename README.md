# MusicJP

MusicJP is a Capacitor Android music player with a vanilla JavaScript interface and an Express backend. It searches YouTube through the configured backend on web, streams audio through the server, and supports Android local downloads and native YouTube stream extraction.

## Architecture

- `client/` contains the player, online search UI, downloads screen, queue behavior, and voice command parser.
- `server/` contains the Express search, stream, resolve, and download routes. Keep `YOUTUBE_DATA_API_KEY` in the server's local `.env` file.
- `android/` contains the Capacitor Android app and Java plugins. `LocalBackendPlugin` discovers Downloads audio through Android MediaStore on Android 10+ and extracts YouTube audio URLs. `VoiceControlPlugin` requests a single Android speech recognition session after the user taps the microphone. `MusicPlaybackService` uses a foreground media playback service, platform MediaSession, audio focus, and a media notification.

Playback commands include “play a song” (random downloaded audio), “play from online [song name]”, “stop”, “pause”, “resume”, “next”, and “previous”. The player shows the recognized transcript and reports permission, recognition, search, and playback errors. The microphone is not monitored in the background.

## Google Assistant and wake word

The Android launcher label is MusicJP, so Assistant can launch the installed app by saying “Hey Google, open MusicJP” when Assistant is enabled and recognizes the app name. This is the standard app launch behavior; it does not require an Assistant integration. Google's App Actions are deprecated for new integrations. “Hey MusicJP” cannot be registered as a third-party Android wake word, so voice control starts from the in-app microphone button.

## Setup and run

Install Node.js 20 or later. For backend search, create `server/.env` with:

```env
YOUTUBE_DATA_API_KEY=your_key
```

Then run:

```sh
npm ci
npm run dev
```

To build Android, install a JDK compatible with the Android Gradle Plugin and Android SDK platform/build tools configured by the project, then run:

```sh
cd android
gradlew.bat assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. To install it on a OnePlus 10R, enable developer options and USB debugging, connect the phone, and install with `adb install -r app/build/outputs/apk/debug/app-debug.apk` from the `android` directory. Android asks for microphone, audio library, and notification permissions as those features are first used.

The checked-in client config contains no API key. Native Android's existing direct YouTube search accepts a key entered in MusicJP's settings and stores it in app-local storage; do not commit a real key. A backend `.env` key remains server-side.

## Checks

Run the dependency-free voice command and queue tests with:

```sh
npm test
```

The Android project also exposes Gradle unit test and lint tasks. Device lock-screen, notification, and Assistant launch behavior should be verified on Android hardware.
