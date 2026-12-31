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

## Version 1.7.2

- Release v1.7.1 asset cleanup through the GitHub API:
  - Deleted the duplicate asset `OpenWisper.for.Android.apk` (asset id 978805615).
  - Renamed `OpenWisper.apk` to `OpenWisper-for-Android.apk` (asset id 978805614; SHA-256 still `59f4f52731d25186041e83ee84c90ea0fefd9907b13bb82fe12918fd93c3bf92`).
  - Renamed `OpenWisper.for.Apple.ipa` to `OpenWisper-for-Apple.ipa` (asset id 978826274).
  - The v1.7.1 release now lists one Android APK and one Apple IPA.
- Version bumped to 1.7.2 in `package.json`, `src/lib/updates.ts`, Android versionName 1.7.2 / versionCode 10, iOS MARKETING_VERSION 1.7.2 / CURRENT_PROJECT_VERSION 10, and the release workflow default tag.
- Release workflow and `scripts/build-apk.cjs` now write and upload one Android file named `OpenWisper-for-Android.apk` and one Apple file named `OpenWisper-for-Apple.ipa`.
- Android text field detection:
  - Added `FieldWatchService` (AccessibilityService) with `res/xml/accessibility_config.xml`. It reports a focused editable field or an input-method keyboard window, ignores password fields, and notifies `BubbleService`.
  - `BubbleService` now removes its overlay view from the window manager when the view is the idle bubble, text field detection is on, and no field is focused. It adds the view back when a field or keyboard opens, or while recording or a panel is open. Without the Accessibility permission, the bubble behaves as before and stays visible.
  - The app settings add a Turn on text field detection button that opens Android Accessibility settings, and the bubble state includes `fieldWatch`.
- Wispr feature port (Apache-2.0, see `THIRD_PARTY_NOTICES.md`):
  - Added `src/lib/wispr.ts` with modes Write / Polish / Translate, 23 target languages including Hinglish, a 34-language speech list remains, Hindi script toggle, custom spellings as `heard = correct`, Groq speech model pick, text model and chat model picks with fallback order, live model refresh, and the AI chat assistant.
  - Wired the new settings into `SettingsPanel`, Electron `main.cjs`, Android `OverlayStore`, `androidBridge`, `Overlay` and `QuickRecorder`. Polish and translate with a Groq key use Groq chat completions; polish without a key falls back to the local clean rules; translate without a key shows an error instead of sending untranslated text.
  - Added an AI chat card to the app window with a Copy reply button.
  - The Wispr keyboard, encrypted audio history retry, payment-app auto-pause, dark mode and the in-app updater were not copied.
- Build: `npm run build` exit 0 at version 1.7.2. `node --check electron/main.cjs` exit 0.
- Browser tests with mocked Groq and a desktop/Android mock bridge on the dev server:
  - Main page shows the Write / Polish / Translate buttons. Translate shows the Translate to list with 23 options. Selecting Hinglish and entering `ssblity = accessibility` stored `mode: translate`, `targetLanguage: hinglish` and the spellings in local storage.
  - `applySpellings` changed `check ssblity and notication` to `check accessibility and notification`.
  - AI chat sent the question with the selected model and showed the mocked reply. The Copy reply button changed to Copied. No console errors.
  - `shapeTranscript` tried `qwen/qwen3.8-27b`, got a mocked 404, then tried `openai/gpt-oss-120b` and returned the mocked text. The translate prompt asked for natural Hinglish. Polish without a key returned `Hello accessibility.`. Translate without a key returned `Translate needs a Groq API key. Add one in Settings or switch to Polish.`. Write without a key returned `hello world`.
