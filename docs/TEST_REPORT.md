# Floating bubble test report

Date: 31 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the built page in headless Chromium through the preview browser. In the mock bridge test, `window.localflowDesktop` was filled with test data. This checks the layout and data flow. It does not check the Electron main process, the AT-SPI helper, xdotool insertion or real speech models.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.2.0.
- `python3 scripts/atspi-context.py` on this VM prints `{"supported":false,"reason":"atspi-unavailable"}` and exits 0.
- Main process harness (Node, fake Electron, `shots/bubble-main-harness.cjs`):
  - Start-up opens two windows: the transparent, always-on-top, taskbar-free overlay window (`overlay.html`) and the main window (`OpenWisper`, 480x720, loads `/`).
  - Context field focused: bubble appears next to the field and captures the X11 window.
  - Permission ask expands to the horizontal bar, anchored to the bubble.
  - Review state resizes the panel inside the work area.
  - Settings state shows a focused sheet.
  - Size and opacity settings persist and resize the bubble. Auto-update toggle persists and starts a check when turned on.
  - Update check, update open, history add/list/update/clear, all-transcription history, insertion target restore and clipboard fallback pass.
  - The main window gets general IPC (settings, history) and cannot call overlay-only insert.
  - Permission handler allows audio only from the local app origin.
  - Cleanup on quit passes.
- App window in the preview browser:
  - With the mock desktop bridge and a 480x760 window: 2 sliders (Size 56 px, Opacity 85%), version v1.2.0, shortcut label Ctrl + Shift + Space, 2 clipboard entries, no quick recorder button. Screenshot saved as `docs/screenshots/app.jpg`.
  - In the browser view (no desktop bridge): only the Settings and Clipboard sections, one round microphone button, the brand header and no landing or marketing text. Clicking the microphone shows the Use the microphone? prompt with Cancel and Allow. Screenshot saved as `docs/screenshots/browser.jpg`.
  - No page errors.
- Desktop packaging (Linux, this VM):
  - `npx electron-builder --linux AppImage deb --publish never`: AppImage exit 0 before the deb metadata fix; deb rebuilt with exit 0 after adding homepage and maintainer.
  - `release/OpenWisper-1.2.0.AppImage` (134,170,302 bytes, SHA-256 `49cc20b56c9d724fdbfb7d5bf208a7e44e0b50c2889766ac40decb508b4d040c`).
  - `release/open-wisper_1.2.0_amd64.deb` (106,616,264 bytes, SHA-256 `4393d116b1b119486f891b5fbfab73b410e0df95e8b3fbce4a829cbce4038176`).
  - The app archive inside `release/linux-unpacked/resources/app.asar` contains the new minimal `dist/index.html` (title OpenWisper) and the 1.2.0 assets.
- Android APK from the release workflow (run 52897942533, commit 05cba2a), uploaded to the v1.2.0 release: `OpenWisper.apk`, 14,903,405 bytes, SHA-256 `094a53a4a3ebe30fd3d86ee9dffb64ccb5f41dadf2d931da484f03bbb0d2c891`.
  - The APK manifest has versionName 1.2.0 and versionCode 2. The earlier 1.2.0 APK had versionName 1.0 and versionCode 1.
  - The signing certificate SHA-256 is `D6:3A:C2:13:AA:76:2A:16:AD:CD:4F:62:E9:44:16:94:0B:4B:14:07:CF:DD:7C:8B:40:85:10:4E:B0:D8:DC:89`, the same cert as the v1.0.0 APK. The new APK installs as an update over v1.0.0.
  - The APK contains the new page assets (Clipboard, Auto-update, version 1.2.0).
  - The APK is not installed or run on a device or emulator.

## Not tested here

- Real Electron window behavior: launch on a desktop, show/hide timing, focus handoff, window resize, multi-monitor placement and display scaling.
- The AppImage and deb themselves were built but not installed or opened on a desktop.
- Real AT-SPI focus detection on GNOME, KDE, X11 or Wayland, and real xdotool focus restore plus paste into other apps.
- Real microphone input, real speech models, CPU/RAM use and startup time on the 8 GB Chromebook.
- Windows and macOS installers and behavior (the text-field watcher is not implemented there). The release workflow builds them on GitHub runners; those builds are not checked here.
- Android runtime permission dialog and the Clipboard panel on Android.
- Update checks against the real GitHub Releases API from the Electron main process.
- Android overlay bubble and a browser extension: not built.

## Known limits

- Linux field detection depends on AT-SPI and on the app exposing editable fields.
- On Wayland, focus restore and auto-paste are not supported; the app falls back to the clipboard.
- Every transcription is saved to the local clipboard history (up to 500), including declined ones. Editing before Confirm replaces that saved take.
- The update button and auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- The Windows and macOS builds are not code-signed.
- The Android APK is debug signed with the public key in `android/openwisper-debug.keystore`. The fixed key keeps the app signature the same so new APKs install over older copies.
