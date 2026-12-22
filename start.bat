@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ========================================
echo   Prompt Forge - Guided Prompt Studio
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :no_node

if exist "node_modules" goto :run_app
echo [Init] Installing dependencies...
call npm install
if errorlevel 1 goto :install_fail

:run_app
echo Starting local server and opening browser...
echo Close this window to stop the server.
echo.
node src/server/app.js --open
if errorlevel 1 goto :run_fail
goto :eof

:no_node
echo [Error] Node.js not found. Please install Node.js v20+ from https://nodejs.org/
pause
exit /b 1

:install_fail
echo [Error] npm install failed. Please check your network and try again.
pause
exit /b 1

:run_fail
echo.
echo [Error] Server exited unexpectedly. See details above.
pause
exit /b 1
