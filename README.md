# MusicJP

MusicJP is a Capacitor 8 Android music player with a vanilla JavaScript interface and an Express backend. It supports downloaded audio, online search and native Android playback.

## Architecture

- `client/` contains the player, online search UI, downloads screen, queue behavior, and voice command parser.
- `server/` contains Express search, stream, resolve, and download routes. Keep `YOUTUBE_DATA_API_KEY` in the server's local `.env` file.
- `android/` contains the Capacitor app and Java plugins. `LocalBackendPlugin` discovers audio through MediaStore and extracts YouTube audio URLs. `VoiceControlPlugin` manages Android speech recognition while the app is foregrounded. `MusicPlaybackService` provides media playback, MediaSession, audio focus, notifications, and lock-screen controls.

## Voice control

On first launch, MusicJP requests microphone, music-library, and notification permissions. While voice control is enabled, its microphone foreground service keeps listening after the screen locks and shows an ongoing notification with a stop action. Say “MusicJP” and then one command within eight seconds, or say both together. Commands are “play a song” (random downloaded audio), “play from online [song name]”, “stop”, “pause”, “resume”, “next”, and “previous”. Ambient speech and noise without activation are ignored. The activation phrase does not identify the speaker.

The voice service runs only while the user-enabled voice session is active; turn it off with the mic button or the ongoing notification action. Music playback can continue through the existing Android media service. The Android launcher label is MusicJP, so Assistant may launch it with “Hey Google, open MusicJP”; the app requests permissions and starts voice control after launch. A third-party app cannot register “Hey MusicJP” as a system wake word. Recent activity is stored locally and pruned after three days.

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

To build Android, install a compatible JDK and Android SDK, then run:

```sh
cd android
gradlew.bat assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. For USB testing, enable Developer options and USB debugging, unlock the phone, accept its debugging authorization prompt, and confirm `adb devices` shows `device` rather than `unauthorized`.

The checked-in client config contains no API key. Native Android search accepts a key entered in MusicJP settings and stores it in app-local storage; do not commit a real key. The backend `.env` key remains server-side.

## Checks

Run parser and queue tests with `npm test`. The Android project also exposes Gradle unit test and lint tasks. Verify voice recognition, permission handling, Assistant launch, lock-screen controls, and background playback on Android hardware. Recognition behavior depends on the installed Android speech provider and may require network access.
