@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-kosku.ps1"
if errorlevel 1 (
  echo.
  pause
)
