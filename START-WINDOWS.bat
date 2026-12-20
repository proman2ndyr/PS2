@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)"
if errorlevel 1 goto missing
echo Starting TechFiesta. Open the address printed below.
echo Leave this window open while using the portal. Press Ctrl+C to stop.
node server.js
if errorlevel 1 pause
exit /b
:missing
echo Install Node.js 24 or newer from https://nodejs.org/ and reopen this file.
pause
