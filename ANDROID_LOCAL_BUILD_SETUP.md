# MusicJP Android Build and Installation

This guide describes the reproducible Android debug build for the current repository state. It avoids machine-specific worktree paths so it can be used on another Windows, macOS, or Linux development machine.

## Requirements

- Node.js 22 (Capacitor 8 toolchain)
- npm
- JDK 21
- Android SDK with the platform and build tools required by the Gradle project
- Android SDK Platform Tools (ADB) for USB installation

Android Studio is optional; the command-line SDK is sufficient.

## Configure the environment

Install the repository dependencies from the project root:

```sh
npm ci
```

For backend search, create `server/.env` and set the YouTube Data API key:

```env
YOUTUBE_DATA_API_KEY=your_key
```

Do not commit real API keys, local.properties, signing credentials, or generated build outputs. Native search can use the key configured in MusicJP settings; it is stored in app-local storage.

## Build the Android debug APK

From the repository root:

```sh
npm ci
npx cap sync android
```

Then build:

**Windows PowerShell**
```powershell
Set-Location android
.\gradlew.bat testDebugUnitTest lintDebug assembleDebug --stacktrace
```

**macOS / Linux**
```sh
cd android
chmod +x gradlew
./gradlew testDebugUnitTest lintDebug assembleDebug --stacktrace
```

The installable debug APK is generated at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is for development/testing and is not a Play Store release artifact.

## Install on an Android device

1. Enable Developer options and USB debugging on the device.
2. Connect it by USB and accept the device authorization prompt.
3. Confirm ADB sees the device:

```sh
adb devices -l
```

The device state must be `device`, not `unauthorized` or `offline`.

Install or update the app:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Launch MusicJP:

```sh
adb shell monkey -p com.monify.player -c android.intent.category.LAUNCHER 1
```

Do not disable Android package verification as a routine installation step. If installation is blocked, inspect the exact ADB/Play Protect message and use the device's supported install flow.

## Debugging

Capture app logs:

```sh
adb logcat -c
adb logcat -v time
```

Filter relevant MusicJP tags where available:

```sh
adb logcat -v time MusicJPVoice:* MusicJPVoiceService:* LocalBackendPlugin:* MusicPlaybackService:* *:S
```

## CI build

The GitHub Actions workflow is `.github/workflows/android.yml`. It installs the locked npm dependency tree, runs the JavaScript tests, synchronizes Capacitor, runs Android unit tests and lint, builds the debug APK, verifies the APK signature, and uploads the APK as the `musicjp-debug-apk` artifact.

To run it manually, use the workflow's `workflow_dispatch` action from the Actions tab. A successful workflow run is the source of truth for the generated CI artifact.

## Runtime notes

- Android playback, downloads, local media access, and voice control use the Capacitor/Java integration in `android/`.
- The web app uses the Express backend for search, streaming, downloads, and server-side lyrics lookup.
- Synced lyrics are parsed and highlighted against the active audio element's playback position. Plain lyrics are displayed without timestamp-following.
- Voice recognition behavior depends on the Android speech provider and OS background/battery restrictions. It is not equivalent to an unrestricted system-wide hotword service.
