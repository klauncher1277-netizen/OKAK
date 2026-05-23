const token = localStorage.getItem('okak_token');
if (token) {
  window.location.href = '/app.html';
}

const tabs = document.querySelectorAll('.tab');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const errorEl = document.getElementById('auth-error');
const shareUrlInput = document.getElementById('share-url-input');
const shareQr = document.getElementById('share-qr');
const copyShareBtn = document.getElementById('copy-share-btn');
const shareHint = document.getElementById('share-hint');
const authNetwork = document.getElementById('auth-network');
const authNetworkToggle = document.getElementById('auth-network-toggle');
const siteLinksList = document.getElementById('site-links-list');

let shareUrl = window.location.origin;

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const isLogin = tab.dataset.tab === 'login';
    loginForm.classList.toggle('active', isLogin);
    registerForm.classList.toggle('active', !isLogin);
    hideError();
  });
});

function showError(msg) {
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
}

function hideError() {
  errorEl.classList.add('hidden');
}

async function handleAuth(url, body) {
  hideError();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) {
    showError(data.error || 'Ошибка');
    return;
  }
  localStorage.setItem('okak_token', data.token);
  localStorage.setItem('okak_user', JSON.stringify(data.user));
  window.location.href = '/app.html';
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(loginForm);
  await handleAuth('/api/login', {
    username: fd.get('username'),
    password: fd.get('password')
  });
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(registerForm);
  await handleAuth('/api/register', {
    username: fd.get('username'),
    password: fd.get('password'),
    displayName: fd.get('displayName')
  });
});

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function setShareUrl(url) {
  shareUrl = url;
  shareUrlInput.value = url;
}

function renderSiteLinks(links, currentOrigin) {
  siteLinksList.innerHTML = links.map(link => {
    const isHere = link.url.replace(/\/$/, '') === currentOrigin.replace(/\/$/, '');
    return `<li class="${isHere ? 'is-current' : ''}">
      <span class="site-link-label">${escapeHtml(link.label)}</span>
      <a href="${escapeHtml(link.url)}">${escapeHtml(link.url)}</a>
      ${isHere ? '<span class="site-link-badge">вы здесь</span>' : ''}
    </li>`;
  }).join('');
}

async function loadShareUrl() {
  try {
    const res = await fetch('/api/network/info');
    const data = await res.json();
    const currentOrigin = window.location.origin;
    const authNote = document.getElementById('auth-note');

    renderSiteLinks(data.links || [], currentOrigin);

    const currentLink = data.links?.find(l => l.url.replace(/\/$/, '') === currentOrigin.replace(/\/$/, ''));
    setShareUrl(currentLink?.url || data.shareUrl || data.currentUrl || currentOrigin);

    shareQr.src = `/api/network/qr.png?url=${encodeURIComponent(data.shareUrl || shareUrl)}&t=${Date.now()}`;

    if (data.isCloud && authNote) {
      authNote.innerHTML = 'Сайт работает <strong>в облаке</strong> — открывайте эту ссылку из любой точки мира, ПК можно не включать.';
      authNetwork.classList.add('hidden');
    } else if (data.publicUrl) {
      shareHint.textContent = `Публичный сайт: ${data.publicUrl}`;
      shareHint.classList.remove('hidden');
    } else if (!data.lanUrls?.length) {
      shareHint.textContent = 'Постоянная ссылка без ПК: см. файл КАК-ВЫЛОЖИТЬ-В-ИНТЕРНЕТ.md в папке okak.';
      shareHint.classList.remove('hidden');
    } else {
      shareHint.classList.add('hidden');
    }
  } catch {
    setShareUrl(window.location.origin);
    siteLinksList.innerHTML = `<li><a href="${escapeHtml(window.location.origin)}">${escapeHtml(window.location.origin)}</a></li>`;
  }
}

shareUrlInput.addEventListener('click', () => {
  shareUrlInput.select();
  shareUrlInput.setSelectionRange(0, shareUrlInput.value.length);
});

shareUrlInput.addEventListener('focus', () => shareUrlInput.select());

copyShareBtn.addEventListener('click', () => {
  selectAndCopy(shareUrlInput, copyShareBtn, 'Копировать');
});

authNetworkToggle.addEventListener('click', () => {
  const collapsed = authNetwork.classList.toggle('is-collapsed');
  authNetworkToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
});

loadShareUrl();
