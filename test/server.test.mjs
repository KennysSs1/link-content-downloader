import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extractFirstUrl, extractMedia, isPrivateIp, mediaKindFromUrl, sanitizeFilename, downloadFilename, createAppServer, VERSION, normalizeProxy, proxyFromEnv, parseSystemProxy, detectLocalProxy, friendlyYtDlpError, ytDlpAttempts } from '../src/server.mjs';
import { iconPng } from '../src/icons.mjs';

test('extractFirstUrl pulls a link out of share text', () => {
  assert.equal(extractFirstUrl('复制打开 https://example.com/a?b=1 看看'), 'https://example.com/a?b=1');
  assert.equal(extractFirstUrl('没有链接'), null);
});

test('isPrivateIp blocks internal ranges', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.1.1', '::1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('mediaKindFromUrl classifies media', () => {
  assert.equal(mediaKindFromUrl('https://cdn.example.com/a.mp4?x=1'), 'video');
  assert.equal(mediaKindFromUrl('https://cdn.example.com/a.gif'), 'gif');
  assert.equal(mediaKindFromUrl('https://cdn.example.com/a.jpg'), 'image');
  assert.equal(mediaKindFromUrl('https://example.com/page'), null);
});

test('extractMedia reads og tags, video and images, skipping icons', () => {
  const html = `
    <title>示例标题</title>
    <meta property="og:video" content="https://cdn.example.com/movie.mp4">
    <meta property="og:image" content="/cover.jpg">
    <img src="/photo.png">
    <img src="/logo-icon.png">
    <video src="/clip.webm"></video>`;
  const { title, items } = extractMedia(html, 'https://example.com/post/1');
  assert.equal(title, '示例标题');
  assert.deepEqual(items.map((i) => i.url), [
    'https://cdn.example.com/movie.mp4',
    'https://example.com/clip.webm',
    'https://example.com/cover.jpg',
    'https://example.com/photo.png',
  ]);
});

test('sanitizeFilename strips path characters', () => {
  assert.equal(sanitizeFilename('a/b:c*d'), 'a_b_c_d');
  assert.equal(sanitizeFilename(''), 'download');
});

test('downloadFilename falls back when name is empty or only an extension', () => {
  assert.equal(downloadFilename('', 'mp4'), 'download.mp4');
  assert.equal(downloadFilename(null, 'jpg'), 'download.jpg');
  assert.equal(downloadFilename('.mp4', 'mp4'), 'download.mp4');
  assert.equal(downloadFilename('...', 'gif'), 'download.gif');
  assert.equal(downloadFilename('我的视频.mp4', 'mp4'), '我的视频.mp4');
});

test('version is in sync across package.json and server', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
  assert.equal(VERSION, '1.2.7');
});

test('embedded app icons are real PNGs', () => {
  for (const size of [180, 192, 256, 512]) {
    const png = iconPng(size);
    assert.ok(png.length > 1000, String(size));
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  assert.equal(iconPng(999), null);
});

test('PWA manifest, service worker and health endpoint are served', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.deepEqual(health, { ok: true, version: '1.2.7' });

    const manifestRes = await fetch(`${base}/manifest.webmanifest`);
    assert.match(manifestRes.headers.get('content-type'), /manifest\+json/);
    const manifest = await manifestRes.json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.short_name, '链接下载器');
    assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png'));

    const swRes = await fetch(`${base}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.match(await swRes.text(), /offline shell/i);

    const iconRes = await fetch(`${base}/apple-touch-icon.png`);
    assert.equal(iconRes.headers.get('content-type'), 'image/png');
    const icon = Buffer.from(await iconRes.arrayBuffer());
    assert.equal(icon.readUInt32BE(16), 180);

    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /apple-mobile-web-app-capable/);
    assert.match(html, /manifest\.webmanifest/);
  } finally {
    server.close();
  }
});

test('proxy helpers normalize env and system proxy strings', () => {
  assert.equal(normalizeProxy('127.0.0.1:7897'), 'http://127.0.0.1:7897');
  assert.equal(normalizeProxy('socks5://127.0.0.1:1080'), 'socks5://127.0.0.1:1080');
  assert.equal(normalizeProxy('ftp://127.0.0.1:21'), null);
  assert.equal(normalizeProxy(''), null);
  assert.equal(proxyFromEnv({ HTTPS_PROXY: 'http://127.0.0.1:7890' }), 'http://127.0.0.1:7890');
  assert.equal(proxyFromEnv({ LINK_PROXY: '127.0.0.1:7897', HTTPS_PROXY: 'http://127.0.0.1:7890' }), 'http://127.0.0.1:7897');
  assert.equal(proxyFromEnv({}), null);
  assert.equal(parseSystemProxy('PROXY 127.0.0.1:7897; DIRECT'), 'http://127.0.0.1:7897');
  assert.equal(parseSystemProxy('SOCKS5 127.0.0.1:1080'), 'socks5://127.0.0.1:1080');
  assert.equal(parseSystemProxy('DIRECT'), null);
});

test('detectLocalProxy finds a listening local port', async () => {
  const { createServer } = await import('node:net');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    assert.equal(await detectLocalProxy([port]), `http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
});

test('friendlyYtDlpError translates platform blocks into plain Chinese', () => {
  assert.match(friendlyYtDlpError('[youtube] pxIOI3NX3K0: This video is unavailable'), /地区/);
  assert.match(friendlyYtDlpError('Sign in to confirm you’re not a bot'), /机器人/);
  assert.match(friendlyYtDlpError('This is a private video'), /私密/);
  assert.equal(friendlyYtDlpError('some other error'), 'some other error');
});

test('ytDlpAttempts falls back to other players, cookies only when opted in', () => {
  assert.deepEqual(ytDlpAttempts('www.youtube.com', false), [
    [],
    ['--extractor-args', 'youtube:player_client=tv,web_safari,mweb,android_vr'],
  ]);
  const withCookies = ytDlpAttempts('www.youtube.com', true);
  assert.deepEqual(withCookies.slice(2), [
    ['--cookies-from-browser', 'edge'],
    ['--cookies-from-browser', 'chrome'],
    ['--cookies-from-browser', 'firefox'],
  ]);
  assert.deepEqual(ytDlpAttempts('www.bilibili.com', false), [[]]);
});
