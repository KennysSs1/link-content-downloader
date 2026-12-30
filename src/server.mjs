import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lookup } from 'node:dns/promises';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { iconPng } from './icons.mjs';

export const VERSION = '1.2.7';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 16 * 1024;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = Number(process.env.MAX_DOWNLOAD_MB || 500) * 1024 * 1024;
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 15000);
const USER_AGENT =
  'Mozilla/5.0 (compatible; LinkContentDownloader/1.2.7; +https://github.com/KennysSs1/link-content-downloader)';

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv', 'm3u8']);
const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp']);
const PLATFORM_HOSTS = [
  'youtube.com', 'youtu.be', 'bilibili.com', 'b23.tv', 'tiktok.com', 'douyin.com',
  'instagram.com', 'threads.net', 'threads.com', 'x.com', 'twitter.com', 'facebook.com', 'fb.watch',
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const ICON_ROUTES = {
  '/apple-touch-icon.png': 180,
  '/icon-180.png': 180,
  '/icon-192.png': 192,
  '/icon-256.png': 256,
  '/icon-512.png': 512,
};

export function isPrivateIp(ip) {
  if (!ip) return true;
  const addr = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (addr === '::1' || addr === '::' || addr.startsWith('fe80:') || addr.startsWith('fc') || addr.startsWith('fd')) {
    return true;
  }
  const mapped = addr.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const v4 = mapped ? mapped[1] : addr;
  const parts = v4.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return addr.includes(':') ? false : true;
  const [a, b] = parts;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

export function extractFirstUrl(text) {
  const match = String(text || '').match(/https?:\/\/[^\s<>"'，。；、）】]+/i);
  return match ? match[0].replace(/[).,;!?]+$/, '') : null;
}

export async function assertPublicUrl(rawUrl, { skipDns = false } = {}) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('链接格式不正确');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('只支持 http / https 链接');
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('不允许访问内网地址');
  }
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    if (isPrivateIp(host)) throw new Error('不允许访问内网地址');
    return url;
  }
  // 走代理时由代理那边解析域名，本机 DNS 可能被污染或返回假地址，不能拿它判生死。
  if (skipDns) return url;
  const records = await lookup(host, { all: true }).catch(() => []);
  if (!records.length) throw new Error('域名解析失败');
  if (records.some((r) => isPrivateIp(r.address))) throw new Error('不允许访问内网地址');
  return url;
}

// ---- 代理：本地版要跟随电脑的代理，不然浏览器能开的站它直连不上 ----

