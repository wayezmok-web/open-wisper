# OpenWisper

OpenWisper is a free voice-dictation app. It runs as a full desktop app on Windows, macOS and Linux, and as an Android app. The desktop app has a small window with only two things: your settings and a clipboard list of every text you have dictated. A floating microphone bubble sits outside the app, on top of other windows. On Android, a floating bubble sits over other apps and can be dragged anywhere.

The small speech models run on your device. Audio is not sent to a server, and you need no account and no API key. You can also add your own free Groq API key to use Groq cloud speech.

## The floating bubble

The bubble is its own window. It is separate from the app window, stays on top of other apps and does not appear in the taskbar.

1. Click inside a supported text field. A small glass microphone bubble appears next to the field. It hides again when the field loses focus.
2. Click the bubble. The first time, OpenWisper asks **Use the microphone?** and you press **Allow**.
3. The bubble expands into a horizontal audio bar. Speak. The waveform follows your real microphone input and the timer counts up.
4. Press **Stop**. The bar shows the transcription progress.
5. Review the editable text. **Confirm** inserts it into the original window. **Decline** discards it and leaves the field unchanged.
6. If the original window is gone, the text is copied to the clipboard and stays on screen so you can paste it yourself.

The bubble is placed just below the focused field, aligned to its right edge. If there is no room below, it goes above the field. It always stays inside the visible screen. Closing or minimizing the app window does not stop the bubble; the tray icon keeps the app running.

## The floating bubble on Android

In the Android app, tap **Show floating bubble** in Settings. Android asks for two permissions: display over other apps, and the microphone. The bubble then stays on top of all apps.

- Drag the bubble to move it. The app remembers its place.
- Tap the bubble to talk, then press Stop when you finish.
- Edit the text and tap **Copy**. Then paste it into the app you are using.
- Tap the small gear on the bubble to open its settings: size, opacity, auto-update, clipboard history and updates. You can also hold the bubble to open the same settings. The opacity slider changes the bubble window opacity. The bubble has no outer shadow, so no square box shows around it.
- If the bubble disappears when you close the app, tap **Allow background use** in the app. Then allow battery use without limits for OpenWisper in your phone settings.
- Tap **Hide floating bubble** in the app to close the bubble for now.
- Tap **Turn off** in the bubble settings, or **Turn off OpenWisper** in the app, to stop the bubble and close the app. Open the app again to use it again.

The bubble starts again when you open the app. It also starts after a phone restart if you left it on. The bubble downloads the speech model once (about 27 MB). The bubble and the app share one clipboard history.

## The app window

The main window opens at start and contains only:

- **Settings**: Groq speech key (optional), bubble size from 44 to 72 px, bubble opacity from 40% to 100%, **Update**, **Auto-update** and **Turn off OpenWisper**.
- **Clipboard**: every transcription the app has produced, including declined ones, saved locally, newest first, with copy and clear. Later edits replace the saved take. The list keeps up to 500 texts.

The same settings are also in the bubble sheet: right-click the bubble, or use the tray menu entries **Settings…**, **Clipboard history…** and **Check for updates…**.

- **Update** checks the latest GitHub release and opens its page when a newer version is available.
- **Auto-update** checks once at start-up and shows the Download link when a newer version exists.
- Settings and clipboard history are saved in the Electron user-data folder on desktop, in shared storage on Android, and in local storage in the browser.
- The app uses the small English model (about 27 MB) and clean text style by default. The model downloads once.

## Screenshots

![App window](docs/screenshots/app.jpg)

*The desktop app window: settings and clipboard only.*

![Bubble](docs/screenshots/bubble.png)
![Listening bar](docs/screenshots/listening-bar.png)
![Review](docs/screenshots/review.png)
![Settings](docs/screenshots/settings.png)

*Overlay views rendered from the built overlay UI in a headless browser test harness with a mocked desktop bridge.*

![Browser and Android view](docs/screenshots/browser.jpg)

*The browser and Android view: the same window plus one microphone button.*

## Download

Get the installers from the releases page: <https://github.com/wayezmok-web/open-wisper/releases/latest>

- Windows: `.exe` installer
- macOS: `.dmg` and `.zip`
- Linux: `.AppImage` and `.deb`
- Android: `.apk`

