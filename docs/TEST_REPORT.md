# Floating bubble test report

Date: 31 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the built page in headless Chromium through the preview browser. In the mock bridge tests, `window.localflowDesktop` (desktop) or `window.localflowAndroid` (Android) was filled with test data. This checks the layout and data flow. It does not check the Electron main process, the Android WebView, the Android overlay window, the AT-SPI helper, xdotool insertion or real speech models.
- Android APK built locally with Temurin JDK 21 and Android SDK 37 (platform 37.0, build-tools 37.0.0), and by the GitHub release workflow.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.4.0.
- `python3 scripts/atspi-context.py` on this VM prints `{"supported":false,"reason":"atspi-unavailable"}` and exits 0.
- Main process harness (Node, fake Electron, `shots/bubble-main-harness.cjs`): passed at version 1.4.0 (bubble bounds, permissions, settings, auto-update, history, insert target restore, fallback, cleanup).
- App window in the preview browser (desktop mock bridge): 2 sliders (Size, Opacity), version v1.4.0, shortcut label, clipboard entries, no quick recorder button.
- App window in the preview browser (Android mock bridge, `window.localflowAndroid`, bubble stopped):
  - Settings shows Floating bubble Off, a Show floating bubble button, Size 60 px and Opacity 85% sliders, version v1.4.0, Clipboard (1).
  - Pressing Show floating bubble calls `startBubble` and the button changes to Hide floating bubble when the service is running.
- App window in the preview browser (Android mock bridge, bubble running, battery exemption not granted):
  - Settings shows Floating bubble On, a Hide floating bubble button and an Allow background use button.
  - Pressing Allow background use calls `requestBatteryExemption`.
  - The note says the bubble starts again when you open the app, and tells the user to allow background use if the bubble disappears after closing the app.
- Overlay page in the preview browser (Android mock bridge):
  - The bubble renders with the `is-draggable` class.
  - A small gear button sits at the top-right of the bubble (22 px, label Bubble settings).
  - Tapping the gear opens the bubble settings sheet (phase settings / settings) with the Size slider.
  - A pointer drag sends `moveBubble` deltas that sum to -60, -40 and does not start a recording.
  - Tapping the bubble after the drag shows the Use the microphone? bar and sends phase permission / bar.
  - Cancel returns to the bubble.
  - Holding the bubble for 420 ms opens the settings sheet (phase settings / settings).
- Android APK (local build, `npm run android:apk`, after the last native and page fixes): `release/OpenWisper.apk`, SHA-256 `69b45f9c46f7054c5eababe3d0be6df64ed005feeea8adc978e3294863543bb8`.
- Android APK from the release workflow (run 52905184980, commit 61be1a2), uploaded to release v1.4.0: `OpenWisper.apk`, 14,923,675 bytes, SHA-256 `691fda6c6fcae00e1d087b7f9a7462fbaba8f343377b4b0e7d024a44592c72fc`.
  - Manifest: versionName 1.4.0, versionCode 4.
  - Permissions include SYSTEM_ALERT_WINDOW, FOREGROUND_SERVICE, FOREGROUND_SERVICE_MICROPHONE, POST_NOTIFICATIONS, RECORD_AUDIO, RECEIVE_BOOT_COMPLETED and REQUEST_IGNORE_BATTERY_OPTIMIZATIONS.
  - Service `app.openwisper.mobile.BubbleService` with foregroundServiceType microphone (0x80).
  - Receiver `app.openwisper.mobile.BubbleBootReceiver` for BOOT_COMPLETED.
  - Signing certificate SHA-256 `D6:3A:C2:13:AA:76:2A:16:AD:CD:4F:62:E9:44:16:94:0B:4B:14:07:CF:DD:7C:8B:40:85:10:4E:B0:D8:DC:89`, the same cert as the v1.0.0 APK.
  - Page assets include the bubble gear and the Allow background use button.
  - The APK is not installed or run on a device or emulator.
- Release v1.4.0 has the AppImage, deb, exe, dmg, mac zip and APK assets. The release is the latest release.

## Not tested here

- Real Electron window behavior: launch on a desktop, show/hide timing, focus handoff, window resize, multi-monitor placement and display scaling.
- The AppImage, deb, exe, dmg and zip were built by the release workflow, not installed or opened.
- Real AT-SPI focus detection on GNOME, KDE, X11 or Wayland, and real xdotool focus restore plus paste into other apps.
- Real microphone input, raw PCM capture in a browser or Android WebView, real speech models, and CPU/RAM use.
- Windows and macOS installers and behavior (the text-field watcher is not implemented there).
- Android runtime permission dialogs, the display-over-other-apps screen, the battery optimization dialog, the foreground service, the overlay WebView, the overlay window, touch dragging on a phone, the gear and settings sheet on a phone, the Android keyboard in review, and the bubble service notification.
- Starting the bubble again when the app opens, keeping it alive after the app is closed, and starting it after a phone restart.
- Android microphone capture inside the overlay WebView and the speech model cache in the overlay WebView.
- Update checks against the real GitHub Releases API from the Electron main process or the Android WebView.
- Android bubble on ChromeOS.
- Browser extension: not built.

## Known limits

- Linux field detection depends on AT-SPI and on the app exposing editable fields.
- On Wayland, focus restore and auto-paste are not supported; the app falls back to the clipboard.
- Every transcription is saved to the local clipboard history (up to 500), including declined ones. Editing before Confirm replaces that saved take.
- The update button and auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- The Windows and macOS builds are not code-signed.
- The Android APK is debug signed with the public key in `android/openwisper-debug.keystore`. The fixed key keeps the app signature the same so new APKs install over older copies.
- The Android bubble copies text to the clipboard. It cannot type into other apps.
- The Android bubble needs permission to display over other apps. Some phone makers stop such bubbles when you close an app; tap Allow background use and allow battery use without limits for OpenWisper to keep the bubble on.
- The Android bubble downloads the speech model once for itself (about 27 MB), separate from the app copy.
