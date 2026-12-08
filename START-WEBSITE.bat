@echo off
title ELISA-VOICE — Local Website Launcher
echo ===================================================
echo   ELISA-VOICE - One Platform. Unlimited Intelligence.
echo ===================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please install Node.js 22+ from https://nodejs.org/ and run this file again.
  echo.
  echo Or open the live hosted website directly in your browser:
  echo https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies for first-time setup...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Starting ELISA-VOICE website on http://localhost:3000 ...
start "" "http://localhost:3000"
call npm run dev
