if (!process.env.RENDER && !process.env.RAILWAY_ENVIRONMENT) {
  require('./scripts/open-firewall');
}

const express = require('express');const http = require('http');
const path = require('path');
const os = require('os');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true }
});

function isIPv4(net) {
  return net.family === 'IPv4' || net.family === 4;
}

function getLocalHosts(port) {
  const hosts = [`http://localhost:${port}`];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const net of ifaces) {
      if (isIPv4(net) && !net.internal && net.address) {
        hosts.push(`http://${net.address}:${port}`);
      }
    }
  }
  return [...new Set(hosts)];
}

const IS_CLOUD = Boolean(
  process.env.RENDER_EXTERNAL_URL ||
  process.env.RAILWAY_PUBLIC_DOMAIN ||
  process.env.FLY_APP_NAME
);

let publicSiteUrl = process.env.PUBLIC_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null) ||
  null;

function getRequestOrigin(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host');
  if (host) return `${proto}://${host}`.replace(/\/$/, '');
  return null;
}

function isPrivateHost(hostname) {
  if (!hostname) return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  if (/^192\.168\./.test(hostname)) return true;
  if (/^10\./.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(hostname)) return true;
  return false;
}

function buildNetworkInfo(port, req) {
  const currentUrl = getRequestOrigin(req) || publicSiteUrl || `http://localhost:${port}`;

  if (IS_CLOUD || publicSiteUrl) {
    const siteUrl = publicSiteUrl || currentUrl;
    return {
      port,
      localUrl: siteUrl,
      currentUrl: siteUrl,
      lanUrls: [],
      publicUrl: siteUrl,
      links: [{ type: 'public', label: 'Сайт окак (работает всегда)', url: siteUrl }],
      shareUrl: siteUrl,
      allUrls: [siteUrl],
      isCloud: true
    };
  }

  const localUrl = `http://localhost:${port}`;
  const lanUrls = getLocalHosts(port).filter(u => !u.includes('localhost'));
  const links = [];
  const add = (type, label, url) => {
    if (!url || links.some(l => l.url === url)) return;
    links.push({ type, label, url });
  };

  add('current', 'Эта страница (сейчас)', currentUrl);
  add('local', 'На этом компьютере', localUrl);
  lanUrls.forEach(url => add('lan', 'В домашней Wi‑Fi', url));

  let shareUrl = lanUrls[0] || currentUrl;
  try {
    const host = new URL(currentUrl).hostname;
    if (!isPrivateHost(host)) shareUrl = currentUrl;
  } catch { /* keep shareUrl */ }

  return {
    port,
    localUrl,
    currentUrl,
    lanUrls,
    publicUrl: null,
    links,
    shareUrl,
    allUrls: links.map(l => l.url),
    isCloud: false
  };
}

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'okak-secret-change-in-production';

if (IS_CLOUD) {
  app.set('trust proxy', 1);
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const onlineUsers = new Map();

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Сессия истекла, войдите снова' });
  }
}

function getUserById(id) {
  return db.prepare(
    'SELECT id, username, display_name, bio, created_at FROM users WHERE id = ?'
  ).get(id);
}

app.post('/api/register', async (req, res) => {
  const { username, password, displayName } = req.body;
  if (!username?.trim() || !password || password.length < 4) {
    return res.status(400).json({ error: 'Логин и пароль (мин. 4 символа) обязательны' });
  }
  const cleanUsername = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Логин: 3–20 символов, латиница, цифры, _' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
  if (exists) {
    return res.status(409).json({ error: 'Этот логин уже занят' });
  }
  const hash = await bcrypt.hash(password, 10);
  const name = (displayName || cleanUsername).trim().slice(0, 40);
  const result = db.prepare(
    'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)'
  ).run(cleanUsername, hash, name);
  const user = getUserById(result.lastInsertRowid);
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username?.trim().toLowerCase());
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Неверный логин или пароль' });
  }
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({
    token,
    user: { id: user.id, username: user.username, display_name: user.display_name, bio: user.bio }
  });
});

app.get('/api/me', authMiddleware, (req, res) => {
  res.json(getUserById(req.user.id));
});

app.get('/api/users', authMiddleware, (req, res) => {
  const users = db.prepare(`
    SELECT id, username, display_name, bio, created_at
    FROM users WHERE id != ?
    ORDER BY display_name COLLATE NOCASE
  `).all(req.user.id);
  const withOnline = users.map(u => ({
    ...u,
    online: onlineUsers.has(u.id)
  }));
  res.json(withOnline);
});

app.get('/api/network/info', (req, res) => {
  const info = buildNetworkInfo(PORT, req);
  res.json({
    ...info,
    qrUrl: `/api/network/qr.png?url=${encodeURIComponent(info.shareUrl)}`,
    isCloud: info.isCloud
  });
});

app.get('/api/network/qr.png', async (req, res) => {
  const url = req.query.url || buildNetworkInfo(PORT, req).shareUrl;
  try {
    const png = await QRCode.toBuffer(url, { width: 256, margin: 2, errorCorrectionLevel: 'M' });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'Не удалось создать QR' });
  }
});

