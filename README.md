# MusicJP

MusicJP is a Capacitor 8 Android music player with a vanilla JavaScript interface and an Express backend. It supports downloaded audio, online search and native Android playback.

## Architecture

- `client/` contains the player, online search UI, downloads screen, queue behavior, and voice command parser.
- `server/` contains Express search, stream, resolve, and download routes. Keep `YOUTUBE_DATA_API_KEY` in the server's local `.env` file.
- `android/` contains the Capacitor app and Java plugins. `LocalBackendPlugin` discovers audio through MediaStore and extracts YouTube audio URLs. `VoiceControlPlugin` manages Android speech recognition while the app is foregrounded. `MusicPlaybackService` provides media playback, MediaSession, audio focus, notifications, and lock-screen controls.

## Voice control and Google Assistant

MusicJP does not keep its microphone open in the background. Turn on the mic button to listen while the app is foregrounded; say “MusicJP” and a command, or say the wake phrase followed by one command within eight seconds. It keeps listening between commands and stops when you turn it off or MusicJP goes to the background or the screen locks. Microphone access is requested when you enable it. On-device recognition is used when Android provides it, with the installed Android recognizer as fallback.

For hands-free playback, MusicJP exposes an Android media browser service and media session to Google Assistant. Try “Hey Google, play [song] on MusicJP”; Assistant can route search playback into MusicJP and send pause, resume, stop, and skip controls to the active media session. “Hey Google, open MusicJP” launches the app but does not turn on MusicJP's microphone. Assistant phrase matching and lock-screen access depend on Google app and Android settings. Recent voice activity is stored on-device and pruned after three days.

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
