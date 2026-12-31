# Test report

Date: 31 December 2026

## Environment

- Linux cloud VM with no display server, no audio device and no AT-SPI bus.
- UI tests ran against the dev server page in the preview browser (Chromium). Some tests used a mock bridge (`window.localflowAndroid` filled with test data) and mocked `fetch` replies. This checks the layout, the data flow and the JavaScript bridge path. It does not check the Electron main process, the Android WebView, the Android overlay window, real speech models, real Android audio or the real Groq service.
- No Mac, no Xcode and no Apple device were available here. The iOS project was created with `npx cap add ios`; the unsigned IPA is built by the macOS runner in GitHub Actions.

## Passed

- `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.7.0.
- Browser page at version v1.7.0 (no mock bridge, real browser code paths):
  - Version shows v1.7.0. The Language list has 34 options and Auto detect is the default.
  - Choosing French stored `fr` in local storage and kept it selected after reload.
  - **Make a free account** opens the Make a Groq account screen with four steps: open the Groq console, make a free account, copy the key, paste it here. The screen shows a password field for the key, Save key and Back to settings.
  - **Open Groq console** called `window.open` with `https://console.groq.com/keys`.
  - Pasting a test key and pressing **Save key** with a mocked Groq 200 reply showed Groq accepted this key, saved the cleaned key and switched the main Groq speech value to On. **Remove key** cleared the key and showed Off (local model). **Back to settings** closed the screen.
  - Screenshot of the screen: `docs/screenshots/make-account.png`.
- App page at version v1.7.0 with the Android mock bridge and a mocked native recorder (1 s of 16-bit PCM):
  - Settings showed Language Spanish, Groq On and **Turn off OpenWisper**.
  - Pressing the microphone button started `startNativeRecording`; Stop called `stopNativeRecording`. The decoded PCM was trimmed, normalized and sent to a mocked Groq endpoint. The request body included `whisper-large-v3-turbo` and the `language` field with `es`. The review box showed `Hola mundo.`. Pressing Copy called the native `copyText` with the text.
  - Changing Language to German sent `setSettings` with `{\"language\":\"de\"}`.
  - Pressing **Turn off OpenWisper** called `turnOff` once.
- Overlay page at version v1.7.0 with the Android mock bridge (0.8 opacity, language French, mocked Groq):
  - The bubble computed style is 52 px by 52 px, `border-radius: 28%`, `box-shadow: none`, `backdrop-filter: none`, and the root has 0 padding. This gives a square with rounded corners and no outer box. The page sets `--bubble-opacity` to 1 on Android and the native window alpha holds the opacity.
  - Tapping the bubble started the native recorder, Stop sent the decoded PCM to the mocked Groq endpoint, and the request body included the `language` field with `fr`. The review box showed `Bonjour le monde.`.
  - Confirm on the Android path called `copyText` with the text and showed the success bar.
  - The bubble settings sheet showed Language French with 34 options. Choosing Spanish sent `setSettings` with `{\"language\":\"es\"}` only. **Turn off** called `turnOff` once.
  - The sheet still fits in the 372 by 404 size (desktop) and 372 by 404 dp (Android).
- Main process harness (Node, fake Electron, `shots/bubble-main-harness.cjs`): passed at version 1.7.0, including the larger settings sheet (404 px high), bubble window size, settings save, update check, history, insert target restore and Studio IPC.
- Local Android APK (`npm run android:apk`): `release/OpenWisper.apk`, 14,934,667 bytes, SHA-256 `3dbfce17cc502691483ce20d897e39ff7280ae76513bb6803a4b40067327c77b`. Manifest versionName 1.7.0, versionCode 8. The built overlay CSS has `border-radius:28%`, `box-shadow:none` and `backdrop-filter:none`.
- Release v1.7.0 (run 52988431278, attempt 1, commit 2ee7263949486a8defa7bf4519f7ec25cc1577be):
  - Android, Windows, Linux and macOS desktop jobs passed.
  - Assets uploaded: `OpenWisper.apk`, `OpenWisper.for.Android.apk` (the named copy for Android; GitHub stores asset names with dots), AppImage, deb, exe, dmg and zip.
  - Release APK: 14,934,647 bytes, SHA-256 `d195648e30437a4b3e4af54b94ffbeee6e5f86b95dba523ae7fec47f1215af44`. Manifest versionName 1.7.0, versionCode 8, targetSdkVersion 37, compileSdkVersion 37. The built overlay CSS has `border-radius:28%`, `box-shadow:none` and `backdrop-filter:none`. The page assets are the 1.7.0 build with the language list, the Groq account screen, the squircle bubble CSS and the native recorder bridge.
  - The APK uses the same debug signing certificate as v1.6.1, so it installs over older copies.
  - iOS job passed all steps: `npm ci`, build, `npx cap sync ios`, unsigned `xcodebuild` for `iphoneos`, pack the IPA and upload it to the release.
  - Release asset `OpenWisper.for.Apple.ipa`: 8,661,253 bytes, SHA-256 `698a13801605215fa84fea25c0b6253d5f0ddfd9d8560e36afaac6496e313e37`. The archive holds `Payload/OpenWisper.app` with the app binary, `public/index.html`, `Info.plist` with bundle id `app.openwisper.mobile`, version 1.7.0 and `NSMicrophoneUsageDescription`. It has no `_CodeSignature` folder, so it is unsigned.
  - GitHub stores asset names with dots in place of spaces: `OpenWisper.for.Android.apk` and `OpenWisper.for.Apple.ipa`.