- Local Android APK: `release/OpenWisper-for-Android.apk`, 14,946,453 bytes, SHA-256 `6cd0e7a3ef14f3710de92238c5670a8660884e13b71565a7cd71729476abfbb2`, versionName 1.7.2, versionCode 10. The manifest declares `FieldWatchService` with `BIND_ACCESSIBILITY_SERVICE`, `res/xml/accessibility_config.xml` is packed, `FieldWatchService` is in the dex, and the built JS contains the new settings text.
- Not tested: the on-device hide/show behavior of the Accessibility watcher on a real Android phone, enabling the Accessibility service, the bubble re-showing when a field opens, a real Groq key and real Groq text/chat replies (only mocked replies were used), and the iOS/macOS build for this version (built by the release workflow only).
- Release v1.7.2 (run 52995377101, attempt 2: the first attempt had the macOS desktop job cancelled while queued; the rerun of only the failed job succeeded). All jobs passed: Linux, Windows, Android, macOS desktop and iOS.
  - Assets present: `OpenWisper-for-Android.apk` (14,946,445 bytes, SHA-256 `097e33efdab8ff98a4d6a53ca4c70ac602d31c266a3e15d6c2b8e8e46035e137`), `OpenWisper-for-Apple.ipa` (8,666,275 bytes, SHA-256 `90f06711429251e28212ae7f3838f9c8cdf6169d322a37b13c3ec24fb35b5fa1`), `OpenWisper-1.7.2.AppImage` (134,178,774 bytes), `open-wisper_1.7.2_amd64.deb` (107,462,596 bytes), `OpenWisper.Setup.1.7.2.exe` (126,731,520 bytes), `OpenWisper-1.7.2-arm64.dmg` (128,906,692 bytes) and `OpenWisper-1.7.2-arm64-mac.zip` (125,034,901 bytes). There is exactly one Android file and one Apple file on the release.
  - Downloaded release APK: manifest versionName 1.7.2, versionCode 10, `FieldWatchService` declared once, built page JS contains the Dictation mode text. The APK hash matched the release digest.
  - Downloaded release IPA: archive holds `Payload/OpenWisper.app`; Info.plist has bundle id `app.openwisper.mobile`, version 1.7.2, build 10 and `NSMicrophoneUsageDescription`. It has no `_CodeSignature` folder, so it is unsigned. The IPA and the desktop installers were not installed or opened here.
- Not tested on a real Android phone: enabling the Accessibility service, the bubble disappearing when no field is open, the bubble coming back when a field or keyboard opens, and recording from the hidden-then-shown bubble.

## Version 1.7.3

- Root cause of the Android text problem: the bubble never typed into another app. `androidBridge.ts` mapped `insertText` to `copyText`, and `Overlay.tsx` had Android-only copy branches. The Android bubble only copied the text to the clipboard.
- Android text insertion now follows Wispr's `Inserter` (Apache-2.0, see `THIRD_PARTY_NOTICES.md`):
  - `FieldWatchService` looks for the focused editable field in another app: `findFocus(FOCUS_INPUT)`, then the root of every app window except input-method and accessibility-overlay windows. It skips our package and password fields.
  - `BubbleService.BubbleBridge.insertText` calls `FieldWatchService.insertTextBlocking`. The service remembers the target when recording starts, focuses the field if needed, places the cursor at the end of a selection, adds a space when needed, copies the text and sends `ACTION_PASTE`, then checks the field text at 160, 320 and 650 ms. Plain Android text fields may use `ACTION_SET_TEXT` only when the full old text was read twice the same way and the old text is kept; if the field shrinks, the old text is put back. Other apps get the clipboard fallback with a message. After a good paste the previous clipboard is restored when Android allows reading it.
  - `androidBridge.ts` now calls the native `insertText` and parses the JSON result `{ok, inserted, copied, message}`; `Overlay.tsx` sends every Android dictation through `insertText` and shows Inserted, or the fallback box with the native message.
- Text field detection is stricter:
  - The bubble now follows the focused editable field itself, not the keyboard window. It hides when the focused field goes away. Password fields are ignored.
  - `FieldWatchService` checks again 600 ms after the last event, so a missed event cannot leave the bubble on screen. `accessibility_config.xml` adds `typeWindowContentChanged`, `flagReportViewIds` and keeps `flagRetrieveInteractiveWindows`.
  - `BubbleService.onFieldState` updates only when the state changes. `OpenWisperBridge.openAccessibilitySettings` opens the OpenWisper service details page directly on Android 8+ and falls back to the Accessibility list.
  - The settings notes now say that text field detection lets the bubble type into the field.
