# MusicJP Android Build and Installation

This guide describes a portable Android debug build for the current repository. It avoids machine-specific worktree paths and can be used on Windows, macOS, or Linux.

## Requirements

- Node.js 22 and npm
- JDK 21
- Android SDK with the platform/build-tools required by the Gradle project
- Android SDK Platform Tools (ADB) for USB installation

Android Studio is optional; a command-line Android SDK is sufficient.

## Configure the environment

Install repository dependencies from the project root:

```sh
npm ci
```

For backend search, create the project-root `.env` file:

```env
YOUTUBE_DATA_API_KEY=your_key
# Optional; availability depends on your Musixmatch API plan.
MUSIXMATCH_API_KEY=
```

Do not commit real API keys, signing credentials, or machine-specific SDK paths.

## Build the Android debug APK

After installing dependencies, sync Capacitor from the repository root:

```sh
npx cap sync android
```

Then build and run Android checks.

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

The installable debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. This is a development/debug artifact, not a Play Store release build.

## Install on an Android device

1. Enable Developer options and USB debugging.
2. Connect the phone by USB and accept its debugging authorization prompt.
3. Confirm ADB sees the device with `adb devices -l`. The state should be `device`, not `unauthorized` or `offline`.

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

Capture app logs with `adb logcat -c` and `adb logcat -v time`. Filter relevant tags where available:

```sh
adb logcat -v time MusicJPVoice:* MusicJPVoiceService:* LocalBackendPlugin:* MusicPlaybackService:* *:S
```

## Voice model behavior

The hands-free implementation uses Sherpa-ONNX keyword spotting and Vosk command recognition. Both model archives are downloaded on first activation and stored in app-private storage. The Vosk archive is SHA-256 verified by the service before extraction. No Picovoice AccessKey or keyword model is used by this branch.

First activation therefore requires network access and enough free app storage for the model files. A successful Android build alone does not validate model download, microphone permission, wake detection, command recognition, or screen-off behavior. Test those functions on the target device.

## GitHub Actions

The workflow is `.github/workflows/android.yml`. It runs for pushes to the configured branches, pull requests targeting `main`, and manual dispatch. It installs locked npm dependencies, checks JavaScript syntax, runs `npm test`, synchronizes Capacitor, runs Gradle unit tests and lint, builds the debug APK, verifies its signature, and uploads the APK artifact.

## Device validation

Verify microphone permission, hands-free enable/disable, first-run model downloads, wake detection, command recognition, screen-off behavior, notification controls, and battery restrictions on the target Android device.
