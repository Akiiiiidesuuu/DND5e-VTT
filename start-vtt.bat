@echo off
chcp 65001 >nul
title 秘境桌台 · Arcane Table D&D 5e VTT

echo ============================================================
echo   秘境桌台 · Arcane Table (D^&D 5e 轻量级联机跑团桌台)
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18+（推荐 20/22 LTS）：
  echo        https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] 首次启动，正在安装项目依赖...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络连接。
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo [2/3] 正在构建生产资源包（仅首次需要约 15 秒）...
  call npm run build
  if errorlevel 1 (
    echo [错误] 构建失败。
    pause
    exit /b 1
  )
)

echo [3/3] 正在启动桌台服务（http://localhost:3001）...
echo 提示：关闭本窗口即可停止服务；异地联机可另开终端执行：
echo       cloudflared tunnel --url http://localhost:3001
echo.

start "" "http://localhost:3001"
call npm run start
pause
