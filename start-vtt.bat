@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Arcane Table - D^&D 5e VTT

echo ============================================================
echo   秘境桌台 · Arcane Table (D^&D 5e 轻量级联机跑团桌台)
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NO_NODE

if exist "node_modules" goto CHECK_BUILD
echo [1/3] 首次启动，正在安装项目依赖...
call npm install
if errorlevel 1 goto ERR_INSTALL

:CHECK_BUILD
if exist "client\dist\index.html" if exist "server\dist\index.js" goto START_SERVER
echo [2/3] 正在构建生产资源包，仅首次需要约 15 秒...
call npm run build
if errorlevel 1 goto ERR_BUILD

:START_SERVER
echo [3/3] 正在启动桌台服务 http://localhost:3001 ...
echo 提示：关闭本窗口即可停止服务；异地联机可另开终端执行：
echo       cloudflared tunnel --url http://localhost:3001
echo.
start /b "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001"
call npm run start
goto END

:NO_NODE
echo [错误] 未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/
goto END

:ERR_INSTALL
echo [错误] 依赖安装失败，请检查网络连接。
goto END

:ERR_BUILD
echo [错误] 构建失败，请查看上方报错信息。
goto END

:END
pause
