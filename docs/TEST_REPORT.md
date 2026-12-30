# Floating bubble test report

Date: 30 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the built overlay page (`dist/overlay.html`) in headless Chromium through a browser test harness.
- In the harness, the desktop bridge (`window.localflowDesktop`) was mocked, the microphone stream came from a generated audio tone through `MediaStreamAudioDestinationNode`, and the speech worker returned a fixed transcript. This checks the UI state machine and data flow. It does not check the Electron main process, the AT-SPI helper, xdotool insertion or real speech models.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0.
- `python3 scripts/atspi-context.py` on this VM prints `{"supported":false,"reason":"atspi-unavailable"}` and exits 0.
- Overlay workflow (browser harness):
  - Available: 52 px bubble renders. Click opens the permission ask "Use the microphone?" and logs the microphone permission request.
  - Allow: horizontal listening bar appears with timer (00:01.3) and a 166x34 waveform canvas fed by a real `MediaRecorder` stream.
  - Stop: review panel shows the transcript in an editable text area. Editing works.
  - Decline: no text is sent for insertion, the bubble returns, and the dismiss call restores the target.
  - Confirm: the exact edited text is sent for insertion, the success mark appears, and the bubble returns.
  - Clipboard fallback: when insertion is unavailable, the message, preserved text, Copy and Done controls are shown.
  - Microphone denied: error panel with a clear message and Try again.
  - Settings: size 60 -> bubble 60x60 px; opacity 70% -> computed opacity 0.7; values are sent to the main-process settings call.
  - Clipboard history list shows saved texts with a copy action.
  - Update: shows "Version 1.2.0 is available" and Download opens the release URL.
  - No page errors.
- Helper checks (Node):
  - `bubbleNearField` places the bubble below the field, or above when near the bottom edge, inside a 1366x768 work area.
  - `anchorBounds` keeps the expanded bar inside the work area.
  - `focusTarget` uses `xdotool windowactivate --sync <id>` on X11; returns unavailable on Wayland.
  - `getPastePlan` prefers xdotool on X11 and wtype on Wayland.

## Not tested here

- Real Electron window behavior: show/hide timing, focus handoff, window resize, multi-monitor placement and display scaling.
- Real AT-SPI focus detection on GNOME, KDE, X11 or Wayland, and real `xdotool` focus restore plus paste into other apps.
- Real microphone input, real Moonshine/Whisper models, CPU/RAM use and startup time on the 8 GB Chromebook.
- Windows and macOS behavior (the text-field watcher is not implemented there).
- Update checks against the real GitHub Releases API from the Electron main process.
- Android `InputMethodService` overlay and a browser extension: not built in this change.

## Known limits

- Linux field detection depends on AT-SPI and on the app exposing editable fields.
- On Wayland, focus restore and auto-paste are not supported; the app falls back to the clipboard.
- Every transcription is saved to the local clipboard history (up to 500), including declined ones. Editing before Confirm replaces that saved take.
- The update button and auto-update check only read GitHub Releases and open the release page. They do not download or install updates.

## Follow-up checks (settings panel, history, auto-update)

- `npm run build` (`tsc --noEmit && vite build`): exit 0.
- Node syntax check for `electron/main.cjs`, `preload.cjs`, `context.cjs`, `inserter.cjs`, `layout.cjs`: exit 0.
- Studio (browser, preview): Settings panel shows Update, Auto-update and Clipboard; auto-check reports Up to date with the current GitHub release; the Update call returned a result; toggling Auto-update writes the browser preference; Studio demo transcription added its text to the Clipboard list and local storage.
- Overlay harness (mocked desktop bridge, built `overlay.html`): microphone ask appears on first use; Allow records with a live waveform and timer; Stop shows the transcript; editing and Confirm inserts the exact edited text and updates the saved history item; Decline inserts nothing and keeps the transcript in history; failed insertion shows the fallback panel with Copy and Done; right-click settings shows Auto-update and saves it; Update shows Version 1.2.0 is available and Download opens the release URL; Clipboard lists all transcriptions; microphone permission request was logged once.
- Android APK rebuilt with the new Studio page (`release/OpenWisper.apk`, 14,914,473 bytes, SHA-256 `33eef9f00254a7115b59f7050c350b3839dea54e7c675405c1d6a6c2b659f1b6`); the APK contains the new `studio-C_SgIu0s.js` bundle. The APK was not installed or run on a device or emulator, so the Android runtime permission dialog and the Clipboard panel on Android are not verified.
- Not tested here: the Electron Studio window with the real preload (desktop sliders and microphone ask), start-up auto-check in Electron, and real installer distribution for auto-update.
