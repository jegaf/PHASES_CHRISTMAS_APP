@echo off
rem ==================================================================
rem  PHASES CHRISTMAS APP - Android APK build
rem  Output: ..\dist\PHASES_CHRISTMAS_APP-2.2.0-android.apk
rem
rem  Needs (all in %LOCALAPPDATA%\PHASES-android-tools unless set):
rem    JDK 21            jdk\jdk-21*            (or JAVA_HOME)
rem    Android SDK       sdk\                   (platform 36, build-tools 35)
rem    Python 3.13       py313pkg\tools\python.exe  (or PHASES_BUILD_PYTHON,
rem                      or "py -3.13") - the card engine inside the APK runs
rem                      Python 3.13; Chaquopy needs the same version here.
rem    Node.js 22+
rem ==================================================================
setlocal
cd /d "%~dp0"
set "TOOLS=%LOCALAPPDATA%\PHASES-android-tools"

if not defined JAVA_HOME for /d %%J in ("%TOOLS%\jdk\jdk-21*") do set "JAVA_HOME=%%~fJ"
if not exist "%JAVA_HOME%\bin\java.exe" ( echo [ERROR] JDK 21 not found. & goto :fail )
set "PATH=%JAVA_HOME%\bin;%PATH%"
if not exist "%TOOLS%\sdk\platforms" ( echo [ERROR] Android SDK not found in %TOOLS%\sdk. & goto :fail )
if not defined PHASES_BUILD_PYTHON if exist "%TOOLS%\py313pkg\tools\python.exe" set "PHASES_BUILD_PYTHON=%TOOLS%\py313pkg\tools\python.exe"
if not defined PHASES_BUILD_PYTHON (
    py -3.13 --version >nul 2>nul || ( echo [ERROR] Python 3.13 not found. See the comment at the top of this file. & goto :fail )
)
> android\local.properties echo sdk.dir=%TOOLS:\=\\%\\sdk

echo [1/4] Installing npm packages...
if not exist node_modules\@capacitor\core call npm install || goto :fail

echo [2/4] Preparing the app files from ..\renderer, ..\shared, ..\main and ..\engine...
call node build-web.js || goto :fail
call npx cap sync android || goto :fail

echo [3/4] Building the APK (Gradle + Chaquopy)...
pushd android
call .\gradlew.bat assembleDebug --no-daemon || ( popd & goto :fail )
popd

echo [4/4] Copying the APK to ..\dist ...
if not exist ..\dist mkdir ..\dist
copy /y android\app\build\outputs\apk\debug\app-debug.apk ..\dist\PHASES_CHRISTMAS_APP-2.2.0-android.apk >nul || goto :fail
echo.
echo BUILD OK:  dist\PHASES_CHRISTMAS_APP-2.2.0-android.apk
endlocal & exit /b 0

:fail
echo.
echo Android build FAILED - see the messages above.
endlocal & exit /b 1
