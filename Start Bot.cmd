@echo off
setlocal
title Minecraft AFK Bot
cd /d "%~dp0"
if not exist package-lock.json goto zip

call :checknode
if not errorlevel 1 goto install

echo This bot needs Node.js 22 or newer, which is free.
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /c YN /m "Install Node.js now"
if errorlevel 2 goto manual
winget install --exact --id OpenJS.NodeJS.LTS --source winget
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :checknode
if not errorlevel 1 goto install

:manual
echo.
echo Please install Node.js from https://nodejs.org and then open this file again.
start "" https://nodejs.org/en/download
pause
exit /b 1

:install
rem Install again only when the list of packages has changed
if not exist node_modules\.installed goto npm
fc /b package-lock.json node_modules\.installed >nul 2>nul
if not errorlevel 1 goto run
:npm
echo Getting the bot ready. This takes about a minute the first time...
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto failed
copy /y package-lock.json node_modules\.installed >nul

:run
echo.
echo The bot runs as long as this window is open. Close the window to stop it.
echo.
node index.js --setup --open
if %errorlevel% equ 43 goto broken
echo.
echo The bot has stopped.
pause
exit /b 0

:broken
rem Some installed files are missing, so install them again next time
del node_modules\.installed >nul 2>nul
echo.
echo Some files of the bot are missing. Open this file again to repair it.
pause
exit /b 1

:zip
echo This file cannot run from inside the ZIP.
echo Right-click the ZIP file, choose "Extract All", and open Start Bot in the new folder.
pause
exit /b 1

:failed
echo.
echo Something went wrong. Check your internet connection and open this file again.
pause
exit /b 1

:checknode
where node >nul 2>nul
if errorlevel 1 exit /b 1
node -e "process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)"
exit /b %errorlevel%