- Version bumped to 1.7.3 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.3 / versionCode 11, iOS MARKETING_VERSION 1.7.3 / CURRENT_PROJECT_VERSION 11, and the release workflow default tag.
- Checks:
  - `npm run build` exit 0 at version 1.7.3, `npx cap sync android` exit 0, `npm run android:apk` exit 0.
  - Local APK `release/OpenWisper-for-Android.apk`: 14,953,041 bytes, SHA-256 `15ca415c26f80db117b94f58de2cfd4cde31003c5a5b47846dfad830e828b754`, versionName 1.7.3, versionCode 11. Manifest declares `FieldWatchService` with `BIND_ACCESSIBILITY_SERVICE`; `res/xml/accessibility_config.xml` is packed; the dex has `ACTION_PASTE`; built JS has `insertText` and the new settings text.
  - Browser test on the dev server with a mocked Android bridge and mocked Groq replies: tapping the bubble, recording a test tone, pressing Stop sent the polished text `Hello field.` to native `insertText`, `copyText` was not called, and the bubble bar showed Inserted.
- Not tested on a real Android phone: enabling Accessibility, the bubble hiding when the text field closes, the bubble coming back when a text field opens, focus and cursor placement in real apps, paste in different apps (browser, chat, notes, docs), and the clipboard restore on Android 10 and newer. Real Groq replies and the iOS/macOS build for this version were not tested here either.
- Release v1.7.3 (run 53013485075): all jobs passed: Linux, Windows, Android, iOS and macOS desktop (the macOS job waited in the queue, then passed).
  - Assets present: `OpenWisper-for-Android.apk` (14,953,049 bytes, SHA-256 `fc9fc949062ca0ad74cd413a9aa575451e1c1f943d2d645164b3eb2cf60ba3cb`), `OpenWisper-for-Apple.ipa` (8,666,309 bytes, SHA-256 `b98429a34e7132d6cb580cc74c4dceb7796007eed5de878cca7955815607e017`), `OpenWisper-1.7.3.AppImage` (134,178,179 bytes), `open-wisper_1.7.3_amd64.deb` (107,662,236 bytes), `OpenWisper.Setup.1.7.3.exe` (126,731,237 bytes), `OpenWisper-1.7.3-arm64.dmg` (128,906,431 bytes) and `OpenWisper-1.7.3-arm64-mac.zip` (125,034,767 bytes). There is one Android file and one Apple file on the release.
  - Downloaded release APK: versionName 1.7.3, versionCode 11, dex has `ACTION_PASTE`, built `androidBridge` JS has `insertText`, built settings page JS has the text field detection text. The APK hash matched the release digest.
  - Downloaded release IPA: archive holds `Payload/OpenWisper.app`, Info.plist has version 1.7.3 and it has no `_CodeSignature` folder, so it is unsigned.
  - The release APK was not installed or run on a phone here.

## Version 1.7.4

- Follow-up for the report that Chrome, Google search and other browser fields still got no text.
- Field detection and target search are wider:
  - `FieldWatchService.editable` now accepts nodes that say editable, nodes whose class is an EditText or TextInput type, and focused nodes with a text input type that offer `ACTION_SET_TEXT` or `ACTION_PASTE`. A missing package name no longer rejects a node.
  - `focusedEditable` checks `findFocus(FOCUS_INPUT)`, then the input focus in every app window, then scans each app window tree for a focused editable node (budget 240 nodes, depth 14). It still skips the keyboard, accessibility-overlay windows, our own package and password fields.
  - `accessibility_config.xml` adds `flagIncludeNotImportantViews`.
- Insertion has more fallbacks for browser and search fields:
  - When the field is not focused, the service sends `ACTION_FOCUS` and `ACTION_CLICK` and waits 280 ms before the paste.
  - Verification now checks at 130, 280, 520 and 900 ms. If the paste did not arrive, `trySetText` puts the old text plus the new text into the field directly. It is allowed for plain fields, empty fields outside rich editors, and single-line browser or search app fields (`BROWSER_APPS` matches Chrome, Chromium, Google search app, Firefox, Opera, Brave, Edge, Samsung Internet, DuckDuckGo and Yandex). It re-reads the field before writing, checks that the old text is kept and the new text arrived, and puts the old text back if the check fails. Rich notes and docs apps still never get `ACTION_SET_TEXT`.
  - Insertion timeout raised from 5 s to 9 s; on timeout the text is copied with a clear message.
- Permission help:
  - The bubble fallback box now shows a **Turn on text field detection** button when the accessibility service is off. It opens the OpenWisper accessibility page and closes the box.
  - The app settings add an **Open app info** button and a note about Android 13+ Restricted setting (App info, three dots, Allow restricted settings).
