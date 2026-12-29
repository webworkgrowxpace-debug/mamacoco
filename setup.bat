@echo off
rem Installs everything Mama Coco needs, then starts it. setup.ps1 explains the steps.
title Mama Coco setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
if errorlevel 1 (
  echo.
  echo The setup did not finish. The reason is above. You can run setup.bat again.
  if not defined NO_PAUSE pause
  exit /b 1
)
