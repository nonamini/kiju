@echo off
chcp 65001 >nul
title DennoKiju-Type0 Training GUI
echo Starting DennoKiju-Type0 Training GUI at http://127.0.0.1:5180 ...
start "" cmd /c "timeout /t 1 /nobreak >nul && start http://127.0.0.1:5180"
node "%~dp0server.mjs"
if errorlevel 1 (
  echo.
  echo Failed to start. Please ensure Node.js is installed.
  pause
)