- Version bumped to 1.7.4 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.4 / versionCode 12, iOS MARKETING_VERSION 1.7.4 / CURRENT_PROJECT_VERSION 12, and the release workflow default tag.
- Checks:
  - `npm run build` exit 0 at version 1.7.4, `npx cap sync android` exit 0, `npm run android:apk` exit 0.
  - Local APK `release/OpenWisper-for-Android.apk`: 14,954,869 bytes, SHA-256 `3c5bdf927be2653842997a89e2a5eb4da14c35ddefeb81a486deecd7968bd3a0`, versionName 1.7.4, versionCode 12. Dex has `BROWSER_APPS` and `insertTextBlocking`; built studio JS has the Restricted setting note; built overlay JS has the Turn on text field detection button.
  - Browser test on the dev server with a mocked Android bridge (insertText returns copied, needsPermission true) and mocked Groq replies: recording sent `Hello Chrome.` to native insertText, the fallback box showed the copy message and the Turn on text field detection button, and tapping that button called `openFieldWatcherSettings` once and closed the box.
- Not tested on a real Android phone: Chrome address bar, Chrome web search box, Google search app and other browsers. The new window scan and direct-set fallback were not run on a device here. Enabling Accessibility, the bubble hiding when the field closes, and reopening the bubble were not tested on a device either.
- Release v1.7.4 (run 53018752100): all six jobs passed (Linux, Windows, Android, iOS, macOS desktop).
  - Assets present: `OpenWisper-for-Android.apk` (14,954,865 bytes, SHA-256 `60f1401c2186356d87d1a9ab339db4e310cd09c3e1ad49f37d46c11c18bdac5d`), `OpenWisper-for-Apple.ipa` (8,666,578 bytes, SHA-256 `1a915016e77300ec55e85db2da27ff3f852b72798f33b1330cbc5b7ca413ef6c`), `OpenWisper-1.7.4.AppImage` (134,178,415 bytes), `open-wisper_1.7.4_amd64.deb` (107,310,192 bytes), `OpenWisper.Setup.1.7.4.exe` (126,735,232 bytes), `OpenWisper-1.7.4-arm64.dmg` (128,906,331 bytes) and `OpenWisper-1.7.4-arm64-mac.zip` (125,033,761 bytes). There is one Android file and one Apple file on the release.
  - Downloaded release APK: versionName 1.7.4, versionCode 12, built overlay JS has the Turn on text field detection button and built studio JS has the Restricted setting note. The APK hash matched the release digest.
  - Downloaded release IPA: archive holds `Payload/OpenWisper.app`, Info.plist has version 1.7.4, no `_CodeSignature` folder (unsigned).
  - The release APK was not installed or run on a phone here.

## Version 1.7.5

- Bubble visibility now matches Wispr Flow:
  - `FieldWatchService.evaluateNow` shows the bubble only when the phone keyboard window is on screen, the app in front is not OpenWisper, and the focused field is not a password or phone/number field. If the keyboard is open but the app's field cannot be read (for example some browser pages), the bubble still shows above the keyboard.
  - `isKeyboardVisible` checks the bounds of every input-method window. `isOwnAppActive` checks the active window package. `isNumeric` checks the number and phone input classes. The focused-field check also returns password fields (`focusedNode(true)`) so they can block the bubble without being used as an insert target.
  - `BubbleService.shouldShowOverlay` now hides the idle bubble unless text field detection is on and the watcher says to show. While text field detection is off, the bubble stays hidden instead of floating over all apps. Recording, processing and open panels still show the bubble.
  - The settings note says the bubble shows only while the keyboard is open for a text field, like Wispr Flow.
- Version bumped to 1.7.5 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.5 / versionCode 13, iOS MARKETING_VERSION 1.7.5 / CURRENT_PROJECT_VERSION 13, and the release workflow default tag.
- Checks:
  - `npm run build` exit 0 at version 1.7.5, `npx cap sync android` exit 0, `npm run android:apk` exit 0.
  - Local APK `release/OpenWisper-for-Android.apk`: 14,955,389 bytes, SHA-256 `78f69dcf579f75d40b00c92cc6230e563bbea9da301836eed2756362bedcb8b7`, versionName 1.7.5, versionCode 13. Dex has `isKeyboardVisible` and `isOwnAppActive`; built studio JS has the new visibility note.
