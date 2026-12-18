@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
title ELISA-VOICE - Standalone Android APK Builder (.apk)
echo ===============================================================
echo   ELISA-VOICE - Standalone Android APK Builder (.apk)
echo ===============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required. Download from https://nodejs.org/
  goto :fail_pause
)

set "TOOLS_ROOT=%LOCALAPPDATA%\elisa-android-tools"
set "PORTABLE_JDK=%TOOLS_ROOT%\jdk21"
set "PORTABLE_SDK=%TOOLS_ROOT%\sdk"
if not exist "%TOOLS_ROOT%" mkdir "%TOOLS_ROOT%" >nul 2>nul

echo [1/5] Building full offline-ready web bundle (UI, Women Portraits, Music, Icons)...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed. Check internet or Node.js setup.
  goto :fail_pause
)
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed.
  goto :fail_pause
)

echo.
echo [2/5] Setting up Capacitor 7 Android project...
if exist "node_modules\@capacitor\android\package.json" goto :cap_packages_ok
call npm install "@capacitor/core@^7.6.11" "@capacitor/cli@^7.6.11" "@capacitor/android@^7.6.11"
if errorlevel 1 (
  echo [ERROR] Failed to install Capacitor Android packages.
  goto :fail_pause
)
:cap_packages_ok

if exist "android\app\build.gradle" goto :android_dir_ok
call npx cap add android
if errorlevel 1 (
  echo [ERROR] Failed to create Android project.
  goto :fail_pause
)
:android_dir_ok

echo.
echo [3/5] Checking Java JDK 21 (Required by Capacitor 7)...
set "VALID_JAVA="
call :check_jdk21 "%PORTABLE_JDK%"
if defined VALID_JAVA goto :java_ready
call :check_jdk21 "C:\Program Files\Android\Android Studio\jbr"
if defined VALID_JAVA goto :java_ready
call :check_jdk21 "%LOCALAPPDATA%\Programs\Android Studio\jbr"
if defined VALID_JAVA goto :java_ready
if defined JAVA_HOME call :check_jdk21 "%JAVA_HOME%"
if defined VALID_JAVA goto :java_ready
for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-21*" "C:\Program Files\Java\jdk-21*" "C:\Program Files\Microsoft\jdk-21*" "C:\Program Files\Amazon Corretto\jdk21*" "C:\Program Files\Zulu\zulu-21*") do (
  if not defined VALID_JAVA call :check_jdk21 "%%~D"
)
if defined VALID_JAVA goto :java_ready

echo   JDK 21 not found. Downloading portable Microsoft OpenJDK 21 (~190 MB, one-time)...
set "JDK_ZIP=%TOOLS_ROOT%\jdk21.zip"
if exist "%JDK_ZIP%" del /Q "%JDK_ZIP%" >nul 2>nul

where curl >nul 2>nul
if not errorlevel 1 (
  curl.exe -fL --retry 2 --progress-bar "https://aka.ms/download-jdk/microsoft-jdk-21-windows-x64.zip" -o "%JDK_ZIP%"
)
if not exist "%JDK_ZIP%" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; (New-Object System.Net.WebClient).DownloadFile('https://aka.ms/download-jdk/microsoft-jdk-21-windows-x64.zip', $env:JDK_ZIP)"
)
if not exist "%JDK_ZIP%" (
  echo [ERROR] Download failed: Could not download Java JDK 21 zip.
  echo Check internet connection or Windows Firewall/Antivirus and try again.
  goto :fail_pause
)

echo   Extracting Java JDK 21 into %PORTABLE_JDK% ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ext = Join-Path $env:TOOLS_ROOT 'jdk_extract'; if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }; Expand-Archive -Path $env:JDK_ZIP -DestinationPath $ext -Force; $javaExe = Get-ChildItem -Path $ext -Recurse -Filter 'javac.exe' | Select-Object -First 1; if (-not $javaExe) { throw 'javac.exe not found inside extracted JDK archive' }; $jdkDir = $javaExe.Directory.Parent.FullName; if (Test-Path $env:PORTABLE_JDK) { Remove-Item -Recurse -Force $env:PORTABLE_JDK }; Move-Item -Path $jdkDir -Destination $env:PORTABLE_JDK; Remove-Item -Force $env:JDK_ZIP -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue"
if errorlevel 1 (
  echo [ERROR] Failed to extract Java JDK 21 zip.
  goto :fail_pause
)