export function normalizeProxy(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol)) return null;
    if (!url.hostname) return null;
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function proxyFromEnv(env = process.env) {
  for (const key of ['LINK_PROXY', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const proxy = normalizeProxy(env[key]);
    if (proxy) return proxy;
  }
  return null;
}

// Electron session.resolveProxy() 返回形如 "PROXY 127.0.0.1:7897; DIRECT"。
export function parseSystemProxy(text) {
  for (const part of String(text || '').split(';')) {
    const match = part.trim().match(/^(PROXY|HTTP|HTTPS|SOCKS5?)\s+(\S+)$/i);
    if (!match) continue;
    const scheme = { PROXY: 'http', HTTP: 'http', HTTPS: 'https', SOCKS: 'socks5', SOCKS5: 'socks5' }[match[1].toUpperCase()];
    const proxy = normalizeProxy(`${scheme}://${match[2]}`);
    if (proxy) return proxy;
  }
  return null;
}

// 常见本地代理软件的混合端口（Clash / v2rayN / sing-box 等）。
const LOCAL_PROXY_PORTS = [7897, 7890, 10809, 1080, 20171, 33210, 7891];
let localProxyPromise = null;

export function detectLocalProxy(ports = LOCAL_PROXY_PORTS) {
  const probe = (port) => new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const done = (ok) => { socket.destroy(); resolve(ok ? `http://127.0.0.1:${port}` : null); };
    socket.setTimeout(300, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
  return (async () => {
    for (const port of ports) {
      const proxy = await probe(port);
      if (proxy) return proxy;
    }
    return null;
  })();
}

function cachedLocalProxy() {
  if (process.env.LINK_LOCAL_PROXY_AUTODETECT === '0') return Promise.resolve(null);
  if (!localProxyPromise) localProxyPromise = detectLocalProxy();
  return localProxyPromise;
}

const dispatcherCache = new Map();
async function proxyDispatcher(proxy) {
  if (!proxy || !/^https?:\/\//i.test(proxy)) return null;
  if (!dispatcherCache.has(proxy)) {
    dispatcherCache.set(proxy, (async () => {
      try {
        const { ProxyAgent } = await import('undici');
        return new ProxyAgent(proxy);
      } catch {
        return null; // 没装 undici 时走不了代理抓取，yt-dlp 那条路仍可用
      }
    })());
  }
  return dispatcherCache.get(proxy);
}

export function mediaKindFromUrl(rawUrl) {
  try {
    const pathname = /^[a-z][a-z0-9+.-]*:/i.test(rawUrl)
      ? new URL(rawUrl).pathname
      : String(rawUrl).split(/[?#]/)[0];
    const ext = extname(pathname).slice(1).toLowerCase();
    if (ext === 'gif') return 'gif';
    if (VIDEO_EXTS.has(ext)) return 'video';
    if (IMAGE_EXTS.has(ext)) return 'image';
  } catch { /* ignore */ }
  return null;
}

export function sanitizeFilename(name, fallback = 'download') {
  const clean = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return clean || fallback;
}

export function downloadFilename(name, ext) {
  const cleanExt = String(ext || '').replace(/^\./, '').toLowerCase() || 'bin';
  const base = sanitizeFilename(name || 'download')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return `${base || 'download'}.${cleanExt}`;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
  return m ? decodeEntities(m[1]) : null;
}

export function extractMedia(html, baseUrl) {
  const items = [];
  const seen = new Set();
  const push = (raw, kind, thumbnail = null) => {
    if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return;
    let url;
    try { url = new URL(decodeEntities(raw), baseUrl).href; } catch { return; }
    const resolvedKind = kind || mediaKindFromUrl(url);
    if (!resolvedKind || seen.has(url)) return;
    seen.add(url);
    items.push({ id: randomUUID(), kind: resolvedKind, url, thumbnail, label: resolvedKind === 'video' ? '视频' : resolvedKind === 'gif' ? 'GIF 动图' : '图片' });
  };

  const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]*>/i);
  const title = (titleMatch && attr(titleMatch[0], 'content')) ||
    decodeEntities((html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || '').trim() || '未命名页面';

  let ogImage = null;
  for (const tag of html.match(/<meta[^>]+>/gi) || []) {
    const key = (attr(tag, 'property') || attr(tag, 'name') || '').toLowerCase();
    const content = attr(tag, 'content');
    if (!content) continue;
    if (['og:video', 'og:video:url', 'og:video:secure_url', 'twitter:player:stream'].includes(key)) push(content, 'video');
    if (['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'].includes(key)) {
      ogImage = ogImage || content;
      push(content, mediaKindFromUrl(content) || 'image');
    }
  }
  for (const tag of html.match(/<(?:video|source|a)\b[^>]*>/gi) || []) {
    const src = attr(tag, 'src') || attr(tag, 'href');
    if (src && mediaKindFromUrl(src)) push(src, null, ogImage ? new URL(decodeEntities(ogImage), baseUrl).href : null);
  }
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const src = attr(tag, 'src') || attr(tag, 'data-src') || (attr(tag, 'srcset') || '').split(',')[0].trim().split(/\s+/)[0];
    if (!src || /(icon|logo|sprite|avatar|emoji|badge|pixel|tracking)/i.test(src)) continue;
    if (mediaKindFromUrl(src)) push(src, null);
  }

  const videos = items.filter((i) => i.kind === 'video').slice(0, 12);
  const rest = items.filter((i) => i.kind !== 'video').slice(0, 20);
  return { title, items: [...videos, ...rest] };
}

async function fetchVia(rawUrl, { maxBytes, timeoutMs, proxy }) {
  let url = await assertPublicUrl(rawUrl, { skipDns: Boolean(proxy) });
  const dispatcher = proxy ? await proxyDispatcher(proxy) : null;
  if (proxy && !dispatcher) throw new Error(`代理 ${proxy} 用不了（只支持 http/https 代理抓取）`);
  for (let hop = 0; hop <= 5; hop += 1) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': USER_AGENT, accept: '*/*' },
      ...(dispatcher ? { dispatcher } : {}),
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location) throw new Error('目标站点返回了无效跳转');
      url = await assertPublicUrl(new URL(location, url).href, { skipDns: Boolean(proxy) });
      continue;
    }
    if (!res.ok) throw new Error(`目标站点返回 ${res.status}，可能需要登录或已失效`);
    const length = Number(res.headers.get('content-length') || 0);
    if (length > maxBytes) throw new Error('文件太大，超过服务端上限');
    return { res, finalUrl: url.href };
  }
  throw new Error('跳转次数太多');
}

export async function fetchPublic(rawUrl, { maxBytes = MAX_PAGE_BYTES, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const proxy = proxyFromEnv();
  try {
    return await fetchVia(rawUrl, { maxBytes, timeoutMs, proxy });
  } catch (err) {
    // 目标站点明确回了话（状态码、跳转、大小）就不再换路重试。
    if (!/fetch failed|timeout|timed out|aborted|ECONN|ENOTFOUND|EAI_AGAIN|域名解析失败/i.test(err.message || '')) throw err;
    if (!proxy) {
      const local = await cachedLocalProxy();
      if (local) {
        try {
          return await fetchVia(rawUrl, { maxBytes, timeoutMs, proxy: local });
        } catch { /* 落到下面统一报错 */ }
      }
    }
    const host = (() => { try { return new URL(rawUrl).hostname; } catch { return '目标站点'; } })();
    throw new Error(`连不上 ${host}：直连被挡住了${proxy ? '，代理也没通' : '，也没探到本地代理'}。如果电脑上开着代理软件，确认它开着、且系统代理已打开，再试一次哦`);
  }
}

