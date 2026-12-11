@echo off
rem ===================================================================
rem  Build PHASES CHRISTMAS APP (Windows x64)
rem  Needs: Node.js 20+ and Python 3.12+ (only on the build PC).
rem  Result: dist\PHASES_CHRISTMAS_APP.exe            (single portable file)
rem          dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64\  (folder version, fastest start)
rem          dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip
rem ===================================================================
setlocal
cd /d "%~dp0"

echo.
echo [1/6] Python environment for the Bingo Cards engine
if not exist engine\.venv\Scripts\python.exe (
  py -3 -m venv engine\.venv || python -m venv engine\.venv || goto :fail
)
engine\.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q -r engine\requirements-dev.txt || goto :fail

echo.
echo [2/6] Engine tests
pushd engine
set "PHASES_BINGO_DATA_DIR=%TEMP%\phases_bingo_build_test"
.venv\Scripts\python.exe -m unittest discover -s tests || (popd & goto :fail)
set "PHASES_BINGO_DATA_DIR="

echo.
echo [3/6] Freeze the engine (PyInstaller)
.venv\Scripts\python.exe -m PyInstaller --noconfirm --clean --log-level WARN phases_bingo_engine.spec || (popd & goto :fail)
popd

echo.
echo [4/6] Node packages
if not exist node_modules\electron call npm install || goto :fail

echo.
echo [5/6] Build the app (electron-builder)
rem Only the Windows outputs are replaced; other files in dist (e.g. the Android APK) are kept.
if exist dist\win-unpacked rmdir /s /q dist\win-unpacked
if exist "dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64" rmdir /s /q "dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64"
if exist "dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip" del /q "dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip"
if exist dist\PHASES_CHRISTMAS_APP.exe del /q dist\PHASES_CHRISTMAS_APP.exe
call npx electron-builder --win --x64 || goto :fail

echo.
echo [6/6] Folder version + zip
move dist\win-unpacked "dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64" >nul || goto :fail
powershell -NoProfile -Command "Compress-Archive -Path 'dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64' -DestinationPath 'dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip' -Force" || goto :fail

echo.
echo BUILD OK
echo   dist\PHASES_CHRISTMAS_APP.exe
echo   dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64\PHASES_CHRISTMAS_APP.exe
echo   dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64.zip
echo Test the built app with:  node tests\run_e2e.js --exe dist\PHASES_CHRISTMAS_APP.exe
exit /b 0

:fail
echo.
echo BUILD FAILED - see the messages above.
exit /b 1
