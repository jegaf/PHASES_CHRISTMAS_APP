@echo off
rem ==========================================================================
rem  PHASES CHRISTMAS APP - Windows installer (Setup.exe)
rem
rem  Makes:  dist\PHASES_CHRISTMAS_APP-2.2.0-Setup.exe
rem
rem  It packs the EXISTING folder build (dist\PHASES_CHRISTMAS_APP-2.2.0-win-x64)
rem  made by build.bat, so run build.bat first. The folder build, the portable
rem  .exe and the .zip are only read, never changed or deleted.
rem  Work files go to dist-installer\ (safe to delete afterwards).
rem
rem  Installer settings: package.json "build.nsis" and build\installer.nsh
rem ==========================================================================
setlocal
cd /d "%~dp0"
set "VER=2.2.0"
set "SRC=dist\PHASES_CHRISTMAS_APP-%VER%-win-x64"
set "WORK=dist-installer"
set "SETUP=PHASES_CHRISTMAS_APP-%VER%-Setup.exe"

if not exist "%SRC%\PHASES_CHRISTMAS_APP.exe" (
  echo Folder build not found: %SRC%
  echo Run build.bat first.
  exit /b 1
)
if not exist "%SRC%\resources\engine\phases_bingo_engine.exe" (
  echo Bingo engine missing from %SRC%\resources\engine - run build.bat again.
  exit /b 1
)

echo [1/3] Copying the folder build to %WORK%\app
if exist "%WORK%" rmdir /s /q "%WORK%"
robocopy "%SRC%" "%WORK%\app" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :fail
if exist "dist\sample_pdfs" robocopy "dist\sample_pdfs" "%WORK%\app\samples\sample_pdfs" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :fail
if exist "dist\sample_results" robocopy "dist\sample_results" "%WORK%\app\samples\sample_results" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :fail

echo [2/3] Building the installer
call npx electron-builder --win nsis --x64 --prepackaged "%WORK%\app" -c.directories.output="%WORK%\out" || goto :fail
if not exist "%WORK%\out\%SETUP%" goto :fail

echo [3/3] Copying the installer to dist\
copy /y "%WORK%\out\%SETUP%" "dist\%SETUP%" >nul || goto :fail

echo.
echo Done:  dist\%SETUP%
exit /b 0

:fail
echo.
echo Installer build FAILED.
exit /b 1
