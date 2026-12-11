# PHASES CHRISTMAS APP – Android version

The Android version is the same app as the Windows version. It is not a rewrite.

* **The same code.** The screens (`../renderer`), the Bingo rules and results (`../shared`), the media player, library and Bingo logic (`../main`) and the Python card engine (`../engine`) are reused unchanged.
* **Android-only parts.** Only file access, file pickers, the stage screen and the bridge to the engine have Android versions.
* **Identical results.** The same game data therefore gives identical results on Windows and Android.

## How it is built

| Part | Technology |
|---|---|
| App shell | Capacitor 8 (Android WebView) – `android/` |
| Main-process code | `../main/*.js` bundled with esbuild into `www/android/host.js` (`web-src/host.js` replaces Electron's `main.js`) |
| Card engine | Python 3.13 inside the APK via Chaquopy 17.2 (`web-src/android_bridge.py` + `../engine`), with reportlab 4.5.1, Pillow 11.0.0 and openpyxl 3.1.5 |
| Native helpers | `PhasesNativePlugin.java`: file picker, Download/PHASES, media import, crash-safe JSON files, external display |
| Stage on an external screen | `StagePresentation.java` (Android Presentation API) |

## Building the APK

```
android-app\build-apk.bat
```
Output: `..\dist\PHASES_CHRISTMAS_APP-2.2.0-android.apk` (debug-signed).

The build needs these tools in `%LOCALAPPDATA%\PHASES-android-tools`:
* JDK 21;
* the Android SDK (platform 36, build-tools 35);
* Python 3.13 (`py313pkg`).

It also needs Node.js 22+. Python 3.13 is needed because Chaquopy must use the same Python version as the one inside the APK.

## Testing on the PC

```
cd android-app
node build-web.js
..\node_modules\.bin\electron test-harness\main.js
```
The harness loads the Android web files with a stand-in for the Java plugin (real temporary files) and the real Python engine through `android_bridge.py`. It makes **25 checks**:
* start-up;
* media import, duplicate detection and playback;
* stage;
* live game;
* 400 cards, preview, logo and PDF to Download/PHASES;
* Save as;
* the Back button;
* restart;
* the 2.2 round results: PASSED with the independent check, PDF/Excel/CSV export, and a game file that gives identical results with the Windows code and when reopened on Android.

Not covered by the harness: real-device behaviour (Android file picker, external display, audio focus). Test those on the device.