The release workflow in `.github/workflows/desktop-release.yml` builds the desktop installers for all three systems and adds them to the release. On Linux, the AppImage can be run without install after you mark it as executable. The `.deb` needs `sudo apt install ./open-wisper_1.6.1_amd64.deb`.

## Linux requirements

The bubble appears when a compatible text field has focus. On Linux this uses the AT-SPI accessibility bus through `scripts/atspi-context.py`. Install:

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

## Speech and microphone

The app uses a small English speech model (about 27 MB) that runs on your device. It downloads once and is cached. The first time you press record, a small **Use the microphone?** prompt asks for microphone permission. On macOS the system prompt appears; on Android, Android asks for microphone permission.

On Android, the app and the bubble record the microphone with Android's own recorder, not the WebView audio path. OpenWisper trims silence at the start and end, raises quiet speech, and normalizes the volume before it sends the audio to the speech model. If the recording has no sound, the app shows a message about silence so you can check the microphone.

### Groq speech

Groq speech is optional. It uses your own free API key from <https://console.groq.com/keys>.

1. Open <https://console.groq.com/keys> and make a free API key. It starts with `gsk_`.
2. Open OpenWisper settings, paste the key in **Groq speech**, and tap **Save key**.
3. OpenWisper checks the key with Groq and shows **Groq accepted this key** when it works.

When a key is saved, each recording goes to Groq with your key and the text comes back in a second. The app tries the models `whisper-large-v3-turbo` and then `whisper-large-v3`. On Android, the app and the bubble share the same key. If you remove the key, speech goes back to the local small model on your device. Groq has a free daily limit. If you reach the limit, OpenWisper shows a message. You can then try again later or remove the key to use the local model.

## Setup

Install Node.js 24 or newer.

```bash
npm install
```

If the Electron download is skipped during install, run:

```bash
node node_modules/electron/install.js
```

### Desktop app

```bash
npm run desktop:start
```

For development with live reload:

```bash
npm run desktop:dev
```

To build an installer for the system you are using:

```bash
npm run desktop:dist
```

The installers go to `release/`.

### Browser page

```bash
npm run dev
```

Open <http://localhost:3000>. This shows the same settings and clipboard window with one microphone button, because the floating bubble runs only in the desktop app. For a static build, run `npm run build`; the files go in `dist/`.

### Android app

Download the Android APK from the releases page: <https://github.com/wayezmok-web/open-wisper/releases/latest>

Or build an APK for Android 8 or newer with Node.js 24, JDK 21 and Android SDK 37:

```bash
npm run android:apk
```

The APK is written to `release/OpenWisper.apk`. The Android app has the settings and clipboard window and the microphone button. Tap **Show floating bubble** to show the bubble over other apps. Tap the gear on the bubble for its settings, drag it to move it, and tap it to talk. The bubble starts again when you open the app, and after a phone restart if you left it on.

The APK has app version 1.6.1 and Android version code 7. Android builds use the debug key in `android/openwisper-debug.keystore`, so a new APK installs over an older copy. The key is public and is not a secret. To use Groq speech in the app and the bubble, paste your own free Groq API key in the app settings and tap **Save key**.

## Permissions for auto-paste

- Windows: no extra step. It uses PowerShell.
- macOS: allow OpenWisper in System Settings > Privacy & Security > Accessibility. Allow microphone access when asked.
- Linux: install `xdotool` on X11 or `wtype` on Wayland.
- If the shortcut does not respond, use **Dictate now** in the tray menu.

## Known limits

- Text insertion needs the original X11 window. On Wayland or when the window is closed, approved text goes to the clipboard with a notice.
- The update button and the auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- The Windows and macOS builds are not code-signed yet, so the system may show a warning on first start.
- The floating bubble is not in the browser page. On Android it needs permission to display over other apps.
- The browser and Android app copy text to the clipboard; they cannot insert text into other apps. On Android, tap Copy in the review bar, then paste in your app.
- Some Android phones stop overlay bubbles when you close an app. OpenWisper asks for background use. Allow background use and battery use without limits in your phone settings to keep the bubble on.
- The Android bubble downloads the local speech model once for itself (about 27 MB) when no Groq key is saved.
- Groq speech needs internet and a Groq API key. When a key is saved, Groq receives the audio for transcription. Groq has a free daily limit.

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for what was tested and what was not.

License: MIT.