async function readLimited(res, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('页面太大，解析不了');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function friendlyYtDlpError(raw) {
  const text = String(raw || '');
  if (/sign in to confirm|not a bot/i.test(text)) return '平台把当前网络当机器人拦住了，换个代理节点，或勾选「用浏览器登录状态」再试试';
  if (/age|inappropriate for some users/i.test(text)) return '这条有年龄限制，不登录看不了';
  if (/private video/i.test(text)) return '这是私密视频，公开链接抓不了';
  if (/this video is unavailable|video unavailable/i.test(text)) return '这条视频在当前网络地区看不了，可能是地区限制、已删除，或需要登录；换个代理节点再试试';
  if (/login required|please log in|sign in/i.test(text)) return '平台要求登录才能看这条';
  return text;
}

// 被平台拦时依次换办法重试：先换 YouTube 播放端，用户勾选后
// 再借浏览器登录状态（cookies 只在本机被 yt-dlp 读取，不上传）。
export function ytDlpAttempts(host, useBrowserCookies) {
  const attempts = [[]];
  if (/(^|\.)youtube\.com$/.test(host) || host === 'youtu.be') {
    attempts.push(['--extractor-args', 'youtube:player_client=tv,web_safari,mweb,android_vr']);
  }
  if (useBrowserCookies) {
    for (const browser of ['edge', 'chrome', 'firefox']) {
      attempts.push(['--cookies-from-browser', browser]);
    }
  }
  return attempts;
}

function runYtDlp(url, proxy, extraArgs = []) {
  return new Promise((resolve) => {
    const bin = process.env.YT_DLP_PATH || 'yt-dlp';
    // YouTube 现在要求抓取工具带 JS 解码组件，不然很多视频抓不到格式。
    // Windows 应用版把 Electron 本体当 Node 用（LINK_JS_RUNTIME），源码版用 PATH 里的 node。
    const jsRuntime = process.env.LINK_JS_RUNTIME ? `node:${process.env.LINK_JS_RUNTIME}` : 'node';
    const args = ['-J', '--no-playlist', '--no-warnings', '--socket-timeout', '15',
      '--js-runtimes', jsRuntime, '--remote-components', 'ejs:github'];
    if (proxy) args.push('--proxy', proxy);
    args.push(...extraArgs, url);
    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...(process.env.LINK_JS_RUNTIME ? { ELECTRON_RUN_AS_NODE: '1' } : {}) },
    });
    let out = '';
    let errText = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ info: null, error: 'yt-dlp 超时' }); }, 60000);
    child.stdout.on('data', (d) => { out += d; if (out.length > 8 * 1024 * 1024) child.kill('SIGKILL'); });
    child.stderr.on('data', (d) => { errText = (errText + d).slice(-2000); });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ info: null, error: err.code === 'ENOENT' ? '没找到 yt-dlp' : err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !out) {
        const lastLine = errText.trim().split(/\r?\n/).filter(Boolean).pop() || '';
        return resolve({ info: null, error: friendlyYtDlpError(lastLine.replace(/^ERROR:\s*/i, '').slice(0, 200)) || `yt-dlp 退出码 ${code}` });
      }
      try { resolve({ info: JSON.parse(out), error: null }); } catch { resolve({ info: null, error: 'yt-dlp 返回看不懂' }); }
    });
  });
}

