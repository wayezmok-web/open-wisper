# OpenWisper

OpenWisper is a free voice-dictation app. It runs as a full desktop app on Windows, macOS and Linux, as an Android app, and as an app for iPhone and iPad. The desktop app has a small window with only two things: your settings and a clipboard list of every text you have dictated. A floating microphone bubble sits outside the app, on top of other windows. On Android, a floating bubble sits over other apps and can be dragged anywhere.

The small speech models run on your device. Audio is not sent to a server, and you need no account and no API key. You can also add your own free Groq API key to use Groq cloud speech.

## The floating bubble

The bubble is its own window. It is separate from the app window, stays on top of other apps and does not appear in the taskbar.

1. Click inside a supported text field. A small glass microphone bubble appears next to the field. It hides again when the field loses focus.
2. Click the bubble. The first time, OpenWisper asks **Use the microphone?** and you press **Allow**.
3. The bubble expands into a horizontal audio bar. Speak. A fine orange mesh wave moves with your voice and stays flat in silence. The timer counts up.
4. Press **Stop**. The bar shows the transcription progress.
5. The text goes straight into the open text field or text file. No review box opens. On Windows and macOS the bubble does not take focus, so it pastes into the app you used last.
6. If the original window is gone or auto-paste fails, the text is copied to the clipboard and stays on screen so you can paste it yourself.

The bubble is placed just below the focused field, aligned to its right edge. If there is no room below, it goes above the field. It always stays inside the visible screen. Closing or minimizing the app window does not stop the bubble; the tray icon keeps the app running.

## The floating bubble on Android

In the Android app, tap **Show floating bubble** in Settings. Android asks for two permissions: display over other apps, and the microphone. Then tap **Turn on text field detection** and allow **OpenWisper text field detection** in Android Accessibility settings.

The bubble uses the same accessibility service as Wispr to see the text field that has the cursor and to type into it. It looks for the focused field in the active window, in every app window, and in a scan of each window, so browser pages and search boxes are found too. Like Wispr Flow, the bubble shows only while the phone keyboard is open over a text field that has focus. It stays hidden when no text field has focus, when the keyboard is closed, over password and number fields, and inside the OpenWisper app. Without the text field detection permission the bubble stays hidden and cannot type into text fields.

If Android 13 or newer says **Restricted setting** and keeps the accessibility switch greyed out, open **App info** from the settings button, tap the three dots at the top right, tap **Allow restricted settings**, then go back and turn on **OpenWisper text field detection**. This is an Android rule for apps installed from a file.

- The bubble shows only while the keyboard is open over a focused text field in another app. When no text field has focus, or the keyboard closes, the bubble is removed from the screen completely. It still shows while recording and while a settings panel is open. Password and number fields are ignored. Without the text field detection permission, the bubble stays hidden and cannot type into text fields.
- Drag the bubble to move it. The app remembers its place.
- Tap the bubble to talk, then press Stop when you finish. OpenWisper focuses the open text field, puts the cursor at the end, and pastes the text at the cursor. It then checks that the text arrived. It never deletes the old text in the box. Rich editors such as notes and docs get a paste only. For browser address bars, web search boxes, the Google search box and other single-line fields, if the paste does not arrive, OpenWisper puts the old text plus the new text into the field directly and checks it. Empty fields can also take the direct text. If an app still blocks typing, the text is copied to the clipboard and the bubble shows a message with a button to turn on text field detection. After a good paste the clipboard is put back, so the dictation is not left on it.
- The bubble is a square with rounded corners, like an Apple app icon. It has no shadow and no box behind it. The Android window is clipped to the same rounded shape, and the page uses a transparent software layer so no black square shows.
- Tap the small gear on the bubble to open its settings: size, opacity, shape, color, icon, glow, wave motion, language, auto-update, clipboard history and updates. You can also hold the bubble to open the same settings. The opacity slider changes the bubble window opacity.
- If the bubble disappears when you close the app, tap **Allow background use** in the app. Then allow battery use without limits for OpenWisper in your phone settings.
- Tap **Hide floating bubble** in the app to close the bubble for now.
- Tap **Turn off** in the bubble settings, or **Turn off OpenWisper** in the app, to stop the bubble and close the app. Open the app again to use it again.

The bubble starts again when you open the app. It also starts after a phone restart if you left it on. The bubble downloads the speech model once (about 27 MB). The bubble and the app share one clipboard history.

## The app window

The main window opens at start and contains only:

- **Settings**: Groq speech key (optional) with Show, Copy and a **Make a free account** screen, speech language, dictation mode Write / Polish / Translate, translate target language, speech engine, Polish and translate model, AI chat model, live Groq model refresh, custom spellings, bubble size from 44 to 72 px, bubble opacity from 40% to 100%, bubble shape, bubble color, bubble icon (waves or mic), bubble glow and wave motion, **Update**, **Auto-update**, **Let app install other apps** on Android and **Turn off OpenWisper**.
- **AI chat**: a text box to ask a question or ask for a message with your Groq key. The reply can be copied in one tap.
- **Clipboard**: every transcription the app has produced, including declined ones, saved locally, newest first, with copy and clear. Later edits replace the saved take. The list keeps up to 500 texts.

