# MusicJP hands-free wake word

## Implementation in this branch

The Android voice service uses Sherpa-ONNX keyword spotting (KWS) for continuous local wake-word detection and Vosk for the follow-up speech command. The KWS engine uses the Sherpa-ONNX Zipformer GigaSpeech keyword-spotting model; Vosk uses the small Indian-English model for command recognition.

Both model archives are downloaded by the Android service on first use, stored in app-private storage, and reused on later starts. The KWS archive is extracted with path checks. The Vosk archive is checked against the SHA-256 value in VoiceControlService.java before extraction. No Picovoice account, AccessKey, or .ppn model is used by this implementation.

## User controls and lifecycle

- Hands-free listening is controlled by the MusicJP settings toggle.
- Microphone permission is required.
- Android runs a microphone foreground service while hands-free mode is active and displays a persistent notification with a Turn off action.
- Sherpa-ONNX listens for the configured MUSIC JP keyword locally.
- After detection, KWS capture is released and Vosk listens for one command. When a command is received or the command window expires, the service resumes KWS listening.
- The user can disable hands-free listening from the app toggle or the foreground notification.

## Network and storage requirements

The first activation needs network access to download the KWS and Vosk model archives. The service stores extracted models in app-private storage. Subsequent activations reuse the installed models unless app data is cleared or the files are removed.

The model URLs, identifiers, and Vosk SHA-256 verification value are defined in VoiceControlService.java. If upstream assets move or change, update and verify the implementation and documentation together.

## Platform limitations

- Screen-off/background operation is subject to Android foreground-service rules and OEM battery restrictions; validate on the target device.
- Speech recognition uses the small Indian-English Vosk model. Recognition quality and language behavior depend on that model.
- Wake detection uses Sherpa-ONNX, not Picovoice.
- CI compilation does not verify microphone behavior or wake-word accuracy on physical hardware.
