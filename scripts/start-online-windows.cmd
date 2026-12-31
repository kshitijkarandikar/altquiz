@echo off
rem Starts AltQuiz with a temporary public link, so players can join from anywhere.
rem Close this window to stop the game and the link.
setlocal
cd /d "%~dp0.."
set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not defined PORT set "PORT=3000"
if not exist node_modules call npm ci
if not "%~1"=="--no-open" start "" /min powershell -NoProfile -Command "for ($i=0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing http://localhost:%PORT%/host/ | Out-Null; Start-Process http://localhost:%PORT%/host/; break } catch { Start-Sleep 1 } }"
node scripts\start-online.js
if errorlevel 1 pause