The same settings are also in the bubble sheet: right-click the bubble, or use the tray menu entries **Settings…**, **Clipboard history…** and **Check for updates…**.

- **Update** checks the latest GitHub release. On Android, OpenWisper downloads and installs the new APK after you turn on **Let app install other apps**. On desktop, it opens the release page.
- **Auto-update** checks at app start. On Android, it downloads and installs a newer version when one exists and the permission is on. On desktop, it shows the Download link.
- **Let app install other apps** shows On or Off on Android. Tap it to open the phone screen for OpenWisper. iPhone and iPad show that updates come from the App Store.
- Settings and clipboard history are saved in the Electron user-data folder on desktop, in shared storage on Android, and in local storage in the browser.
- The app uses the small English model (about 27 MB) and clean text style by default. The model downloads once.

## Screenshots

![App window](docs/screenshots/app.jpg)

*The desktop app window: settings and clipboard only.*

![Bubble](docs/screenshots/bubble.png)
![Listening bar](docs/screenshots/listening-bar.png)
![Settings](docs/screenshots/settings.png)

*Overlay views rendered from the built overlay UI in a headless browser test harness with a mocked desktop bridge.*

![Browser and Android view](docs/screenshots/browser.jpg)

*The browser and Android view: the same window plus one microphone button.*

![Make a Groq account](docs/screenshots/make-account.png)

*The Make a Groq account screen: open the Groq console, make and copy a key, paste it in the field and press Save key.*

![Rounded bubble](docs/screenshots/bubble-squircle.png)

*The bubble shape: a square with rounded corners and no shadow.*

## Download

Get the installers from the releases page: <https://github.com/wayezmok-web/open-wisper/releases/latest>

- Windows: `.exe` installer
- macOS: `.dmg` and `.zip`
- Linux: `.AppImage` and `.deb`
- Android: `OpenWisper-for-Android.apk` (one file for Android)
- iPhone and iPad: `OpenWisper-for-Apple.ipa`

The release workflow in `.github/workflows/desktop-release.yml` builds the desktop installers for all three systems, the Android APK and the Apple IPA, and adds them to the release. On Linux, the AppImage can be run without install after you mark it as executable. The `.deb` needs `sudo apt install ./open-wisper_1.8.4_amd64.deb`.

The Apple `.ipa` is not signed. iPhone and iPad do not install an unsigned app by themselves. To run it, sign it with your Apple ID through Xcode, AltStore or Sideloadly. The iOS app has the same settings, dictation modes, languages, Groq key, AI chat and clipboard screen as the Android app window. Apple does not allow an app to draw over other apps or type into them, so the floating bubble and its text field typing are only on the desktop and Android.

## Linux requirements

The bubble appears when a compatible text field has focus. On Linux this uses the AT-SPI accessibility bus through `scripts/atspi-context.py`. Install:

```bash
sudo apt install python3-gi gir1.2-atspi-2.0 at-spi2-core xdotool
```

- Password fields are ignored. The helper reads only the focused role, state and rectangle, never the text.
- On X11, `xdotool` also brings the original window back to the front before pasting.
- On Wayland, bringing back the original window and auto-paste are not supported. The text falls back to the clipboard.
- Some apps do not expose their text fields through AT-SPI, for example some Electron apps, terminals, and apps without accessibility enabled. Those fields are not detected.
- On Windows and macOS the text-field watcher is not implemented yet. The shortcut shows the bubble at the screen edge, and insertion uses the clipboard fallback.

## Shortcut

`Ctrl+Shift+Space` (`Cmd+Shift+Space` on macOS) starts or stops recording. When the bubble is visible, it acts like clicking the bubble. Without text-field detection, the shortcut shows the bubble at the screen edge so it can still be used.

## Speech and microphone

The app uses a small English speech model (about 27 MB) that runs on your device. It downloads once and is cached. The first time you press record, a small **Use the microphone?** prompt asks for microphone permission. On macOS the system prompt appears; on Android, Android asks for microphone permission.

On Android, the app and the bubble record the microphone with Android's own recorder, not the WebView audio path. OpenWisper trims silence at the start and end, raises quiet speech, and normalizes the volume before it sends the audio to the speech model. If the recording has no sound, the app shows a message about silence so you can check the microphone.

### Groq speech

Groq speech is optional. It uses your own free API key from <https://console.groq.com/keys>.

1. Open OpenWisper settings and tap **Make a free account**. The Make a Groq account screen opens.
2. Tap **Open Groq console**. Sign in with Google, GitHub or email, open API Keys and press Create API Key.
3. Press Copy. The key starts with `gsk_` and shows only once.
4. Go back to OpenWisper, paste the key in the field on the Make a Groq account screen, and tap **Save key**.
5. OpenWisper checks the key with Groq and shows **Groq accepted this key** when it works.

You can also open <https://console.groq.com/keys> in a browser and paste the key in the Groq speech field in Settings.

### Speech language

