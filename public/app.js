const input = document.getElementById('linkInput');
const parseBtn = document.getElementById('parseBtn');
const statusEl = document.getElementById('status');
const resultEl = document.getElementById('result');
const titleEl = document.getElementById('resultTitle');
const gridEl = document.getElementById('grid');
const selectAllBtn = document.getElementById('selectAllBtn');
const saveBtn = document.getElementById('saveBtn');
const installCard = document.getElementById('installCard');
const installBtn = document.getElementById('installBtn');
const cookiesCheck = document.getElementById('cookiesCheck');
cookiesCheck.checked = localStorage.getItem('useBrowserCookies') === '1';
cookiesCheck.addEventListener('change', () => localStorage.setItem('useBrowserCookies', cookiesCheck.checked ? '1' : '0'));

let items = [];
let resultTitle = 'download';

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function render() {
  gridEl.innerHTML = '';
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'item';

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (item.thumbnail || item.kind !== 'video') {
      const img = document.createElement('img');
      img.src = item.thumbnail || item.url;
      img.alt = item.label;
      img.loading = 'lazy';
      img.onerror = () => { thumb.textContent = item.label; };
      thumb.appendChild(img);
    } else {
      thumb.textContent = '视频';
    }

    const meta = document.createElement('label');
    meta.className = 'meta';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    checkbox.dataset.id = item.id;
    const label = document.createElement('span');
    label.textContent = item.label;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = item.kind === 'video' ? 'MP4' : item.kind === 'gif' ? 'GIF' : '图片';
    meta.append(checkbox, label, badge);

    card.append(thumb, meta);
    gridEl.appendChild(card);
  }
  resultEl.classList.toggle('hidden', items.length === 0);
}

async function parse() {
  const text = input.value.trim();
  if (!text) return setStatus('先粘一条链接进来嘛。', true);
  parseBtn.disabled = true;
  setStatus('解析中，等等哦…');
  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: text, useBrowserCookies: cookiesCheck.checked }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '解析失败');
    items = data.items || [];
    resultTitle = data.title || 'download';
    titleEl.textContent = resultTitle;
    render();
    setStatus(`解析好啦，一共 ${items.length} 个，勾选后点保存选中。`);
  } catch (err) {
    items = [];
    render();
    setStatus(err.message, true);
  } finally {
    parseBtn.disabled = false;
  }
}

parseBtn.addEventListener('click', parse);
selectAllBtn.addEventListener('click', () => {
  const boxes = [...gridEl.querySelectorAll('input[type="checkbox"]')];
  const allChecked = boxes.every((b) => b.checked);
  boxes.forEach((b) => { b.checked = !allChecked; });
  selectAllBtn.textContent = allChecked ? '全选' : '取消全选';
});

// PWA: offline shell + install hint (hidden inside the desktop app and
// when already launched from the home screen).
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isElectron = /Electron/i.test(navigator.userAgent);
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstall = event;
  if (!isStandalone && !isElectron) {
    installCard.classList.remove('hidden');
    installBtn.classList.remove('hidden');
  }
});
installBtn.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice.catch(() => {});
  deferredInstall = null;
  installCard.classList.add('hidden');
});
if (!isStandalone && !isElectron && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
  installCard.classList.remove('hidden');
}

saveBtn.addEventListener('click', async () => {
  const checkedIds = new Set(
    [...gridEl.querySelectorAll('input[type="checkbox"]:checked')].map((b) => b.dataset.id),
  );
  const selected = items.filter((i) => checkedIds.has(i.id));
  if (!selected.length) return setStatus('先勾选至少一个嘛。', true);
  saveBtn.disabled = true;
  try {
    for (const [index, item] of selected.entries()) {
      setStatus(`正在保存第 ${index + 1} / ${selected.length} 个…`);
      const a = document.createElement('a');
      a.href = `/api/download?url=${encodeURIComponent(item.url)}&name=${encodeURIComponent(`${resultTitle}-${index + 1}`)}`;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
      await new Promise((r) => setTimeout(r, 700));
    }
    setStatus('保存请求发完啦，看看下载列表或相册哦。');
  } finally {
    saveBtn.disabled = false;
  }
});