call :check_jdk21 "%PORTABLE_JDK%"
if not defined VALID_JAVA (
  echo [ERROR] Java JDK 21 verification failed inside %PORTABLE_JDK%.
  echo Please check antivirus quarantine or install Android Studio: https://developer.android.com/studio
  goto :fail_pause
)

:java_ready
set "JAVA_HOME=%VALID_JAVA%"
set "PATH=%JAVA_HOME%\bin;%PATH%"
echo   Using JDK 21 JAVA_HOME: %JAVA_HOME%

echo.
echo [4/5] Checking Android SDK (Platform 35 + Licenses)...
if defined ANDROID_HOME if exist "%ANDROID_HOME%\platforms\android-35" if exist "%ANDROID_HOME%\build-tools\35.0.0" goto :sdk_ready
if exist "%PORTABLE_SDK%\platforms\android-35" if exist "%PORTABLE_SDK%\build-tools\35.0.0" (
  set "ANDROID_HOME=%PORTABLE_SDK%"
  goto :sdk_ready
)
if exist "%LOCALAPPDATA%\Android\Sdk\platforms\android-35" if exist "%LOCALAPPDATA%\Android\Sdk\build-tools\35.0.0" (
  set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
  goto :sdk_ready
)
if exist "C:\Android\Sdk\platforms\android-35" if exist "C:\Android\Sdk\build-tools\35.0.0" (
  set "ANDROID_HOME=C:\Android\Sdk"
  goto :sdk_ready
)

if exist "%PORTABLE_SDK%\cmdline-tools\latest\bin\sdkmanager.bat" goto :sdk_tools_ready
echo   Android SDK not found. Downloading Google Android Command-Line Tools (~150 MB, one-time)...
if not exist "%PORTABLE_SDK%\cmdline-tools" mkdir "%PORTABLE_SDK%\cmdline-tools" >nul 2>nul
set "CMD_ZIP=%TOOLS_ROOT%\cmdline-tools.zip"
if exist "%CMD_ZIP%" del /Q "%CMD_ZIP%" >nul 2>nul

where curl >nul 2>nul
if not errorlevel 1 (
  curl.exe -fL --retry 2 --progress-bar "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip" -o "%CMD_ZIP%"
)
if not exist "%CMD_ZIP%" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; (New-Object System.Net.WebClient).DownloadFile('https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip', $env:CMD_ZIP)"
)
if not exist "%CMD_ZIP%" (
  echo [ERROR] Could not download Android SDK Command-Line Tools.
  goto :fail_pause
)

echo   Extracting Android Command-Line Tools...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ext = Join-Path $env:TOOLS_ROOT 'cmd_extract'; if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }; Expand-Archive -Path $env:CMD_ZIP -DestinationPath $ext -Force; $src = Join-Path $ext 'cmdline-tools'; $dest = Join-Path $env:PORTABLE_SDK 'cmdline-tools\latest'; if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }; Move-Item -Path $src -Destination $dest; Remove-Item -Force $env:CMD_ZIP -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue"
if errorlevel 1 (
  echo [ERROR] Failed to extract Android SDK Command-Line Tools.
  goto :fail_pause
)

:sdk_tools_ready
if not exist "%PORTABLE_SDK%\cmdline-tools\latest\bin\sdkmanager.bat" (
  echo [ERROR] sdkmanager.bat missing after extraction. Check internet/antivirus and try again.
  goto :fail_pause
)

set "ANDROID_HOME=%PORTABLE_SDK%"
set "ANDROID_SDK_ROOT=%PORTABLE_SDK%"
echo   Accepting Android SDK licenses and installing Platform 35 + Build Tools (please wait 1-2 mins)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='SilentlyContinue'; $sdkm = Join-Path $env:PORTABLE_SDK 'cmdline-tools\latest\bin\sdkmanager.bat'; 1..40 | ForEach-Object { 'y' } | & $sdkm ('--sdk_root=' + $env:PORTABLE_SDK) '--licenses' | Out-Null; 1..20 | ForEach-Object { 'y' } | & $sdkm ('--sdk_root=' + $env:PORTABLE_SDK) 'platform-tools' 'platforms;android-35' 'build-tools;35.0.0' 'build-tools;34.0.0'"

if not exist "%PORTABLE_SDK%\platforms\android-35" (
  echo [ERROR] Android Platform 35 failed to install. Check internet connection and try again.
  goto :fail_pause
)