- Not tested on a real Android phone: bubble hiding when the keyboard closes, bubble showing above the keyboard for Chrome and Google search, staying hidden over password and number fields, and staying hidden inside OpenWisper. The keyboard-window rule was not run on a device here.
- Release v1.7.5: all jobs passed (Linux, Windows, Android, iOS, macOS desktop). Assets present: `OpenWisper-for-Android.apk` (14,955,381 bytes, SHA-256 `81d1916db96c718c35e15fd5b738236f7100c40e411ba00b7ac16e7affa860cb`), `OpenWisper-for-Apple.ipa`, `OpenWisper-1.7.5.AppImage`, `open-wisper_1.7.5_amd64.deb`, `OpenWisper.Setup.1.7.5.exe`, `OpenWisper-1.7.5-arm64.dmg` and `OpenWisper-1.7.5-arm64-mac.zip`. One Android file and one Apple file are on the release.
  - Downloaded release APK: versionName 1.7.5, versionCode 13, built studio JS has the keyboard visibility note. The APK hash matched the release digest. The APK was not installed or run on a phone here.

## Version 1.7.6

- Bubble visibility is stricter, like Wispr Flow:
  - `FieldWatchService.evaluateNow` now also needs a focused editable text field (`hasField`). If the keyboard is open but no text field has focus (a screen with a sticky or leftover keyboard, or a focused non-text control), the bubble stays hidden and is removed from the screen.
  - The rest of the v1.7.5 rule is unchanged: the keyboard must be visible, the field must not be a password or number/phone field, and the app in front must not be OpenWisper. Recording, processing and open panels still show the bubble.
  - The settings note now says the bubble disappears when no text field has focus or the keyboard closes.
- Version bumped to 1.7.6 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.6 / versionCode 14, iOS MARKETING_VERSION 1.7.6 / CURRENT_PROJECT_VERSION 14, and the release workflow default tag.
- Not tested on a real Android phone: the bubble hiding on a screen with a keyboard but no text field, and all other on-device visibility and typing behaviour.
- Release v1.7.6: all jobs passed (Linux, Windows, Android, iOS, macOS desktop). Assets present: `OpenWisper-for-Android.apk` (14,955,405 bytes, SHA-256 `00a97a00f3ddb6d7b8bbf0e17ada1e39db3d78762e2818a35116433f53eb7c5c`), `OpenWisper-for-Apple.ipa`, `OpenWisper-1.7.6.AppImage`, `open-wisper_1.7.6_amd64.deb`, `OpenWisper.Setup.1.7.6.exe`, `OpenWisper-1.7.6-arm64.dmg` and `OpenWisper-1.7.6-arm64-mac.zip`. One Android file and one Apple file are on the release.
  - Downloaded release APK: versionName 1.7.6, versionCode 14, built studio JS has the new visibility note. The APK was not installed or run on a phone here.

## Version 1.7.7

- All Android app features that Apple allows are now also in the iPhone and iPad app:
  - Added `OpenWisperNativePlugin.swift`, a Capacitor plugin registered in `CapacitorView.swift`. It adds a native settings and clipboard store (UserDefaults), the iOS clipboard (`UIPasteboard`), external link opening in Safari, and the microphone permission request. The iPhone and iPad app uses the same settings, dictation modes, languages, Groq key, AI chat and clipboard history as the Android app.
  - Added a native microphone recorder on iOS (`AVAudioRecorder`, 16 kHz mono 16-bit PCM as a WAV file, live meter level events). The shared JavaScript trims silence and evens the level, as on Android. Stopping the recorder returns the PCM samples to the shared transcription code.
  - `androidBridge.ts` now also installs the native bridge on iOS and maps the Capacitor plugin to the same `window.localflowDesktop` shape. `pcmRecorder.ts`, `QuickRecorder.tsx` and `Overlay.tsx` await the native recorder start and stop so both Android and iOS work.
  - The bubble size and opacity sliders are hidden on iOS because Apple does not allow a floating bubble over other apps or typing into other apps. The floating bubble and its text field typing stay Android and desktop only.
