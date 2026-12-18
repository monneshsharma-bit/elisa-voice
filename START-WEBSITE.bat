@echo off
title ELISA-VOICE — Standalone Software Launcher
echo ===================================================
echo   ELISA-VOICE - One Platform. Unlimited Intelligence.
echo ===================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please install Node.js 22+ from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.txt" copy /y ".env.txt" ".env" >nul
)

set "NEEDS_KEY=0"
if not exist ".env" set "NEEDS_KEY=1"
if exist ".env" (
  findstr /C:"MY_GEMINI_API_KEY" ".env" >nul 2>nul
  if %errorlevel% equ 0 set "NEEDS_KEY=1"
)

if "%NEEDS_KEY%"=="1" (
  echo [Setup] Configure your Gemini API key for live AI responses:
  echo Get a key from: https://aistudio.google.com/apikey
  set "USER_GEMINI_KEY="
  set /p "USER_GEMINI_KEY=Paste your GEMINI_API_KEY here (or press Enter to skip): "
  if defined USER_GEMINI_KEY (
    >".env" echo GEMINI_API_KEY="%USER_GEMINI_KEY%"
    echo Saved GEMINI_API_KEY to .env.
  ) else (
    if not exist ".env" if exist ".env.example" copy /y ".env.example" ".env" >nul
    echo [Note] You can add GEMINI_API_KEY later inside the .env file in this folder.
  )
  echo.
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

if not exist "dist\index.html" (
  echo Building ELISA-VOICE web bundle...
  call npm run build
  if %errorlevel% neq 0 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

if not exist "dist-server\server.mjs" (
  echo Building ELISA-VOICE production server...
  call npm run build:server
  if %errorlevel% neq 0 (
    echo [ERROR] Server build failed.
    pause
    exit /b 1
  )
)

echo Starting ELISA-VOICE on http://localhost:3000 ...

set EDGE_PATH=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe
set EDGE_PATH_64=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe
set CHROME_PATH=%ProgramFiles%\Google\Chrome\Application\chrome.exe

if exist "%EDGE_PATH_64%" (
  start "" "%EDGE_PATH_64%" --app=http://localhost:3000
) else if exist "%EDGE_PATH%" (
  start "" "%EDGE_PATH%" --app=http://localhost:3000
) else if exist "%CHROME_PATH%" (
  start "" "%CHROME_PATH%" --app=http://localhost:3000
) else (
  start "" "http://localhost:3000"
)

call npm start
