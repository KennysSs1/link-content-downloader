// Build the Windows desktop app (portable folder + optional ZIP) without
// electron-builder: download the official Electron win32-x64 zip and the
// official yt-dlp.exe, verify SHA-256, then assemble
//   dist/LinkContentDownloader-win32-x64/
//     链接内容下载器.exe        (Electron binary, icon replaced when possible)
//     resources/app/...         (this repo's desktop + src + public)
//     resources/bin/yt-dlp.exe  (bundled platform parser)
// Usage: node scripts/build-windows.mjs [--zip] [--skip-yt-dlp]
// The result is unsigned: Windows SmartScreen will show an
// "unknown publisher" prompt on first run. That is expected without a
// paid code-signing certificate.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconPng } from '../src/icons.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 把失败原因写成 GitHub 标注，未登录也能在运行页看到，不用猜。
function annotateFailure(err) {
  const msg = String((err && err.stack) || err)
    .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::error title=打包失败::${msg}`);
  process.exit(1);
}
process.on('unhandledRejection', annotateFailure);
process.on('uncaughtException', annotateFailure);
const ELECTRON_VERSION = process.env.ELECTRON_VERSION || '45.8.3';
const YT_DLP_VERSION = process.env.YT_DLP_VERSION || '2026.12.12';
const APP_NAME = '链接内容下载器';
const OUT_DIR = join(ROOT, 'dist', 'LinkContentDownloader-win32-x64');
const CACHE_DIR = join(ROOT, 'dist', '.cache');
const wantZip = process.argv.includes('--zip');
const skipYtDlp = process.argv.includes('--skip-yt-dlp');

async function download(url, dest) {
  if (existsSync(dest) && (await stat(dest)).size > 0) return dest;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log(`下载（第 ${attempt} 次）${url}`);
      const res = await fetch(url, {
        redirect: 'follow',
        headers: { 'user-agent': 'link-content-downloader-build' },
      });
      if (!res.ok) throw new Error(`下载失败 ${res.status}: ${url}`);
      await writeFile(dest, Buffer.from(await res.arrayBuffer()));
      console.log(`下载完成 ${dest} (${((await stat(dest)).size / 1024 / 1024).toFixed(1)} MB)`);
      return dest;
    } catch (err) {
      lastErr = err;
      console.warn(`下载失败，准备重试：${err.message}`);
      await rm(dest, { force: true });
    }
  }
  throw lastErr;
}

async function sha256(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

async function verify(file, sumsUrl, assetName) {
  const res = await fetch(sumsUrl, { redirect: 'follow' });
  if (!res.ok) throw new Error(`拿不到校验文件 ${res.status}: ${sumsUrl}`);
  const text = await res.text();
  const line = text.split(/\r?\n/).find((l) => l.includes(assetName));
  if (!line) throw new Error(`校验文件里没有 ${assetName}`);
  const expected = line.trim().split(/\s+/)[0].toLowerCase();
  const actual = await sha256(file);
  if (actual !== expected) throw new Error(`${assetName} SHA-256 不匹配: ${actual} != ${expected}`);
  console.log(`校验通过 ${assetName} sha256=${actual.slice(0, 16)}…`);
}

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 失败 (${r.status})`);
}

function unzip(zip, dest) {
  console.log(`解压 ${zip} -> ${dest}`);
  if (process.platform === 'win32') {
    // Windows 自带 bsdtar，能直接解 zip；比 Expand-Archive 快且不易卡住。
    // 路径要用相对的：绝对路径里的盘符冒号会被 tar 当成远程主机。
    run('tar', ['-xf', relative(ROOT, zip), '-C', relative(ROOT, dest)], ROOT);
  } else {
    run('unzip', ['-q', '-o', zip, '-d', dest]);
  }
}

// PNG-in-ICO container from the embedded PNG icons.
function buildIco() {
  const sizes = [256, 192, 180];
  const pngs = sizes.map((s) => iconPng(s));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  const entries = [];
  let offset = 6 + sizes.length * 16;
  sizes.forEach((s, i) => {
    const e = Buffer.alloc(16);
    e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(offset, 12);
    offset += pngs[i].length;
    entries.push(e);
  });
  return Buffer.concat([header, ...entries, ...pngs]);
}

async function setExeIcon(exePath, icoPath) {
  try {
    const { NtExecutable, NtExecutableResource, Resource, Data } = await import('resedit');
    const exe = NtExecutable.from(await readFile(exePath));
    const res = NtExecutableResource.from(exe);
    const iconFile = Data.IconFile.from(await readFile(icoPath));
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries, 1, 1033, iconFile.icons.map((i) => i.data),
    );
    const versionInfo = Resource.VersionInfo.fromEntries(res.entries)[0];
    if (versionInfo) {
      const lang = versionInfo.getAllLanguagesForStringValues()[0] || { lang: 1033, codepage: 1200 };
      versionInfo.setStringValues(lang, {
        FileDescription: APP_NAME,
        ProductName: APP_NAME,
        OriginalFilename: `${APP_NAME}.exe`,
      });
      versionInfo.outputToResourceEntries(res.entries);
    }
    res.outputResource(exe);
    await writeFile(exePath, Buffer.from(exe.generate()));
    console.log('已替换 exe 图标和文件说明');
  } catch (err) {
    console.warn(`提醒：exe 图标没替换成功（${err.message}）。先 npm install 装好 resedit 再打包，图标才会换。`);
  }
}

