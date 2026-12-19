@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Please install Node.js 24 or newer.
 pause
 exit /b 1
)
set "HOST=127.0.0.1"
set "PORT=3333"
set "PUBLIC_ORIGIN="
echo Please open http://127.0.0.1:3333/ in your browser.
echo Keep this window open. Press Ctrl+C to stop.
node backend/server.cjs
if errorlevel 1 pause