function itemsFromYtDlp(info) {
  const entries = Array.isArray(info.entries) && info.entries.length ? info.entries : [info];
  const items = [];
  for (const entry of entries.slice(0, 12)) {
    const formats = (entry.formats || []).filter((f) => f.url && f.vcodec !== 'none');
    const withAudio = formats.filter((f) => f.acodec && f.acodec !== 'none');
    const best = [...(withAudio.length ? withAudio : formats)]
      .sort((a, b) => (b.height || 0) - (a.height || 0))[0];
    const url = best?.url || entry.url;
    if (!url) continue;
    items.push({
      id: randomUUID(),
      kind: mediaKindFromUrl(url) === 'gif' ? 'gif' : 'video',
      url,
      thumbnail: entry.thumbnail || null,
      label: best?.height ? `视频 ${best.height}P` : '视频',
    });
    if (entry.thumbnail) {
      items.push({ id: randomUUID(), kind: 'image', url: entry.thumbnail, thumbnail: entry.thumbnail, label: '封面图' });
    }
  }
  return { title: info.title || entries[0]?.title || '未命名', items };
}

export async function parseLink(input, { useBrowserCookies = false } = {}) {
  const raw = extractFirstUrl(input);
  if (!raw) throw new Error('没找到链接，把完整链接粘进来试试');
  const url = await assertPublicUrl(raw, { skipDns: Boolean(proxyFromEnv()) });

  const directKind = mediaKindFromUrl(url.href);
  if (directKind) {
    return {
      title: sanitizeFilename(decodeURIComponent(url.pathname.split('/').pop() || '媒体文件')),
      sourceUrl: url.href,
      items: [{ id: randomUUID(), kind: directKind, url: url.href, thumbnail: directKind === 'video' ? null : url.href, label: directKind === 'video' ? '视频' : directKind === 'gif' ? 'GIF 动图' : '图片' }],
    };
  }

  const host = url.hostname.toLowerCase();
  let ytDlpError = null;
  if (PLATFORM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    let proxy = proxyFromEnv();
    if (!proxy) {
      // 没配系统代理时，探一下本地代理软件的常见端口。
      proxy = await cachedLocalProxy();
    }
    for (const extraArgs of ytDlpAttempts(host, useBrowserCookies)) {
      const result = await runYtDlp(url.href, proxy, extraArgs);
      if (result.info) {
        const parsed = itemsFromYtDlp(result.info);
        if (parsed.items.length) return { ...parsed, sourceUrl: url.href };
      }
      // 保留第一条真原因，后面重试的报错（比如没装某个浏览器）不盖掉它。
      if (!ytDlpError || /机器人|地区|年龄|私密|登录/.test(result.error || '')) {
        ytDlpError = result.error || ytDlpError;
      }
    }
  }

  let fetched;
  try {
    fetched = await fetchPublic(url.href);
  } catch (err) {
    if (ytDlpError) throw new Error(`${err.message}（抓取工具也失败了：${ytDlpError}）`);
    throw err;
  }
  const { res, finalUrl } = fetched;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.startsWith('video/') || contentType.startsWith('image/')) {
    const kind = contentType === 'image/gif' ? 'gif' : contentType.startsWith('video/') ? 'video' : 'image';
    return { title: '媒体文件', sourceUrl: finalUrl, items: [{ id: randomUUID(), kind, url: finalUrl, thumbnail: kind === 'video' ? null : finalUrl, label: kind === 'video' ? '视频' : kind === 'gif' ? 'GIF 动图' : '图片' }] };
  }
  const html = await readLimited(res, MAX_PAGE_BYTES);
  const parsed = extractMedia(html, finalUrl);
  if (!parsed.items.length) {
    throw new Error(ytDlpError
      ? `这条链接没解析出可保存的视频或图片。抓取工具说：${ytDlpError}`
      : '这条链接没解析出可保存的视频或图片，可能需要登录，或平台暂时拦住了');
  }
  return { ...parsed, sourceUrl: finalUrl };
}