Use the **Language** list in Settings or in the bubble settings sheet. **Auto detect** lets the speech model find the language. Choose a language when you want one language only. Groq uses the language you choose. The small local Quick model is English only, so other languages use the local Global model that runs on the device.

When a key is saved, each recording goes to Groq with your key and the text comes back in a second. Pick **Whisper Large v3** or **Whisper v3 Turbo** as the speech engine. The app tries your pick first, then the other model.

### Dictation modes, spellings and AI chat

These settings came from the Wispr project the user shared, adapted to the OpenWisper bubble. The keyboard from Wispr is not copied.

- **Write** keeps the words you spoke with basic punctuation. With a Groq key it also asks the text model to tidy basic punctuation only.
- **Polish** cleans filler words, fixes and punctuation. With a Groq key it uses the selected text model. Without a key it falls back to the local clean rules.
- **Translate** translates what you said into the **Translate to** language. It needs a Groq key. Hinglish and Hindi are in the list.
- **Speech engine** picks Whisper Large v3 or Whisper v3 Turbo on Groq. **Polish and translate model** and **AI chat model** pick from the Groq free models. If a pick is not live on your key, the app tries the other free models in turn. **Refresh live Groq models** asks Groq for the current list.
- **Spellings** accepts one rule per line as `heard = correct`, for example `ssblity = accessibility`. Rules apply to every dictation in every mode.
- **AI chat** uses the chat model and your Groq key. Answers use plain text and can be copied.
- Groq modes fall back to the local clean rules when Groq has a temporary problem. An auth error asks you to check the key. On Android, the app and the bubble share the same key. If you remove the key, speech goes back to the local small model on your device. Groq has a free daily limit. If you reach the limit, OpenWisper shows a message. You can then try again later or remove the key to use the local model.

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

The APK is written to `release/OpenWisper-for-Android.apk`. This is the only Android file on the release page. The Android app has the settings, AI chat and clipboard window and the microphone button. Tap **Show floating bubble** to show the bubble over other apps. Tap **Turn on text field detection** to make the bubble follow the open text field, hide when the field closes, and type dictation into the field. Tap the gear on the bubble for its settings, drag it to move it, and tap it to talk. The bubble starts again when you open the app, and after a phone restart if you left it on.

The APK has app version 1.8.4 and Android version code 23. Android builds use the debug key in `android/openwisper-debug.keystore`, so a new APK installs over an older copy. The key is public and is not a secret. To use Groq speech in the app and the bubble, paste your own free Groq API key in the app settings and tap **Save key**.

### iPhone and iPad app

The `ios/` folder holds the Capacitor iOS project. The iPhone and iPad app has the same changes as the Android app, except the floating bubble and text field typing, which Apple does not allow. It records with its own microphone recorder (16 kHz mono PCM), trims silence and evens the level like the Android app, copies text with the iOS clipboard, and saves settings and clipboard history on the device. Build the web files and sync them with:

```bash
npm run ios:sync
```

Then open `ios/App/App.xcodeproj` in Xcode on a Mac. Set your team for signing and run on an iPhone or iPad. The release workflow builds an unsigned `.ipa` on a macOS runner and adds it to the release as `OpenWisper-for-Apple.ipa`.

## Permissions for auto-paste

- Windows: no extra step. It uses PowerShell.
- macOS: allow OpenWisper in System Settings > Privacy & Security > Accessibility. Allow microphone access when asked.
- Linux: install `xdotool` on X11 or `wtype` on Wayland.
- If the shortcut does not respond, use **Dictate now** in the tray menu.

## Known limits

- Text insertion needs the original X11 window. On Wayland or when the window is closed, approved text goes to the clipboard with a notice.
- On Android, updates install from the GitHub APK after you turn on **Let app install other apps**. iPhone and iPad updates come from the App Store. Desktop updates open the release page.
- The Windows and macOS builds are not code-signed yet, so the system may show a warning on first start.
- The floating bubble is not in the browser page. On Android it needs permission to display over other apps.
- The browser and Android app copy text straight to the clipboard after Stop; they cannot insert text into other apps. On Android, paste it in your app.
- The Apple `.ipa` is not signed. Sign it with your Apple ID before you install it. The floating bubble is not available on iPhone and iPad because Apple does not allow apps to draw over other apps.
- Some Android phones stop overlay bubbles when you close an app. OpenWisper asks for background use. Allow background use and battery use without limits in your phone settings to keep the bubble on.
- The Android bubble downloads the local speech model once for itself (about 27 MB) when no Groq key is saved.
- Groq speech needs internet and a Groq API key. When a key is saved, Groq receives the audio for transcription. Groq has a free daily limit. Polish and translate with Groq, live model refresh and AI chat also need the key and internet.
- Text field detection on Android needs the Accessibility service turned on for OpenWisper. Without it, the bubble stays hidden. Some apps do not report their text fields to Accessibility; in those apps the bubble stays hidden.
- Parts of the modes, settings and prompts are adapted from Wispr (Apache-2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The Wispr keyboard, its encrypted audio history retry and its payment-app auto-pause were not copied.

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for what was tested and what was not.

License: MIT.
