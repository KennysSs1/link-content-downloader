// Windows desktop shell (Electron). Starts the same local server the web
// version uses, on a random localhost-only port, and shows it in an app
// window. No browser, no console window, no pre-installed Node needed.
const { app, BrowserWindow, Menu, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let server = null;
let mainWindow = null;

function bundledYtDlp() {
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'bin', 'yt-dlp.exe'),
    path.join(__dirname, 'bin', 'yt-dlp.exe'),
    path.join(__dirname, '..', 'bin', 'yt-dlp.exe'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function startServer() {
  const ytDlp = bundledYtDlp();
  if (ytDlp && !process.env.YT_DLP_PATH) process.env.YT_DLP_PATH = ytDlp;
  // 让 yt-dlp 拿 Electron 本体当 Node 用，补上 YouTube 需要的 JS 解码组件，
  // 不用再单独打包一个运行时。
  if (!process.env.LINK_JS_RUNTIME) process.env.LINK_JS_RUNTIME = process.execPath;
  const serverModule = pathToFileURL(path.join(__dirname, '..', 'src', 'server.mjs')).href;
  const { createAppServer, parseSystemProxy } = await import(serverModule);
  // 跟随 Windows 系统代理：浏览器能开的站，本地版也要走同一条路，
  // 不然 YouTube 这类直连不通的站会报 fetch failed。
  if (!process.env.LINK_PROXY) {
    try {
      const resolved = await session.defaultSession.resolveProxy('https://www.youtube.com/');
      const proxy = parseSystemProxy(resolved);
      if (proxy) process.env.LINK_PROXY = proxy;
    } catch { /* 拿不到系统代理时，服务端还会自动探本地代理端口 */ }
  }
  server = createAppServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function createWindow() {
  const port = await startServer();
  const iconPath = path.join(__dirname, 'icon.png');
  mainWindow = new BrowserWindow({
    width: 980,
    height: 800,
    minWidth: 420,
    minHeight: 560,
    title: '链接内容下载器',
    backgroundColor: '#0b1026',
    autoHideMenuBar: true,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);

  // Save files through the native Windows save dialog, defaulting to Downloads.
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({
      title: '保存文件',
      defaultPath: path.join(app.getPath('downloads'), item.getFilename()),
    });
  });

  // Keep the app window on the local page; send outside links to the browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}/`)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow).catch((err) => {
    console.error(err);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    if (server) server.close();
  });
}