## Not tested here

- A real Android phone or emulator: that the black square behind the bubble is gone on a phone, that the bubble shows as a rounded square, that the opacity slider changes the real window alpha, that the new transparent software layer and rounded outline clip work on the phone GPU and WebView, and that dragging, the gear, the settings sheet and Turn off work on a phone.
- Android `AudioRecord` in `NativeRecorder` on a real phone, real microphone input, and the local speech models on a phone.
- The new auto-insert path on Windows and macOS: a real open text file receiving the paste without the bubble taking focus. The code now skips the window target on Windows and macOS and sends the paste shortcut to the focused app, but this was only checked in the Node harness on Linux.
- A real Groq API key: key verification, WAV upload, transcription replies, rate limits and model fallback were tested only against mocked replies. The real `language` field from Groq was not checked against the live service.
- The local multilingual model with a selected language on real speech. The Quick model is English only, so other languages use the Global model.
- Real Electron launch, window placement, focus handoff, shortcuts and tray menu.
- The AppImage, deb, exe, dmg and zip installers were built by the workflow but not opened.
- The Apple app: the iOS project was not built with Xcode here. The IPA is unsigned. iPhone and iPad do not install an unsigned app without signing it with an Apple ID (Xcode, AltStore or Sideloadly). The iOS app has no floating bubble because Apple does not allow apps to draw over other apps. The iOS microphone capture in WKWebView was not tested.
- Real AT-SPI detection, xdotool focus restore and paste into other apps on Linux.
- The account screen on a real desktop Electron window or Android WebView; only the browser page was tested. The Groq console page was not opened live; only the URL call was checked.

## Known limits

- Groq speech needs internet and a Groq API key. When a key is saved, Groq receives the audio for transcription. Groq has a free daily limit.
- Without a Groq key, the local small speech model (about 27 MB) downloads once and runs on the device.
- The Android app copies text to the clipboard. It cannot type into other apps.
- The floating bubble is on the desktop app and the Android app only. It is not on the browser page or the Apple app.
- The Apple `.ipa` is unsigned and needs your Apple ID signature before it installs on an iPhone or iPad.
- The update button and the auto-update check only read GitHub Releases and open the release page. They do not download or install updates.
- Every transcription is saved to the local clipboard history (up to 500), including declined ones.

## Version 1.7.1

- Build: `npm run build` exit 0 at version 1.7.1.
- Browser page and overlay at version 1.7.1 with desktop and Android mock bridges, mocked Groq and mocked native recorder PCM:
  - Desktop overlay: Stop sent the transcript to `insertText` with `Hello from the test.`. The phases were idle, listening, processing, success. No review box opened and the bar label showed Inserted.
  - Android overlay: Stop called `copyText` with `Copied straight away.`. The phases were idle, listening, processing, success. No review box opened.
  - Android app QuickRecorder: Stop called `copyText` with `Direct to clipboard.`, saved the same text in history, and closed the card. No review box opened.
  - Copper waveform during listening: all 540 drawn pixels were copper (red > green > blue). The canvas changed between two frames 250 ms apart (98 pixels changed). The screenshot was saved to `shots/copper-bar-171.png`.
- Local Android APK: `release/OpenWisper.apk`, 14,934,955 bytes, SHA-256 `70422e38173a23946ce57ae3c7c18a2bbd9e6ca0fc5b86cd7a39a298e0206d45`, versionName 1.7.1, versionCode 9.
- Release v1.7.1 (run 52991307139, attempt 1): the Android, Windows, Linux, macOS desktop and iOS jobs all passed.
  - Release APK: 14,934,931 bytes, SHA-256 `59f4f52731d25186041e83ee84c90ea0fefd9907b13bb82fe12918fd93c3bf92`, versionName 1.7.1, versionCode 9. The built overlay CSS has `border-radius:28%`, `box-shadow:none` and `--live:#e08a5a`; the page assets include the direct-insert path.
  - Assets present: `OpenWisper.apk`, `OpenWisper.for.Android.apk`, AppImage, deb, exe, dmg, mac zip and `OpenWisper.for.Apple.ipa` (8,661,469 bytes). The IPA was not opened or installed here.
- Not tested on a real device: direct insert into an open text file on Windows or macOS, the copper waveform with a real microphone, and the Android direct-to-clipboard path on a phone.
