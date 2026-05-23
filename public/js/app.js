const token = localStorage.getItem('okak_token');
const storedUser = JSON.parse(localStorage.getItem('okak_user') || 'null');

if (!token || !storedUser) {
  window.location.href = '/';
}

document.getElementById('my-name').textContent = storedUser.display_name;
document.getElementById('logout-btn').addEventListener('click', () => {
  localStorage.removeItem('okak_token');
  localStorage.removeItem('okak_user');
  window.location.href = '/';
});

const socket = io({ auth: { token } });

const usersList = document.getElementById('users-list');
const chatEmpty = document.getElementById('chat-empty');
const chatActive = document.getElementById('chat-active');
const privateChatWrap = document.getElementById('private-chat-wrap');
const networkChat = document.getElementById('network-chat');
const chatTitle = document.getElementById('chat-title');
const chatStatus = document.getElementById('chat-status');
const messagesEl = document.getElementById('messages');
const messageForm = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');
const typingIndicator = document.getElementById('typing-indicator');
const networkMessages = document.getElementById('network-messages');
const networkForm = document.getElementById('network-form');
const networkInput = document.getElementById('network-input');
const shareUrlInput = document.getElementById('share-url-input');
const networkPanel = document.getElementById('network-panel');
const privatePanel = document.getElementById('private-panel');
const copyUrlBtn = document.getElementById('copy-url-btn');

let users = [];
let activeUserId = null;
let typingTimeout = null;
let mode = 'network';
let networkUrlList = [];

const headers = () => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json'
});

async function api(path, options = {}) {
  const res = await fetch(path, { headers: headers(), ...options });
  if (res.status === 401) {
    localStorage.clear();
    window.location.href = '/';
    return null;
  }
  return res.json();
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function initials(name) {
  return (name || '?').slice(0, 1).toUpperCase();
}

function formatTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function setMode(next) {
  mode = next;
  document.querySelectorAll('.sidebar-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.mode === next);
  });
  networkPanel.classList.toggle('hidden', next !== 'network');
  privatePanel.classList.toggle('hidden', next !== 'private');
  networkChat.classList.toggle('hidden', next !== 'network');
  privateChatWrap.classList.toggle('hidden', next !== 'private');
  if (next === 'network') networkInput.focus();
}

document.querySelectorAll('.sidebar-tab').forEach(tab => {
  tab.addEventListener('click', () => setMode(tab.dataset.mode));
});

function renderUsers() {
  if (!users.length) {
    usersList.innerHTML = '<p class="muted">Пока никого нет — поделитесь ссылкой из вкладки «Сеть»</p>';
    return;
  }
  usersList.innerHTML = users.map(u => `
    <button type="button" class="user-item ${u.id === activeUserId ? 'active' : ''}" data-id="${u.id}">
      <div class="user-avatar">${initials(u.display_name)}</div>
      <div class="user-info">
        <strong>${escapeHtml(u.display_name)}</strong>
        <span>@${escapeHtml(u.username)}</span>
      </div>
      <span class="online-dot ${u.online ? 'on' : ''}" title="${u.online ? 'в сети' : 'не в сети'}"></span>
    </button>
  `).join('');

  usersList.querySelectorAll('.user-item').forEach(btn => {
    btn.addEventListener('click', () => selectUser(parseInt(btn.dataset.id, 10)));
  });
}

function appendPrivateMessage(msg, scroll = true) {
  const isMe = msg.sender_id === storedUser.id;
  const el = document.createElement('div');
  el.className = `msg ${isMe ? 'me' : 'them'}`;
  el.innerHTML = `${escapeHtml(msg.text)}<time>${formatTime(msg.created_at)}</time>`;
  messagesEl.appendChild(el);
  if (scroll) messagesEl.scrollTop = messagesEl.scrollHeight;
}

function appendNetworkPost(post, scroll = true) {
  const isMe = post.user_id === storedUser.id;
  const el = document.createElement('div');
  el.className = `network-post ${isMe ? 'me' : ''}`;
  el.dataset.id = post.id;
  el.innerHTML = `
    <div class="network-post-head">
      <span class="network-avatar">${initials(post.author_name)}</span>
      <strong>${escapeHtml(post.author_name)}</strong>
      <span class="muted">@${escapeHtml(post.author_username)}</span>
      <time>${formatTime(post.created_at)}</time>
    </div>
    <p class="network-post-text">${escapeHtml(post.text)}</p>
  `;
  networkMessages.appendChild(el);
  if (scroll) networkMessages.scrollTop = networkMessages.scrollHeight;
}

