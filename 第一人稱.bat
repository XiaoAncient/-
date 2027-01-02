@echo off
cd /d "%~dp0"
if exist "node\node.exe" (
  "node\node.exe" tools\serve.mjs --open=/demo/fps.html
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js not found. Please install it from https://nodejs.org/
    pause
    exit /b 1
  )
  node tools\serve.mjs --open=/demo/fps.html
)
pause
