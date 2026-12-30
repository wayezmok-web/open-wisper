# OpenWisper

OpenWisper is a free voice dictation app for Windows, macOS, Linux, and Android. It also runs in a browser. It runs small speech models on your device, so audio is not sent to a server. It needs no account and no API key.

## Screenshots

![OpenWisper Studio in the browser](docs/screenshots/studio.png)

*Studio: record or upload audio, run a local speech model, and shape the text.*

![OpenWisper floating square on desktop](docs/screenshots/floating-square.png)

*Desktop floating square: resting on the left, recording on the right.*

## What it does

- The floating square stays above other windows. Press `Ctrl+Shift+Space` on Windows or Linux (`Cmd+Shift+Space` on macOS), speak, then press the shortcut again. The text goes into the field that has focus. If automatic paste is blocked, the text stays on the clipboard and the square shows a Copy button.
- The Studio records from the microphone or accepts an audio file. You can choose a model and an output style, edit the result, copy it, or save it as a `.txt` file.
- Models: Quick is the default. It is a small English model (about 27 MB) that can run on phones. Global is a multilingual model for other languages (about 39 MB).
- Styles: Raw, Clean, Email, and Bullets.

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

The APK is written to `release/OpenWisper.apk`. The Android app contains the Studio. The floating square is desktop only.

### Permissions for automatic paste

- Windows: no extra step. It uses PowerShell.
- macOS: allow OpenWisper in System Settings > Privacy & Security > Accessibility. Allow microphone access when asked.
- Linux: install `xdotool` on X11 or `wtype` on Wayland.
- If the shortcut does not respond, use Dictate now in the tray menu.

The first transcription downloads the model once and caches it. The floating square and the desktop Studio share the same settings. The browser Studio has its own settings. Phones can use the browser Studio, but the floating square is desktop only.

License: MIT.
