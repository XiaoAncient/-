@echo off
rem Melee feel demo: starts the game server (or reuses it) and opens demo/melee.html
cd /d "%~dp0"
if exist "node\node.exe" (
  "node\node.exe" tools\serve.mjs --open=/demo/melee.html
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js not found. Please install it from https://nodejs.org/
    pause
    exit /b 1
  )
  node tools\serve.mjs --open=/demo/melee.html
)
pause
