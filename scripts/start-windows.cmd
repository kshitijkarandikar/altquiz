@echo off
rem Starts AltQuiz on Windows and opens the host screen. Close this window to stop it.
rem Add --no-open to skip opening the browser. PORT and HOST_IP can be set beforehand.
setlocal
cd /d "%~dp0.."
set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not defined PORT set "PORT=3000"
if not exist node_modules call npm ci
rem Use the address of the real network adapter, so the QR code works on phones.
if not defined HOST_IP for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.HardwareInterface } | Select-Object -First 1).IPv4Address.IPAddress"') do set "HOST_IP=%%i"
if not "%~1"=="--no-open" start "" /min powershell -NoProfile -Command "Start-Sleep 2; Start-Process http://localhost:%PORT%/host/"
node server.js
if errorlevel 1 pause
