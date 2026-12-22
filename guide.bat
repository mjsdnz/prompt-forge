@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

if exist "node_modules" goto :run_guide
echo [Init] Installing dependencies...
call npm install
if errorlevel 1 goto :install_fail

:run_guide
node bin/ai-cli.js guide
echo.
pause
goto :eof

:no_node
echo [Error] Node.js not found. Please install Node.js v20+ from https://nodejs.org/
pause
exit /b 1

:install_fail
echo [Error] npm install failed. Please check your network and try again.
pause
exit /b 1
