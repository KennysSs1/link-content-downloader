# 链接内容下载器

[![CI](https://github.com/KennysSs1/link-content-downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/KennysSs1/link-content-downloader/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

把一条链接粘贴进来，它就能把里面的视频、动图和图片找出来，你勾选想要的，一次保存好。手机浏览器也能用。

抖音、TikTok、YouTube、B站、Instagram、Threads、X、Facebook 的公开链接都能试，普通网页和直接的视频图片链接也行。找到好几个时，会排成一格一格的小图，可以挑一个、挑几个，或者全选。

## 怎么用

### Windows 电脑（最省事）

去 [发布页](https://github.com/KennysSs1/link-content-downloader/releases) 下载 Windows 应用版的 ZIP，解压后双击「链接内容下载器.exe」，就会打开一个窗口。不用装其他软件，不用开浏览器，也没有黑窗口。里面已经带好了抓视频用的工具，抖音、YouTube、B站这些链接可以直接粘贴。点「保存选中」，会弹出 Windows 的保存窗口，默认存到「下载」文件夹。

第一次打开，Windows 可能弹出「未知发布者」或者「已保护你的电脑」。别慌，这是因为这个程序没花钱做官方签名，不代表有病毒。确认这个包是你自己下载的，点「更多信息」，再点「仍要运行」就行。

电脑上开着代理软件的话，本地版会自动跟随系统代理，找不到时还会自动探本地代理的常见端口。YouTube 这类直连不通的链接，确认代理开着再粘贴解析就行。

### 手机上用

这个页面可以加到手机桌面，像 App 一样点开。但要注意：桌面图标只是个入口，真正干活的是背后的服务，所以得先把服务跑起来（见下面「放到网上」），拿到一个 https 开头的网址，再这样加：

1. 用 Safari 打开那个网址。
2. 点底部的「分享」，选「添加到主屏幕」，再点「添加」。
3. 桌面上会出现「链接下载器」图标，点开就是全屏的。保存时在菜单里选「保存视频」或「保存图片」，就会进相册。

安卓用 Chrome 打开网址后，页面里会出现「安装到桌面」按钮，点它就行。

只在家里用的话，也可以让电脑跑着这个程序，手机和电脑连同一个 Wi-Fi，用电脑的局域网地址打开。缺点是电脑关机就用不了，桌面图标的效果也可能不完整。

### 自己跑起来（懂一点电脑的）

需要先装 Node.js 20 或更新的版本。

```bash
git clone https://github.com/KennysSs1/link-content-downloader.git
cd link-content-downloader
npm install
npm start
```

然后打开 http://localhost:3000 ，粘贴链接或者整段分享文案，点「开始解析」。

Windows 还有个旧办法：下载源码 ZIP 解压，双击 `start-windows.bat`。它会自己检查缺什么，缺了会问你要不要自动装，然后打开浏览器。用完关掉那个黑色窗口就停了。

## 抓平台视频的工具

YouTube、B站、TikTok 这些平台的视频，是靠一个叫 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 的工具抓的。Windows 应用版里已经带好了，不用管。自己跑源码的话，建议装上；不装也能用，只是平台链接容易抓不到，普通网页和直接链接不受影响。

```bash
# macOS
brew install yt-dlp ffmpeg
# Windows
winget install yt-dlp.yt-dlp
# Linux
pipx install yt-dlp
```

## 放到网上

这个程序需要一个一直开着的后台，GitHub Pages 那种只能放静态页面的地方跑不了。想让手机随时能用，就把它放到自己的服务器，或者 Render、Railway 这类能跑 Docker 的平台上，拿到 https 网址后再加到手机桌面。

用 Docker 跑（里面已经带好抓视频的工具）：

```bash
docker build -t link-content-downloader .
docker run -p 3000:3000 link-content-downloader
```

## 自己打包 Windows 版

在任何系统上都能打：

```bash
npm install
npm run build:win
```

打好的东西在 `dist/` 文件夹里，有一个可以直接用的文件夹和一个 ZIP。打包时会从官方地方下载需要的组件，并检查文件没被动过。

## 可以改的设置

把 `.env.example` 复制一份改名叫 `.env`，在里面改；也可以直接用环境变量。

| 设置 | 默认 | 干什么的 |
| --- | --- | --- |
| `PORT` | `3000` | 用哪个端口打开 |
| `MAX_DOWNLOAD_MB` | `500` | 单个文件最大能下多少 MB |
| `FETCH_TIMEOUT_MS` | `15000` | 等对方网站回应的最长时间（毫秒） |
| `YT_DLP_PATH` | `yt-dlp` | 抓视频工具放在哪 |
| `LINK_PROXY` | 空 | 代理地址，如 `http://127.0.0.1:7897`；Windows 应用版会自动跟随系统代理，一般不用填 |

## 给程序员的接口

- `GET /api/health` 看服务活着没
- `POST /api/parse` 把链接发过来，返回标题和找到的视频图片列表
- `GET /api/download?url=<媒体地址>&name=<文件名>` 下载保存

## 先说清楚的限制

- 只抓公开的内容。要登录、要付费、加密了的，抓不了，会直接告诉你失败。
- Instagram、Threads 对没登录的抓取管得严，不保证每次都能成。
- 有些直播类的链接（.m3u8）能列出来，但存下来的是播放列表文件，不是完整的 MP4 视频。
- 程序里做了防乱访问的保护，但如果放到公网上，前面最好再加一层反向代理。

## 使用说明

请只保存你自己有权保存的内容，比如自己发的、或者别人同意你存的。下载下来的东西版权还是原作者的，要遵守各平台的规矩和法律。这个工具不会帮你绕过登录、付费墙或者版权保护。

## 开发

```bash
npm test
```

想帮忙改代码，先看 [CONTRIBUTING.md](CONTRIBUTING.md)；发现安全问题，看 [SECURITY.md](SECURITY.md)。每次更新改了什么、修了什么，都写在 [CHANGELOG.md](CHANGELOG.md) 里。

## 协议

[MIT](LICENSE)，随便用，出了事自己负责。
