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

### Windows 双击启动

下载 ZIP 解压后，双击 `start-windows.bat` 就行。它会自动检查 Node.js 和 yt-dlp，缺了会问你要不要用 winget 自动安装，然后启动服务并打开浏览器。用完关掉那个黑色窗口即可停止。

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

这是带后台的服务，GitHub Pages 只能放静态页面，解析接口跑不了。要上线给别人用，把 Docker 镜像部署到自己的服务器，或 Render、Railway 这类能跑容器的平台。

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
