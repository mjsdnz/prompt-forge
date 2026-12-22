@echo off
chcp 65001 >nul
setlocal
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

echo ========================================
echo   Prompt Forge - Guided Prompt Studio
echo ========================================
echo.

set "NODE_EXE="
if exist "%ROOT_DIR%\runtime\node.exe" set "NODE_EXE=%ROOT_DIR%\runtime\node.exe"
if not defined NODE_EXE (
    for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
)
if not defined NODE_EXE goto :no_node

set "APP_DIR=%ROOT_DIR%"
if exist "%ROOT_DIR%\app\src\server\app.js" (
    set "APP_DIR=%ROOT_DIR%\app"
    set "PROMPT_FORGE_DATA_DIR=%ROOT_DIR%\data"
)

if exist "%APP_DIR%\node_modules" goto :run_app
echo [Init] Installing dependencies...
pushd "%APP_DIR%"
call npm install
if errorlevel 1 (
    popd
    goto :install_fail
)
popd

:run_app
echo Starting local server and opening browser...
echo Close this window to stop the server.
echo.
"%NODE_EXE%" "%APP_DIR%\src\server\app.js" --open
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
