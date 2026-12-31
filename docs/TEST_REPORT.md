# Floating bubble test report

Date: 31 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the built page in headless Chromium through the preview browser. In the mock bridge tests, `window.localflowDesktop` (desktop) or `window.localflowAndroid` (Android) was filled with test data. This checks the layout and data flow. It does not check the Electron main process, the Android WebView, the Android overlay window, the AT-SPI helper, xdotool insertion or real speech models.
- Android APK built locally with Temurin JDK 21 and Android SDK 37 (platform 37.0, build-tools 37.0.0), and by the GitHub release workflow.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.3.0.
- `python3 scripts/atspi-context.py` on this VM prints `{"supported":false,"reason":"atspi-unavailable"}` and exits 0.
- Main process harness (Node, fake Electron, `shots/bubble-main-harness.cjs`): passed at version 1.3.0 (bubble bounds, permissions, settings, auto-update, history, insert target restore, fallback, cleanup).
- App window in the preview browser (desktop mock bridge): 2 sliders (Size, Opacity), version v1.3.0, shortcut label, clipboard entries, no quick recorder button.
- App window in the preview browser (Android mock bridge, `window.localflowAndroid`):
  - Settings shows Floating bubble Off, a Show floating bubble button, Size 60 px and Opacity 85% sliders, version v1.3.0, Clipboard (1).
  - Pressing Show floating bubble calls `startBubble` and the button changes to Hide floating bubble.
- Overlay page in the preview browser (Android mock bridge):
  - The bubble renders at 56 px with the `is-draggable` class.
  - A pointer drag sends `moveBubble` deltas that sum to -60, -40 and does not start a recording.
  - Tapping the bubble after the drag shows the Use the microphone? bar and sends phase permission / bar.
  - Cancel returns to the bubble.
  - Holding the bubble for 550 ms opens the settings sheet (phase settings / settings) with Size, Opacity, Auto-update, Clipboard and Update.
- Android APK (local build, `npm run android:apk`, after the last native and page fixes): `release/OpenWisper.apk`, SHA-256 `023f3ad7080da45807470cad862bc0b96a3789d712fa07b77802be7870c174ba`.
- Android APK from the release workflow (run 52902518695, commit bc1c5b4), uploaded to release v1.3.0: `OpenWisper.apk`, 14,921,855 bytes, SHA-256 `85e8066fd7c54e7d9bf9b40afaf21b38ca8b05763ed14000d08f82061d45acbf`.
  - Manifest: versionName 1.3.0, versionCode 3, targetSdkVersion 37.
  - Permissions include SYSTEM_ALERT_WINDOW, FOREGROUND_SERVICE, FOREGROUND_SERVICE_MICROPHONE, POST_NOTIFICATIONS and RECORD_AUDIO.
  - Service `app.openwisper.mobile.BubbleService` with foregroundServiceType microphone (0x80).
  - Signing certificate SHA-256 `D6:3A:C2:13:AA:76:2A:16:AD:CD:4F:62:E9:44:16:94:0B:4B:14:07:CF:DD:7C:8B:40:85:10:4E:B0:D8:DC:89`, the same cert as the v1.0.0 APK.
  - Contains `assets/public/overlay.html`, `assets/public/assets/androidBridge-*.js`, `overlay-*.js` and `studio-*.js`.
  - The APK is not installed or run on a device or emulator.
- Release v1.3.0 has the AppImage, deb, exe, dmg, mac zip and APK assets. The release is the latest release.

## Not tested here

- Real Electron window behavior: launch on a desktop, show/hide timing, focus handoff, window resize, multi-monitor placement and display scaling.
- The AppImage, deb, exe, dmg and zip were built by the release workflow, not installed or opened.
- Real AT-SPI focus detection on GNOME, KDE, X11 or Wayland, and real xdotool focus restore plus paste into other apps.
- Real microphone input, raw PCM capture in a browser or Android WebView, real speech models, and CPU/RAM use.
- Windows and macOS installers and behavior (the text-field watcher is not implemented there).
- Android runtime permission dialogs, the display-over-other-apps screen, the foreground service, the overlay WebView, the overlay window, touch dragging on a phone, the Android keyboard in review, and the bubble service notification.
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
- The Android bubble needs permission to display over other apps. Some phone makers block or stop such bubbles; the foreground notification keeps the service alive while the bubble is on.
- The Android bubble downloads the speech model once for itself (about 27 MB), separate from the app copy.
