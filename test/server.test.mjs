import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFirstUrl, extractMedia, isPrivateIp, mediaKindFromUrl, sanitizeFilename, downloadFilename } from '../src/server.mjs';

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
