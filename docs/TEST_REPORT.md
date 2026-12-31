# Floating bubble test report

Date: 31 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the built page in headless Chromium through the preview browser. In the mock bridge tests, `window.localflowDesktop` (desktop) or `window.localflowAndroid` (Android) was filled with test data. This checks the layout and data flow. It does not check the Electron main process, the Android WebView, the Android overlay window, the AT-SPI helper, xdotool insertion, real speech models or the real Groq service.
- Android APK built locally with Temurin JDK 21 and Android SDK 37 (platform 37.0, build-tools 37.0.0), and by the GitHub release workflow.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.6.1.
- `python3 scripts/atspi-context.py` on this VM prints `{"supported":false,"reason":"atspi-unavailable"}` and exits 0.
- Main process harness (Node, fake Electron, `shots/bubble-main-harness.cjs`): passed at version 1.6.0; the main process code is unchanged in 1.6.1.
- App window and overlay page in the preview browser (Android mock bridge) at version v1.6.0, with a mocked native recorder that returns 1.5 s of 16-bit PCM:
  - The app settings panel shows **Turn off OpenWisper** with the note Stops the floating bubble and closes the app. Tapping it calls `turnOff`.
  - The bubble settings sheet shows **Turn off**. Tapping it calls `turnOff`.
  - Tapping the bubble starts the Android native recorder (`startNativeRecording`), then Stop calls `stopNativeRecording`. The decoded PCM was trimmed and normalized, sent to a mocked Groq endpoint, and the review box showed the transcript. This checks the JavaScript bridge path for the native recorder only. It does not run Android `AudioRecord` on a phone.
- Version 1.6.1 bubble changes checked in the built overlay CSS and in the APK assets: `.bubble` has no outer `box-shadow` and uses `backdrop-filter: none`; only inset shadows remain. `BubbleService.java` sets `params.alpha` from `bubbleOpacity` for the bubble window and 1 for the panels; the page sets `--bubble-opacity` to 1 on Android so the native window alpha is the only opacity. The real Android window alpha was not observed.
- Cross-origin check from the VM: an OPTIONS preflight to `https://api.groq.com/openai/v1/audio/transcriptions` with `Origin: https://appassets.androidplatform.net` and `Access-Control-Request-Headers: authorization` returned 204 with `access-control-allow-origin: *`.
- App window in the preview browser (Android mock bridge) at version v1.5.0:
  - Settings shows Groq speech Off (local model), a password input for the Groq API key, Save key and Get a free key.
  - Pasting a padded key `gsk_test123456` and pressing Save key stored the cleaned key via `setSettings` and sent `Authorization: Bearer gsk_test123456` to a mocked Groq `/models` check. The panel showed Groq accepted this key.
  - A mocked 401 reply showed Groq did not accept this key.
  - Get a free key called `openUrl` with `https://console.groq.com/keys`.
  - Remove key cleared the saved key and showed that speech uses the local small model again.
- App window in the preview browser (Android mock bridge) at version v1.4.0, unchanged in 1.5.0 and 1.6.0: Floating bubble On/Off controls, Show floating bubble calls `startBubble`, Allow background use calls `requestBatteryExemption` when battery use is not allowed.
- Overlay page in the preview browser (Android mock bridge) at version v1.4.0, unchanged in 1.5.0 and 1.6.0:
  - The bubble renders with the `is-draggable` class and a gear button at the top-right.
  - Tapping the gear opens the bubble settings sheet with the Size slider.
  - A pointer drag sends `moveBubble` deltas that sum to -60, -40 and does not start a recording.
  - Tapping the bubble after the drag shows the Use the microphone? bar.
  - Holding the bubble for 420 ms opens the settings sheet.
