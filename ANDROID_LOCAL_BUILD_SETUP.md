# MusicJP Android Build and Installation

This guide describes a portable Android debug build for the current repository. It avoids machine-specific worktree paths and can be used on Windows, macOS, or Linux.

## Requirements

- Node.js 22 and npm
- JDK 21
- Android SDK with the platform/build-tools required by the Gradle project
- Android SDK Platform Tools (ADB) for USB installation

Android Studio is optional; a command-line Android SDK is sufficient.

## Configure the environment

Install the repository dependencies from the project root:

```sh
npm ci
```

For backend search, create `server/.env`:

```env
YOUTUBE_DATA_API_KEY=your_key
# Optional; availability depends on your Musixmatch API plan.
MUSIXMATCH_API_KEY=
```

Do not commit real API keys, signing credentials, private keyword models, or machine-specific SDK paths.

### Optional wake-word setup

The wake-word implementation requires a Picovoice Console Android keyword model for the exact phrase “MusicJP” and a Picovoice AccessKey.

- Place the generated model at `android/app/src/main/assets/musicjp_android.ppn`.
- Supply `PICOVOICE_ACCESS_KEY` as a Gradle property or environment variable.
- For GitHub Actions, add the access key as the repository secret `PICOVOICE_ACCESS_KEY`.

See [docs/musicjp-wake-word.md](docs/musicjp-wake-word.md) for the implementation boundary and limitations. Do not commit the private model or access key. Without both, the app can compile but wake-word detection cannot initialize.

## Build the Android debug APK

From the repository root:

```sh
npm ci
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

The installable debug APK is generated at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

This is a development/debug artifact, not a Play Store release build.

## Install on an Android device

1. Enable Developer options and USB debugging.
2. Connect the phone by USB and accept its debugging authorization prompt.
3. Confirm ADB sees the device:

```sh
adb devices -l
```

The state should be `device`, not `unauthorized` or `offline`.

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

Filter relevant tags where available:

```sh
adb logcat -v time MusicJPVoice:* MusicJPVoiceService:* LocalBackendPlugin:* MusicPlaybackService:* *:S
```

## GitHub Actions

The workflow is `.github/workflows/android.yml`. It runs for pushes to the configured development branches, pull requests targeting `main`, and manual dispatch. It installs locked npm dependencies, checks JavaScript syntax, runs `npm test`, synchronizes Capacitor, runs Gradle unit tests and lint, builds the debug APK, verifies its signature, and uploads the APK artifact.

If testing the actual Picovoice wake-word engine in CI is required, configure the `PICOVOICE_ACCESS_KEY` repository secret and provide the private keyword model through a secure build process. The repository should not contain the private access key or generated model.

## Device validation

A successful CI build does not prove microphone or wake-word behavior on a physical device. Verify microphone permission, hands-free enable/disable, wake detection, command recognition, screen-off behavior, notification controls, and battery restrictions on the target Android device.
