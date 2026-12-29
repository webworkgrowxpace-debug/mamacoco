@echo off
rem Starts Mama Coco. Run setup.bat once before this. setup.ps1 explains the steps.
title Mama Coco
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" -Start
if errorlevel 1 (
  echo.
  echo Mama Coco stopped. If there is an error above, run setup.bat again.
  if not defined NO_PAUSE pause
  exit /b 1
)
