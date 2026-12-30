@echo off
chcp 65001 >nul
title 链接内容下载器
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo 没找到 Node.js，这个程序需要它才能跑。
  set /p INSTALL_NODE=现在用 winget 自动安装 Node.js 吗？[Y/N]
  if /i "%INSTALL_NODE%"=="Y" (
    winget install -e --id OpenJS.NodeJS.LTS
    echo.
    echo 装完啦，请关掉这个窗口，再双击一次本文件。
  ) else (
    echo 请先到 https://nodejs.org 安装 Node.js 20 或更新版本，再双击本文件。
  )
  pause
  exit /b 1
)

where yt-dlp >nul 2>nul
if errorlevel 1 (
  echo 提醒：没找到 yt-dlp，抖音 / YouTube / B站等平台链接可能解析不了。
  set /p INSTALL_YTDLP=现在用 winget 自动安装 yt-dlp 和 ffmpeg 吗？[Y/N]
  if /i "%INSTALL_YTDLP%"=="Y" (
    winget install -e --id yt-dlp.yt-dlp
    winget install -e --id Gyan.FFmpeg
    echo 装完啦，关掉窗口再双击一次本文件效果最好。
    pause
  )
)

if not exist node_modules\undici\package.json (
  echo 正在安装代理抓取组件，第一次需要等一会儿...
  call npm install --omit=dev --no-audit --no-fund
)

set PORT=3000
echo 正在启动链接内容下载器...
echo 浏览器会自动打开 http://localhost:3000
echo 用完后关掉这个窗口即可停止。
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node src\server.mjs
pause
