# OpenWisper

OpenWisper is a free voice-dictation app for Linux, Windows, macOS, and Android. On the desktop it adds a small floating microphone bubble next to the text field you are typing in. It runs small speech models on your device, so audio is not sent to a server. It needs no account and no API key.

## The floating bubble

1. Click inside a supported text field. A small glass microphone bubble appears next to the field. It hides again when the field loses focus.
2. Click the bubble. The first time, OpenWisper asks **Use the microphone?** and you press **Allow**.
3. The bubble expands into a horizontal audio bar. Speak. The waveform follows your real microphone input and the timer counts up.
4. Press **Stop**. The bar shows the transcription progress.
5. Review the editable text. **Confirm** inserts it into the original window. **Decline** discards it and leaves the field unchanged.
6. If the original window is gone, the text is copied to the clipboard and stays on screen so you can paste it yourself.

The bubble is placed just below the focused field, aligned to its right edge. If there is no room below, it goes above the field. It always stays inside the visible screen.

### Settings, clipboard and updates

Open the settings sheet from the tray menu (**Settings…**, **Clipboard history…**, **Check for updates…**), right-click the bubble, or use the Settings panel in Studio. It contains only:

- **Size**: bubble size from 44 to 72 px.
- **Opacity**: from 40% to 100%.
- **Clipboard**: every transcription the app has produced, including declined ones, saved locally, newest first, with copy and clear. Later edits replace the saved take.
- **Update**: the Update button checks the latest GitHub release and opens its page when a newer version is available. **Auto-update** checks once at start-up and shows the Download link when a newer version exists.

Settings and clipboard history are saved in the Electron user-data folder. In the browser Studio, the clipboard list and the auto-update preference use this browser's local storage.

### Screenshots

![Bubble](docs/screenshots/bubble.png)
![Listening bar](docs/screenshots/listening-bar.png)
![Review](docs/screenshots/review.png)
![Settings](docs/screenshots/settings.png)

*Overlay views rendered from the built overlay UI in a headless browser test harness with a mocked desktop bridge.*

![OpenWisper Studio](docs/screenshots/studio.png)

*Studio: record or upload audio, run a local speech model, and shape the text.*

## Linux requirements

The bubble appears only when a compatible text field has focus. On Linux this uses the AT-SPI accessibility bus through `scripts/atspi-context.py`. Install:

```bash
sudo apt install python3-gi gir1.2-atspi-2.0 at-spi2-core xdotool
```

- Password fields are ignored. The helper reads only the focused role, state and rectangle, never the text.
- On X11, `xdotool` also brings the original window back to the front before pasting.
- On Wayland, bringing back the original window and auto-paste are not supported. Confirmed text falls back to the clipboard.
- Some apps do not expose their text fields through AT-SPI, for example some Electron apps, terminals, and apps without accessibility enabled. Those fields are not detected.
- On Windows and macOS the text-field watcher is not implemented yet. The shortcut shows the bubble at the screen edge, and insertion uses the clipboard fallback.

## Shortcut

`Ctrl+Shift+Space` (`Cmd+Shift+Space` on macOS) starts or stops recording. When the bubble is visible, it acts like clicking the bubble. Without text-field detection, the shortcut shows the bubble at the screen edge so it can still be used.

## Speech models, styles and Studio

The tray menu opens OpenWisper Studio: record or upload audio, choose a model and an output style, edit the result, copy it, or save it as a `.txt` file.

- Models: **Quick** is the default, a small English model (about 27 MB) that runs on phones. **Global** is a multilingual model for other languages (about 39 MB).
- Styles: **Raw**, **Clean**, **Email**, and **Bullets**.

The first transcription downloads the chosen model once and caches it. The floating bubble uses the model and style saved in Studio with defaults Quick and Clean. The first time you press record in the desktop app, a small **Use the microphone?** prompt asks for microphone permission. On macOS the system prompt appears; on Android, Android asks for microphone permission.

## Setup

Install Node.js 20.19 or newer.

```bash
npm install
```

If the Electron download is skipped during install, run:

```bash
node node_modules/electron/install.js
```

### Browser Studio

```bash
npm run dev
```

Open <http://localhost:3000>. For a static build, run `npm run build`; the files go in `dist/`.

### Desktop app

```bash
npm run desktop:start
```

For development with live reload:

```bash
npm run desktop:dev
```

To build an unpacked app or an installer for the system you are using:

```bash
npm run desktop:pack
npm run desktop:dist
```

### Android app

Download the Android APK from the releases page: <https://github.com/wayezmok-web/open-wisper/releases/latest>

Or build an APK for Android 8 or newer with JDK 21 and Android SDK 37:

```bash
npm run android:apk
```

The APK is written to `release/OpenWisper.apk`. The Android app contains the Studio. The floating bubble is desktop only.

## Permissions for auto-paste

- Windows: no extra step. It uses PowerShell.
- macOS: allow OpenWisper in System Settings > Privacy & Security > Accessibility. Allow microphone access when asked.
- Linux: install `xdotool` on X11 or `wtype` on Wayland.
- If the shortcut does not respond, use **Dictate now** in the tray menu.

## Known limits

- Text insertion needs the original X11 window. On Wayland or when the window is closed, approved text goes to the clipboard with a notice.
- The update button and the auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- Clipboard history keeps up to 500 transcriptions, including declined ones.
- The Android app and a browser extension do not include the floating bubble workflow yet.

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for what was tested and what was not.

License: MIT.
