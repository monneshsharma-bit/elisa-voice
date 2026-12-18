@echo off
title ELISA-VOICE 2.0 — Build Standalone Windows Software (.exe)
echo ===============================================================
echo   ELISA-VOICE 2.0 - Standalone Windows Software Builder
echo ===============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js 22+ is required to build the installer.
  echo Download from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

echo [1/4] Installing core dependencies...
call npm install
if %errorlevel% neq 0 (
  echo [ERROR] Root npm install failed.
  pause
  exit /b 1
)

echo [2/4] Building web interface and embedded backend server...
call npm run build
if %errorlevel% neq 0 (
  echo [ERROR] Web build failed.
  pause
  exit /b 1
)
call npm run build:server
if %errorlevel% neq 0 (
  echo [ERROR] Server bundle build failed.
  pause
  exit /b 1
)

echo [3/4] Installing Electron desktop packager...
pushd desktop
call npm install
if %errorlevel% neq 0 (
  popd
  echo [ERROR] Desktop npm install failed.
  pause
  exit /b 1
)

echo [4/4] Creating ELISA-VOICE 2.0 Setup Installer and Portable EXE...
call npm run dist:win
set BUILD_ERR=%errorlevel%
popd

if %BUILD_ERR% neq 0 (
  echo [ERROR] Windows installer build failed.
  pause
  exit /b 1
)

if exist ".env" (
  if not exist "%APPDATA%\elisa-voice-desktop" mkdir "%APPDATA%\elisa-voice-desktop"
  copy /Y ".env" "%APPDATA%\elisa-voice-desktop\.env" >nul 2>nul
)

echo.
echo ===============================================================
echo   SUCCESS! Share these files from the "release" folder:
echo   - ELISA-VOICE-2.0.0-Setup.exe    (Full Windows Installer)
echo   - ELISA-VOICE-2.0.0-Portable.exe (Single-file Portable App)
echo ===============================================================
start "" "release"
pause
