# MusicJP

MusicJP is a Capacitor 8 Android music player with a vanilla JavaScript interface and an Express backend. It supports online YouTube search and playback, local downloaded audio, voice commands, and song lyrics with synchronized line tracking when timestamped lyrics are available.

## Architecture

- `client/` contains the player UI, search and queue behavior, local downloads interface, voice command handling, and lyrics display.
- `server/` contains Express search, stream, resolve, download, and lyrics routes/services. Keep `YOUTUBE_DATA_API_KEY` and the optional `MUSIXMATCH_API_KEY` in the server's local `.env`; never put provider secrets in client code or Android assets.
- `android/` contains the Capacitor app and Java plugins for native media, downloads, playback/session integration, and voice control.

See [ARCHITECTURE_HOTPATH.md](ARCHITECTURE_HOTPATH.md) for the runtime flows and [ANDROID_LOCAL_BUILD_SETUP.md](ANDROID_LOCAL_BUILD_SETUP.md) for Android build/install instructions.

## Lyrics

The lyrics flow uses LRCLIB as its primary source. Musixmatch is an optional secondary provider when `MUSIXMATCH_API_KEY` is configured on the server and the account's API plan permits access.

- Timestamped LRC results are synchronized to audio playback and seek position.
- Plain-text results are displayed without synchronized highlighting.
- Matching uses title, artist, and duration signals to reduce incorrect-version matches.
- A catalogue miss is distinct from a provider/network failure.
- Automatic audio transcription is disabled. Only audio sources MusicJP is authorized to process should ever be sent to a transcription service.

Lyrics availability and synced timing depend on provider catalogue coverage and the particular recording.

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

The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. It can be installed on a USB-debugging-enabled device with:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The checked-in client configuration contains no API key. Do not commit real keys, signing secrets, or machine-specific Android SDK paths.

## Checks

Run the JavaScript test suite with:

```sh
npm test
```

The Android CI workflow additionally runs Gradle unit tests, lint, and a debug APK build. Hardware testing is still required for device-specific playback, downloads, voice recognition, permissions, and lock-screen/media-session behavior.