:sdk_ready
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
echo   Using ANDROID_HOME: %ANDROID_HOME%

if not exist "%ANDROID_HOME%\licenses" mkdir "%ANDROID_HOME%\licenses" >nul 2>nul
if not exist "%ANDROID_HOME%\licenses\android-sdk-license" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-Content -Path (Join-Path $env:ANDROID_HOME 'licenses\android-sdk-license') -Value (@('','24333f8a63b6825ea9c5514f83c2829b004d1fee','8933bad161af4178b1185d1a37fbf41ea5269c55','d56f5187479451eabf01fb78af6dfcb131a6481e') -join [Environment]::NewLine) -Encoding Ascii"
)

echo   Syncing all web files, women portraits, permissions, and icons into Android...
call npx cap sync android
if errorlevel 1 (
  echo [ERROR] npx cap sync android failed.
  goto :fail_pause
)
call node scripts\prepare-capacitor-android.mjs
if errorlevel 1 (
  echo [ERROR] prepare-capacitor-android.mjs failed.
  goto :fail_pause
)

echo.
echo [5/5] Preparing release signing key and compiling Android APK (ELISA-VOICE-1.0.0.apk)...
set "KEYSTORE_PATH=%TOOLS_ROOT%\elisa-release.jks"
call node scripts\ensure-android-keystore.mjs

set "GRADLE_TASK=assembleDebug"
if exist "android\keystore.properties" set "GRADLE_TASK=assembleRelease"
echo   Running Gradle task: %GRADLE_TASK% (please wait 1-3 mins)...

pushd android
call gradlew.bat %GRADLE_TASK% --no-daemon
set "APK_ERR=%errorlevel%"
popd

if not "%APK_ERR%"=="0" (
  echo.
  echo [ERROR] Step 5 Gradle APK compilation failed with exit code %APK_ERR%.
  goto :fail_pause
)

set "FOUND_APK="
if exist "android\app\build\outputs\apk\release\app-release.apk" set "FOUND_APK=android\app\build\outputs\apk\release\app-release.apk"
if not defined FOUND_APK if exist "android\app\build\outputs\apk\debug\app-debug.apk" set "FOUND_APK=android\app\build\outputs\apk\debug\app-debug.apk"
if not defined FOUND_APK (
  for /r "android\app\build\outputs\apk" %%F in (*.apk) do (
    if not defined FOUND_APK set "FOUND_APK=%%~fF"
  )
)

if not defined FOUND_APK (
  echo [ERROR] Gradle finished but .apk file was not found in android\app\build\outputs\apk.
  goto :fail_pause
)

if not exist "release" mkdir "release" >nul 2>nul
if exist "release\APK-BUILD-NEEDED.txt" del /Q "release\APK-BUILD-NEEDED.txt" >nul 2>nul
if exist "release\MOBILE-APP-INSTALL.html" del /Q "release\MOBILE-APP-INSTALL.html" >nul 2>nul
copy /Y "%FOUND_APK%" "release\ELISA-VOICE-1.0.0.apk" >nul

if not exist "release\ELISA-VOICE-1.0.0.apk" (
  echo [ERROR] Could not copy APK to release\ELISA-VOICE-1.0.0.apk
  goto :fail_pause
)

echo.
echo ===============================================================
echo   SUCCESS! Complete standalone Android APK created:
echo   - release\ELISA-VOICE-1.0.0.apk (%GRADLE_TASK%)
echo.
echo   Is APK mein sari files (UI, Women Portraits, Music, Icons) shamil hain.
echo   Bas is ek .apk file ko kisi bhi mobile par share karke install karein!
echo ===============================================================
explorer "release"
pause
exit /b 0

:fail_pause
echo.
echo Build ruk gaya hai. Upar diye gaye error message ko padhein.
pause
exit /b 1

:check_jdk21
set "CAND=%~1"
if not exist "%CAND%\bin\java.exe" exit /b 0
if not exist "%CAND%\bin\javac.exe" exit /b 0
powershell -NoProfile -ExecutionPolicy Bypass -Command "$exe = Join-Path $env:CAND 'bin\java.exe'; $maj = (Get-Item $exe).VersionInfo.ProductMajorPart; if ($maj -in 21,22,23) { exit 0 }; $v = (& $exe -version 2>&1 | Out-String); if ($v -match '\b(21|22|23)\.\d+') { exit 0 } else { exit 1 }"
if not errorlevel 1 set "VALID_JAVA=%CAND%"
exit /b 0
