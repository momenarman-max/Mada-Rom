@echo off
setlocal
cd /d "%~dp0"
title Mada ROM
set "NEXT_TELEMETRY_DISABLED=1"
set "NODE_EXE=node.exe"
where.exe node.exe >nul 2>nul
if errorlevel 1 if exist ".tools\node-path.txt" set /p NODE_EXE=<".tools\node-path.txt"
"%NODE_EXE%" -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>24 || (major===24 && minor>=7) ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24.7 or newer. See README.md
  goto failed
)
if not exist "node_modules\next\dist\bin\next" (
  echo Please run pnpm install --frozen-lockfile in this folder. See README.md
  goto failed
)
if not exist ".mada-next\BUILD_ID" (
  "%NODE_EXE%" scripts\assets.mjs
  if errorlevel 1 goto failed
  "%NODE_EXE%" node_modules\next\dist\bin\next build --webpack
  if errorlevel 1 goto failed
)
echo Open http://127.0.0.1:3000 in your browser.
echo Keep this window open while using Mada. Press Ctrl+C to stop.
"%NODE_EXE%" node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3000
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