await mkdir(CACHE_DIR, { recursive: true });

console.log('组装应用文件夹…');
await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

// 优先用 npm install 已下好的 Electron（自动发布机器上装依赖时就下好了），
// 不再重复下载解压一大包；本地没有时才走下载。
const localElectronDist = join(ROOT, 'node_modules', 'electron', 'dist');
if (existsSync(join(localElectronDist, 'electron.exe'))) {
  console.log(`使用本地已安装的 Electron: ${localElectronDist}`);
  await cp(localElectronDist, OUT_DIR, { recursive: true });
} else {
  const electronZipName = `electron-v${ELECTRON_VERSION}-win32-x64.zip`;
  const electronZip = await download(
    `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/${electronZipName}`,
    join(CACHE_DIR, electronZipName),
  );
  await verify(electronZip, `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/SHASUMS256.txt`, electronZipName);
  unzip(electronZip, OUT_DIR);
}
await rm(join(OUT_DIR, 'resources', 'default_app.asar'), { force: true });

const appDir = join(OUT_DIR, 'resources', 'app');
await mkdir(appDir, { recursive: true });
for (const dir of ['desktop', 'src', 'public']) {
  await cp(join(ROOT, dir), join(appDir, dir), { recursive: true });
}
// undici 让本地版抓取时能走电脑的代理；没装的话提醒一句，不假装带上了。
const undiciDir = join(ROOT, 'node_modules', 'undici');
if (existsSync(join(undiciDir, 'package.json'))) {
  await mkdir(join(appDir, 'node_modules'), { recursive: true });
  await cp(undiciDir, join(appDir, 'node_modules', 'undici'), { recursive: true });
  console.log('已带上 undici（代理抓取）');
} else {
  console.warn('提醒：没找到 node_modules/undici，先 npm install 再打包，本地版才能走代理抓取。');
}
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
await writeFile(join(appDir, 'package.json'), JSON.stringify({
  name: pkg.name, version: pkg.version, description: pkg.description, main: 'desktop/main.cjs',
}, null, 2));
await writeFile(join(appDir, 'desktop', 'icon.png'), iconPng(256));
const icoPath = join(CACHE_DIR, 'app-icon.ico');
await writeFile(icoPath, buildIco());

if (!skipYtDlp) {
  console.log('准备 yt-dlp…');
  const ytDlp = await download(
    `https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/yt-dlp.exe`,
    join(CACHE_DIR, `yt-dlp-${YT_DLP_VERSION}.exe`),
  );
  await verify(ytDlp, `https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/SHA2-256SUMS`, 'yt-dlp.exe');
  await mkdir(join(OUT_DIR, 'resources', 'bin'), { recursive: true });
  await cp(ytDlp, join(OUT_DIR, 'resources', 'bin', 'yt-dlp.exe'));
}

const exePath = join(OUT_DIR, `${APP_NAME}.exe`);
await rename(join(OUT_DIR, 'electron.exe'), exePath);
await setExeIcon(exePath, icoPath);
await writeFile(join(OUT_DIR, '使用说明.txt'), [
  `${APP_NAME} Windows 应用版 v${pkg.version}`,
  '',
  `双击「${APP_NAME}.exe」就能打开，不用装 Node，也不用开浏览器。`,
  '粘贴链接，点「开始解析」，勾选后点「保存选中」，会弹出 Windows 保存窗口。',
  '电脑上开着代理软件的话，它会自动跟随系统代理；YouTube 这类链接直连不通时，确认代理开着再试。',
  skipYtDlp
    ? '这一包没带 yt-dlp：普通网页和直接媒体链接能解析，抖音 / YouTube / B站等平台链接可能解析不了。'
    : '这一包已带 yt-dlp，抖音 / YouTube / B站等平台链接可以直接解析。',
  '',
  '第一次打开时 Windows 可能提示「未知发布者 / SmartScreen 已保护你的电脑」，',
  '这是因为程序没有付费代码签名。确认来源没问题的话，点「更多信息」→「仍要运行」。',
  '请只保存你自己有权保存的内容。',
].join('\r\n'));

console.log(`打包完成: ${OUT_DIR}`);
if (wantZip) {
  const zipPath = join(ROOT, 'dist', `link-content-downloader-windows-app-v${pkg.version}.zip`);
  await rm(zipPath, { force: true });
  if (process.platform === 'win32') {
    run('7z', ['a', '-tzip', '-mx=5', relative(join(ROOT, 'dist'), zipPath), 'LinkContentDownloader-win32-x64'], join(ROOT, 'dist'));
  } else {
    run('zip', ['-qr', zipPath, 'LinkContentDownloader-win32-x64'], join(ROOT, 'dist'));
  }
  console.log(`ZIP: ${zipPath} (${((await stat(zipPath)).size / 1024 / 1024).toFixed(1)} MB)`);
}
