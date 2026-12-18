@echo off
setlocal
cd /d "%~dp0"
title Mada phone trial
set "NODE_EXE=node.exe"
where.exe node.exe >nul 2>nul
if errorlevel 1 if exist ".tools\node-path.txt" set /p NODE_EXE=<".tools\node-path.txt"
if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CLOUDFLARED_EXE=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
echo Keep this window open while testing. Close to stop sharing.
"%NODE_EXE%" scripts\phone.mjs
if errorlevel 1 pause