- Version bumped to 1.7.7 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.7 / versionCode 15, iOS MARKETING_VERSION 1.7.7 / CURRENT_PROJECT_VERSION 15, and the release workflow default tag.
- Checks:
  - `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.7.7. `npx cap sync ios`: exit 0 and copied the web files to `ios/App/App/public`.
  - Local `ios/App/App.xcodeproj/project.pbxproj` now lists `OpenWisperNativePlugin.swift` in the App group and Sources build phase.
  - Release v1.7.7 (run 53049161826, commit `8cc25ab`): all jobs passed (Linux, Windows, Android, iOS, macOS desktop). The macOS runner compiled the new Swift plugin and built the IPA.
  - Assets present: `OpenWisper-for-Android.apk` (14,956,189 bytes, SHA-256 `bd9ed36c01c5db5f7a4cb23e1ff1f274b567c67a2e30845b9367e789376e57e1`), `OpenWisper-for-Apple.ipa` (8,700,275 bytes, SHA-256 `58adfe653fcb95d0107b10b78b285f89fae5bf0429a95c46024cd351c3ed50a8`), `OpenWisper-1.7.7.AppImage`, `open-wisper_1.7.7_amd64.deb`, `OpenWisper.Setup.1.7.7.exe`, `OpenWisper-1.7.7-arm64.dmg` and `OpenWisper-1.7.7-arm64-mac.zip`. One Android file and one Apple file are on the release.
  - Downloaded release APK: versionName 1.7.7, versionCode 15. The APK hash matched the release digest.
  - Downloaded release IPA: `Info.plist` has bundle id `app.openwisper.mobile`, version 1.7.7, build 15 and `NSMicrophoneUsageDescription`. The app binary contains `OpenWisperNativePlugin`, `OpenWisperNative`, `AVAudioRecorder` and `requestRecordPermission`. The packed web files contain the iOS bridge code (`Paste it into your text field`). The archive has no `_CodeSignature` folder, so it is unsigned.
- Not tested here: the IPA was not installed or opened on an iPhone or iPad. The native recorder, permission prompt, clipboard copy, link opening and settings storage on a real Apple device were not run. The release APK was not installed or run on a phone.


## Version 1.7.8

- Version bumped to 1.7.8 in `package.json`, `package-lock.json`, `src/lib/updates.ts`, Android versionName 1.7.8 / versionCode 16, iOS MARKETING_VERSION 1.7.8 / CURRENT_PROJECT_VERSION 16, and the release workflow default tag.
- Android bubble visibility fix (Android only; Apple app is unchanged for this):
  - `FieldWatchService` now hides the bubble when no editable field has focus, when the keyboard closes, over password and number fields, and inside the OpenWisper app. It keeps the bubble visible while recording or while a settings panel is open.
  - The bubble is removed from the window manager entirely when hidden, not just made transparent.
- Settings split into Simple and Professional tabs in `SettingsPanel.tsx`. The Hindi script toggle was removed from the settings UI and README.
- Checks:
  - `npm run build` (`tsc --noEmit && vite build`): exit 0 at version 1.7.8.
  - `npx cap sync ios`: exit 0 and copied the web files to `ios/App/App/public`.
  - Local Android build: `cd android && ./gradlew assembleDebug` exit 0, APK `app-debug.apk` (11,052,578 bytes).
  - Release v1.7.8 (run 53055919650): all jobs passed (Linux, Windows, macOS desktop, Android, iOS).
  - Assets present: `OpenWisper-for-Android.apk` (14,956,349 bytes), `OpenWisper-for-Apple.ipa` (8,700,270 bytes), `OpenWisper-1.7.8.AppImage`, `open-wisper_1.7.8_amd64.deb`, `OpenWisper.Setup.1.7.8.exe`, `OpenWisper-1.7.8-arm64.dmg`, `OpenWisper-1.7.8-arm64-mac.zip`. One Android file and one Apple file are on the release.
  - Downloaded release APK: built from origin main with `android/app/build.gradle` versionName 1.7.8 / versionCode 16.
  - Downloaded release IPA: archive holds `Payload/OpenWisper.app` with `Info.plist` bundle id `app.openwisper.mobile`, version 1.7.8, build 16 and `NSMicrophoneUsageDescription`. The archive has no `_CodeSignature` folder, so it is unsigned.
- Not tested here: the bubble hide/show behavior on a real Android phone, the Simple/Professional settings tabs in a browser, and the IPA on a real Apple device.
