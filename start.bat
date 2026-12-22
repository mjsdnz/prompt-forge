@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ========================================
echo   Prompt Forge - 提示词引导精化器
echo ========================================
echo.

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
        echo [错误] 依赖安装失败，请检查网络连接后重试。
        pause
        exit /b 1
    )
)

echo 正在启动本地服务并打开浏览器...
echo （关闭此窗口即可停止服务）
echo.
node src/server/app.js --open

if errorlevel 1 (
    echo.
    echo [提示] 服务异常退出，请查看上方错误信息。
    pause
)
endlocal
