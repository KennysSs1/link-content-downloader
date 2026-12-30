# 链接内容下载器

[![CI](https://github.com/KennysSs1/link-content-downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/KennysSs1/link-content-downloader/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

粘贴一条链接，解析出里面的视频、GIF 和图片，勾选后一次保存。手机浏览器也能用。

支持抖音、TikTok、YouTube、B站、Instagram、Threads、X、Facebook 的公开链接，也支持普通网页和直接媒体链接。多个视频和图片会以缩略图网格列出，可以单选、多选、全选。

## 快速开始

需要 Node.js 20 或更新版本。项目没有第三方依赖，不用装包。

```bash
git clone https://github.com/KennysSs1/link-content-downloader.git
cd link-content-downloader
npm start
```

打开 http://localhost:3000 ，粘贴链接或整段分享文案，点「开始解析」。

### Windows 应用版（推荐）

下载 Windows 应用版 ZIP，解压后双击「链接内容下载器.exe」就打开应用窗口：不用装 Node，不用开浏览器，也没有黑窗口。包里已经带好 yt-dlp，抖音 / YouTube / B站等平台链接可以直接解析；点「保存选中」会弹出 Windows 原生保存窗口，默认存到「下载」文件夹。

第一次打开时 Windows 可能提示「未知发布者 / SmartScreen 已保护你的电脑」：这是因为程序没有付费代码签名，不代表有病毒。确认 ZIP 来源没问题的话，点「更多信息」→「仍要运行」。

自己打包（在任意系统上都能打 Windows 包）：

```bash
npm install   # 只为装打包用的 resedit（换 exe 图标），运行服务本身不需要
npm run build:win
```

产物在 `dist/`：便携文件夹加一个 ZIP。打包脚本会从官方渠道下载 Electron 和 yt-dlp.exe 并校验 SHA-256。

### Windows 双击启动（旧方式）

下载源码 ZIP 解压后，双击 `start-windows.bat` 就行。它会自动检查 Node.js 和 yt-dlp，缺了会问你要不要用 winget 自动安装，然后启动服务并打开浏览器。用完关掉那个黑色窗口即可停止。

### iPhone / 手机桌面图标版（PWA）

页面已经是 PWA：有应用图标、全屏打开、主题色和离线页面壳。装到 iPhone 桌面：

1. 用 Safari 打开部署好的下载器网址（必须是 HTTPS，见下面托管说明）。
2. 点底部「分享」→「添加到主屏幕」→「添加」。
3. 桌面会出现「链接下载器」图标，点开就是全屏应用界面；保存时在系统菜单里选「保存视频 / 保存图片」进相册。

安卓 Chrome 打开同一网址后，页面里会出现「安装到桌面」按钮，或用浏览器菜单里的「安装应用」。

注意：桌面图标只是入口，解析链接仍要靠后台服务。GitHub Pages 只能放静态页面、跑不了解析后台，所以不能只把页面丢到 Pages 就指望手机上能解析。可行的托管方式：

- 把本项目用 Docker 部署到自己的服务器 / Render / Railway 等能跑容器的平台，拿到 HTTPS 网址后再按上面步骤添加到主屏幕（最推荐，手机随时能用）。
- 只在家里用：电脑上跑 Windows 应用版或 `npm start`，手机和电脑连同一 Wi-Fi，用电脑的局域网地址打开。局域网是 HTTP，iOS 添加到主屏幕的图标能打开页面，但离线壳和全屏效果可能不完整，且电脑关机就用不了。
- 不想部署的话，继续用 Muse 里的「链接内容下载器」空间，解析能力最全（还带已连接账号的 IG / Threads 解析），只是入口在 Muse 里、不是桌面图标。

### 平台解析（推荐装 yt-dlp）

YouTube、B站、TikTok 等平台的解析走 [yt-dlp](https://github.com/yt-dlp/yt-dlp)。没装也能跑：普通网页和直接媒体链接照常解析，平台链接会退回网页抓取，成功率低一些。

```bash
# macOS
brew install yt-dlp ffmpeg
# Windows
winget install yt-dlp.yt-dlp
# Linux
pipx install yt-dlp
```

### Docker

镜像里已经带好 yt-dlp 和 ffmpeg：

```bash
docker build -t link-content-downloader .
docker run -p 3000:3000 link-content-downloader
```

## 配置

复制 `.env.example` 为 `.env` 后按需修改（也可以直接用环境变量）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 服务端口 |
| `MAX_DOWNLOAD_MB` | `500` | 单个文件下载上限（MB） |
| `FETCH_TIMEOUT_MS` | `15000` | 抓取目标页面超时（毫秒） |
| `YT_DLP_PATH` | `yt-dlp` | yt-dlp 可执行文件路径 |

## 接口

- `GET /api/health` 健康检查
- `POST /api/parse` 解析链接，请求体 `{"url": "链接或分享文案"}`，返回标题和媒体列表
- `GET /api/download?url=<媒体地址>&name=<文件名>` 代理下载并保存

## 部署说明

这是带后台的服务，GitHub Pages 只能放静态页面，解析接口跑不了（PWA 的桌面图标也一样，图标背后必须有能跑的后台）。要上线给别人用、或给自己的 iPhone 桌面图标用，把 Docker 镜像部署到自己的服务器，或 Render、Railway 这类能跑容器的平台，拿到 HTTPS 网址后再添加到主屏幕。

## 限制

- 只解析公开内容。需要登录、加密、付费墙后面的内容解析不了，接口会如实报错。
- Instagram、Threads 等平台对未登录抓取限制较严，成功率不保证。
- HLS（.m3u8）链接会列出，但浏览器保存的是播放列表文件，不是合并好的 MP4。
- 服务端做了内网地址拦截和限流，公开部署时仍建议放在反向代理后面。

## 使用说明

请只保存你自己有权保存的内容，例如自己发布或已获授权的素材。下载内容的版权归原作者所有，使用者需自行遵守各平台的服务条款和当地法律。本项目不绕过登录、付费墙或 DRM。

## 开发

```bash
npm test
```

贡献前请看 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题请看 [SECURITY.md](SECURITY.md)。

## 协议

[MIT](LICENSE)
