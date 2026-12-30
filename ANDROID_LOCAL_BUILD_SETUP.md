# MusicJP Android Local Build and Installation

## Purpose

This document describes how the local Windows build environment and Android APK installation are configured for MusicJP.

## Source and worktree

The primary voice and playback recovery work uses an isolated Git worktree:

- Repository: `C:\Users\jayap\OneDrive\Documents\github\music_app`
- Recovery worktree: `C:\Users\jayap\OneDrive\Documents\github\music_app_known_good`
- Branch: `feature/musicjp-known-good`
- Known-good playback base: commit `cd4b445`

The worktree is used to isolate experimental voice and playback changes from the main repository checkout.

## Required local tools

### Java

Temurin JDK 21 is installed at:

`C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot`

The project uses Gradle Java compatibility and JDK 21 successfully for local builds.

### Android SDK

The lightweight command-line SDK is installed at:

`C:\Android\Sdk`

Required packages:

- Android SDK Platform 36
- Android SDK Build Tools 36.0.0
- Android SDK Platform Tools 37.0.3

The worktree uses `android/local.properties`:

```properties
sdk.dir=C:\\Android\\Sdk
```

No Android Studio or Android emulator is required.

### Node and Capacitor

Node.js is installed with npm. The project dependencies are restored with:

```powershell
npm.cmd ci
```

Capacitor assets are synchronized with:

```powershell
node_modules\.bin\capacitor.cmd sync android
```

## Building the APK

Run from the recovery worktree:

```powershell
Set-Location C:\Users\jayap\OneDrive\Documents\github\music_app_known_good
npm.cmd ci
node_modules\.bin\capacitor.cmd sync android
Set-Location android
.\gradlew.bat assembleDebug
```

The debug APK is generated at:

`C:\Users\jayap\OneDrive\Documents\github\music_app_known_good\android\app\build\outputs\apk\debug\app-debug.apk`

Package details:

- Application ID: `com.monify.player`
- App label: `MusicJP`
- Build type: debug
- Android compile/target SDK: 36
- Minimum SDK: 24

## Phone connection

The OnePlus is connected through USB with Android USB debugging enabled.

ADB is at:

`C:\Users\jayap\AppData\Local\Microsoft\WinGet\Packages\Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe\platform-tools\adb.exe`

Check connection:

```powershell
& $adb devices -l
```

The OnePlus device should show `device`, not `unauthorized` or `offline`.

## Installing the APK

First uninstall the current package:

```powershell
& $adb uninstall com.monify.player
```

OnePlus Play Protect/package verification may reject an ADB debug install. For a clean local test, temporarily disable:

```powershell
& $adb shell settings put global package_verifier_enable 0
& $adb shell settings put secure package_verifier_enable 0
& $adb shell settings put global verifier_verify_adb_installs 0
```

Install the APK:

```powershell
$apk = "C:\Users\jayap\OneDrive\Documents\github\music_app_known_good\android\app\build\outputs\apk\debug\app-debug.apk"
& $adb install -r $apk
```

Restore package verification immediately:

```powershell
& $adb shell settings put global package_verifier_enable 1
& $adb shell settings put secure package_verifier_enable 1
& $adb shell settings put global verifier_verify_adb_installs 1
```

Verify installation:

```powershell
& $adb shell pm list packages | Select-String com.monify.player
& $adb shell dumpsys package com.monify.player | Select-String "firstInstallTime|lastUpdateTime|RECORD_AUDIO|READ_MEDIA_AUDIO|POST_NOTIFICATIONS"
```

Launch the app:

```powershell
& $adb shell monkey -p com.monify.player -c android.intent.category.LAUNCHER 1
```

## Live debugging

Clear old logs and capture relevant service output:

```powershell
& $adb logcat -c
& $adb logcat -v time MusicJPVoice:* MusicJPVoiceService:* LocalBackendPlugin:* *:S
```

Voice recognition, local library, stream extraction, and playback diagnostics should use these tags:

- `MusicJPVoice`
- `MusicJPVoiceService`
- `LocalBackendPlugin`
- `MusicPlaybackService`

## GitHub Actions alternative

The repository also contains a GitHub Actions Android build workflow. A pushed branch can trigger `.github/workflows/android.yml` and upload `musicjp-debug-apk`.

GitHub Actions is useful when local SDK or runner setup is unavailable, but local ADB installation is faster for OnePlus testing.

## Current playback boundary

The known-good recovery branch retains HTML `<audio>` playback from commit `cd4b445`. Native MediaPlayer/ExoPlayer experimentation must not replace this path until it has a proven device run.

## Current voice boundary

The mic button is opt-in and starts native `SpeechRecognizer` while the app is active. It does not register a system-wide Google-style wake word.

The app attempts on-device recognition when Android provides it. The foreground recognition service uses a silent notification channel. “MusicJP” wake handling and command fallback remain in JavaScript.
