@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js (建议 v20+): https://nodejs.org/
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [首次启动] 正在自动安装依赖...
    call npm install
    if errorlevel 1 (
        pause
        exit /b 1
    )
)

node bin/ai-cli.js guide
echo.
pause
endlocal
