@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22.12 or newer from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies. This may take a few minutes...
  call npm.cmd ci
  if errorlevel 1 (
    echo Installation failed. Check your network and Node.js version.
    pause
    exit /b 1
  )
)
echo Open http://localhost:3000 when the server is ready.
echo Use the API key button to enter your own Gemini key.
call npm.cmd run dev
pause
