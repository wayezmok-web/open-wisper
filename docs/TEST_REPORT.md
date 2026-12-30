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
- Only confirmed texts are saved to the local clipboard history (up to 500).
- The update button checks GitHub Releases and opens the release page. It does not install updates.