app.get('/api/network/messages', authMiddleware, (req, res) => {
  const posts = db.prepare(`
    SELECT p.id, p.user_id, p.text, p.created_at,
           u.display_name AS author_name, u.username AS author_username
    FROM network_posts p
    JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at ASC
    LIMIT 300
  `).all();
  res.json(posts);
});

app.post('/api/network/messages', authMiddleware, (req, res) => {
  const text = req.body.text?.trim();
  if (!text) return res.status(400).json({ error: 'Пустое сообщение' });
  const trimmed = text.slice(0, 2000);
  const result = db.prepare(
    'INSERT INTO network_posts (user_id, text) VALUES (?, ?)'
  ).run(req.user.id, trimmed);
  const author = getUserById(req.user.id);
  const post = {
    id: result.lastInsertRowid,
    user_id: req.user.id,
    text: trimmed,
    created_at: new Date().toISOString(),
    author_name: author.display_name,
    author_username: author.username
  };
  io.emit('network:new', post);
  res.json(post);
});

app.get('/api/messages/:userId', authMiddleware, (req, res) => {
  const otherId = parseInt(req.params.userId, 10);
  const messages = db.prepare(`
    SELECT m.id, m.sender_id, m.receiver_id, m.text, m.created_at,
           u.display_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE (m.sender_id = ? AND m.receiver_id = ?)
       OR (m.sender_id = ? AND m.receiver_id = ?)
    ORDER BY m.created_at ASC
    LIMIT 200
  `).all(req.user.id, otherId, otherId, req.user.id);
  res.json(messages);
});

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('Нет токена'));
  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error('Недействительный токен'));
  }
});

io.on('connection', (socket) => {
  const userId = socket.user.id;
  onlineUsers.set(userId, socket.id);
  io.emit('user:online', { userId, online: true });

  socket.on('message:send', (data) => {
    const { receiverId, text } = data;
    if (!receiverId || !text?.trim()) return;
    const trimmed = text.trim().slice(0, 2000);
    const result = db.prepare(
      'INSERT INTO messages (sender_id, receiver_id, text) VALUES (?, ?, ?)'
    ).run(userId, receiverId, trimmed);
    const sender = getUserById(userId);
    const message = {
      id: result.lastInsertRowid,
      sender_id: userId,
      receiver_id: receiverId,
      text: trimmed,
      created_at: new Date().toISOString(),
      sender_name: sender.display_name
    };
    socket.emit('message:new', message);
    const receiverSocket = onlineUsers.get(receiverId);
    if (receiverSocket) {
      io.to(receiverSocket).emit('message:new', message);
    }
  });

  socket.on('typing', ({ receiverId }) => {
    const receiverSocket = onlineUsers.get(receiverId);
    if (receiverSocket) {
      io.to(receiverSocket).emit('typing', { userId });
    }
  });

  socket.on('network:send', (data) => {
    const text = data?.text?.trim();
    if (!text) return;
    const trimmed = text.slice(0, 2000);
    const result = db.prepare(
      'INSERT INTO network_posts (user_id, text) VALUES (?, ?)'
    ).run(userId, trimmed);
    const author = getUserById(userId);
    const post = {
      id: result.lastInsertRowid,
      user_id: userId,
      text: trimmed,
      created_at: new Date().toISOString(),
      author_name: author.display_name,
      author_username: author.username
    };
    io.emit('network:new', post);
  });

  socket.on('disconnect', () => {
    if (onlineUsers.get(userId) === socket.id) {
      onlineUsers.delete(userId);
      io.emit('user:online', { userId, online: false });
    }
  });
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Не найдено' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startPublicTunnel() {
  if (IS_CLOUD || process.env.TUNNEL !== '1') return;
  try {
    const localtunnel = require('localtunnel');
    const tunnel = await localtunnel({ port: PORT });
    publicSiteUrl = tunnel.url;
    console.log('');
    console.log('Публичная ссылка сайта (из любого интернета):');
    console.log(`  ${publicSiteUrl}`);
    console.log('');
    tunnel.on('close', () => { publicSiteUrl = process.env.PUBLIC_URL || null; });
  } catch (err) {
    console.warn('Публичный туннель не запущен:', err.message);
    console.warn('Установите: npm install localtunnel');
    console.warn('Или задайте PUBLIC_URL в переменных окружения');
  }
}

server.listen(PORT, '0.0.0.0', async () => {
  if (IS_CLOUD) {
    console.log('окак в облаке — сайт доступен из любой точки мира:');
    console.log(`  ${publicSiteUrl}`);
    return;
  }
  const info = buildNetworkInfo(PORT, { protocol: 'http', get: (h) => (h === 'host' ? `localhost:${PORT}` : null) });
  console.log(`окак — локально: http://localhost:${PORT}`);
  console.log('Для постоянной ссылки без ПК см. файл КАК-ВЫЛОЖИТЬ-В-ИНТЕРНЕТ.md');
  info.links.forEach(l => console.log(`  [${l.label}] ${l.url}`));
  await startPublicTunnel();
  if (publicSiteUrl && !info.links.some(l => l.url === publicSiteUrl)) {
    console.log(`  [В интернете] ${publicSiteUrl}`);
  }
});