async function loadNetworkMessages() {
  const posts = await api('/api/network/messages');
  networkMessages.innerHTML = '';
  if (posts?.length) {
    posts.forEach(p => appendNetworkPost(p, false));
  } else {
    networkMessages.innerHTML = '<p class="muted network-hint">Пока тихо. Напишите первым — увидят все в сети.</p>';
  }
  networkMessages.scrollTop = networkMessages.scrollHeight;
}

async function loadNetworkInfo() {
  const info = await fetch('/api/network/info').then(r => r.json()).catch(() => null);
  if (!info) return;
  const share = info.currentUrl || info.shareUrl || window.location.origin;
  networkUrlList = info.allUrls || info.lanUrls || [share];
  if (shareUrlInput) shareUrlInput.value = share;
  const qr = document.getElementById('app-share-qr');
  if (qr && share) qr.src = `/api/network/qr.png?url=${encodeURIComponent(info.shareUrl || share)}`;
}

if (shareUrlInput) {
  shareUrlInput.addEventListener('click', () => {
    shareUrlInput.select();
    shareUrlInput.setSelectionRange(0, shareUrlInput.value.length);
  });
  shareUrlInput.addEventListener('focus', () => shareUrlInput.select());
}

copyUrlBtn.addEventListener('click', () => {
  selectAndCopy(shareUrlInput, copyUrlBtn, 'Копировать');
});

async function selectUser(userId) {
  activeUserId = userId;
  const user = users.find(u => u.id === userId);
  if (!user) return;

  renderUsers();
  chatEmpty.classList.add('hidden');
  chatActive.classList.remove('hidden');
  chatTitle.textContent = user.display_name;
  chatStatus.textContent = user.online ? 'в сети' : 'не в сети';
  chatStatus.className = `status ${user.online ? 'online' : ''}`;

  messagesEl.innerHTML = '<p class="muted">Загрузка...</p>';
  const messages = await api(`/api/messages/${userId}`);
  messagesEl.innerHTML = '';
  if (messages) messages.forEach(m => appendPrivateMessage(m, false));
  messagesEl.scrollTop = messagesEl.scrollHeight;
  messageInput.focus();
}

async function loadUsers() {
  const data = await api('/api/users');
  if (data) {
    users = data;
    renderUsers();
    if (activeUserId) {
      const u = users.find(x => x.id === activeUserId);
      if (u) {
        chatStatus.textContent = u.online ? 'в сети' : 'не в сети';
        chatStatus.className = `status ${u.online ? 'online' : ''}`;
      }
    }
  }
}

networkForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = networkInput.value.trim();
  if (!text) return;
  networkInput.value = '';
  socket.emit('network:send', { text });
});

messageForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text || !activeUserId) return;
  socket.emit('message:send', { receiverId: activeUserId, text });
  messageInput.value = '';
});

messageInput.addEventListener('input', () => {
  if (!activeUserId) return;
  socket.emit('typing', { receiverId: activeUserId });
});

socket.on('network:new', (post) => {
  const hint = networkMessages.querySelector('.network-hint');
  if (hint) hint.remove();
  if (networkMessages.querySelector(`[data-id="${post.id}"]`)) return;
  appendNetworkPost(post);
});

socket.on('message:new', (msg) => {
  const partnerId = msg.sender_id === storedUser.id ? msg.receiver_id : msg.sender_id;
  if (partnerId === activeUserId) appendPrivateMessage(msg);
});

socket.on('user:online', ({ userId, online }) => {
  const u = users.find(x => x.id === userId);
  if (u) u.online = online;
  renderUsers();
  if (activeUserId === userId) {
    chatStatus.textContent = online ? 'в сети' : 'не в сети';
    chatStatus.className = `status ${online ? 'online' : ''}`;
  }
});

socket.on('typing', ({ userId }) => {
  if (userId !== activeUserId) return;
  typingIndicator.classList.remove('hidden');
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => typingIndicator.classList.add('hidden'), 2000);
});

socket.on('connect_error', () => {
  localStorage.clear();
  window.location.href = '/';
});

loadNetworkInfo();
loadNetworkMessages();
loadUsers();