- Android APK (local build, `npm run android:apk`): `release/OpenWisper.apk`, 14,932,275 bytes, SHA-256 `39894d0a94e2fe45d7fdef8c9866379890aa3df4bc2e8306352851b4671d7683`. Manifest versionName 1.6.1, versionCode 7. The built overlay CSS has no outer bubble shadow and has `backdrop-filter: none`.
- Android APK from the release workflow (run 52982321369, attempt 1, commit 5d616b20), uploaded to release v1.6.1: `OpenWisper.apk`, 14,932,267 bytes, SHA-256 `4d895e64fa3050c95fa54411f130d5f54d1b61fa4aec0c324e26054db81a3c2d`.
  - Manifest: versionName 1.6.1, versionCode 7, targetSdkVersion 37.
  - Service `app.openwisper.mobile.BubbleService` with foregroundServiceType microphone (0x80) and receiver `app.openwisper.mobile.BubbleBootReceiver` for BOOT_COMPLETED are present.
  - Signing certificate SHA-256 `D6:3A:C2:13:AA:76:2A:16:AD:CD:4F:62:E9:44:16:94:0B:4B:14:07:CF:DD:7C:8B:40:85:10:4E:B0:D8:DC:89`, the same cert as the v1.0.0 APK.
  - Page assets include the updated bubble CSS with no outer shadow, the native recorder bridge calls, the Turn off control, the Groq speech key field, the Groq settings key bridge and the Groq transcription path in the bubble.
  - The Android, Windows and Linux jobs passed. The macOS job was still queued when this report was written.
  - The APK is not installed or run on a device or emulator.
- Release v1.6.1 has the APK, AppImage, deb and exe assets. The macOS assets were still building or queued when this report was written.

## Not tested here

- A real Groq API key: key verification against the live Groq service, WAV upload, transcription replies, rate limit replies and the fallback from `whisper-large-v3-turbo` to `whisper-large-v3` were tested only against mocked replies.
- Groq transcription from a real recording in the app and in the Android bubble WebView, including cross-origin fetch from the Android WebView origins.
- Desktop Groq path in a real Electron app: saving the key in `settings.json`, the `app:open-external` handler, and transcription from the desktop bubble.
- Real Electron window behavior: launch on a desktop, show/hide timing, focus handoff, window resize, multi-monitor placement and display scaling.
- The AppImage, deb, exe, dmg and zip were built by the release workflow, not installed or opened.
- Real AT-SPI focus detection on GNOME, KDE, X11 or Wayland, and real xdotool focus restore plus paste into other apps.
- Real microphone input, raw PCM capture in a browser or Android WebView, Android `AudioRecord` in the new native recorder, local speech models, silence trimming and volume normalization on real speech, and CPU/RAM use.
- Tapping Turn off on a real phone: that the bubble service stops, the notification goes away, the app closes, and the bubble stays off until the app is opened again.
- The bubble opacity slider on a real phone: that the Android window alpha changes the bubble opacity, and that no square shadow box shows on the phone.
- Windows and macOS installers and behavior (the text-field watcher is not implemented there).
- Android runtime permission dialogs, the display-over-other-apps screen, the battery optimization dialog, the foreground service, the overlay WebView, the overlay window, touch dragging on a phone, the gear and settings sheet on a phone, the Android keyboard in review, and the bubble service notification.
- Starting the bubble again when the app opens, keeping it alive after the app is closed, and starting it after a phone restart.
- Android `AudioRecord` in `NativeRecorder` on a real phone: sample rate selection, permission handling, recording from the app and from the bubble, and the base64 audio return to JavaScript.
- Android microphone capture inside the overlay WebView and the speech model cache in the overlay WebView.
- Update checks against the real GitHub Releases API from the Electron main process or the Android WebView.
- Android bubble on ChromeOS.
- Browser extension: not built.

## Known limits

- Groq speech needs internet and a Groq API key. When a key is saved, Groq receives the audio for transcription. Groq has a free daily limit; when it is reached, remove the key to use the local model or try again later.
- Without a Groq key, the local small speech model (about 27 MB) downloads once and runs on the device.
- Linux field detection depends on AT-SPI and on the app exposing editable fields.
- On Wayland, focus restore and auto-paste are not supported; the app falls back to the clipboard.
- Every transcription is saved to the local clipboard history (up to 500), including declined ones. Editing before Confirm replaces that saved take.
- The update button and auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- The Windows and macOS builds are not code-signed.
- The Android APK is debug signed with the public key in `android/openwisper-debug.keystore`. The fixed key keeps the app signature the same so new APKs install over older copies.
- The Android bubble copies text to the clipboard. It cannot type into other apps.
- The Android bubble needs permission to display over other apps. Some phone makers stop such bubbles when you close an app; tap Allow background use and allow battery use without limits for OpenWisper to keep the bubble on.
- The Android bubble downloads the local speech model once for itself (about 27 MB) when no Groq key is saved.