const hits = new Map();
function rateLimited(ip, bucket, limit) {
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(key, list);
  return list.length > limit;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function handleDownload(req, res, params) {
  const target = params.get('url');
  if (!target) return sendJson(res, 400, { error: '缺少 url 参数' });
  // 保存大文件不能用解析页面的 15 秒超时，不然下到一半就断。
  const { res: upstream, finalUrl } = await fetchPublic(target, { maxBytes: MAX_DOWNLOAD_BYTES, timeoutMs: 10 * 60 * 1000 });
  const kind = mediaKindFromUrl(finalUrl);
  const ext = extname(new URL(finalUrl).pathname).slice(1).toLowerCase() ||
    (kind === 'video' ? 'mp4' : kind === 'gif' ? 'gif' : 'jpg');
  const filename = downloadFilename(params.get('name'), ext);
  res.writeHead(200, {
    'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    ...(upstream.headers.get('content-length') ? { 'content-length': upstream.headers.get('content-length') } : {}),
  });
  for await (const chunk of upstream.body) res.write(chunk);
  res.end();
}

export function createAppServer() {
  return createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    const url = new URL(req.url, 'http://localhost');
    const ip = req.socket.remoteAddress || 'unknown';
    try {
      if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, version: VERSION });
      if (url.pathname === '/api/parse' && req.method === 'POST') {
        if (rateLimited(ip, 'parse', 30)) return sendJson(res, 429, { error: '解析太频繁啦，歇一分钟再试' });
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > MAX_BODY_BYTES) return sendJson(res, 413, { error: '内容太长啦' });
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        return sendJson(res, 200, await parseLink(body.url || body.text || '', { useBrowserCookies: body.useBrowserCookies === true }));
      }
      if (url.pathname === '/api/download' && req.method === 'GET') {
        if (rateLimited(ip, 'download', 60)) return sendJson(res, 429, { error: '下载太频繁啦，歇一分钟再试' });
        return await handleDownload(req, res, url.searchParams);
      }
      if (req.method !== 'GET') return sendJson(res, 405, { error: '不支持这个请求方式' });
      if (ICON_ROUTES[url.pathname]) {
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
        return res.end(iconPng(ICON_ROUTES[url.pathname]));
      }
      const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
      const filePath = normalize(join(PUBLIC_DIR, pathname));
      if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: '禁止访问' });
      const data = await readFile(filePath).catch(() => null);
      if (!data) return sendJson(res, 404, { error: '页面不存在' });
      res.writeHead(200, {
        'content-type': MIME[extname(filePath)] || 'application/octet-stream',
        ...(pathname === '/sw.js' ? { 'cache-control': 'no-cache', 'service-worker-allowed': '/' } : {}),
      });
      return res.end(data);
    } catch (err) {
      return sendJson(res, 400, { error: err.message || '出错啦，再试一次' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createAppServer().listen(PORT, () => {
    console.log(`链接内容下载器已启动: http://localhost:${PORT}`);
  });
}
