const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { promisify } = require('util');
const path = require('path');
const { Pool } = require('pg');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true }, maxHttpBufferSize: 1e6 });
const PORT = Number(process.env.PORT || 3000);
const DATABASE_URL = process.env.DATABASE_URL;
let pool = null;

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

if (DATABASE_URL) {
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const key = await scrypt(password, parts[0], 64);
  const expected = Buffer.from(parts[1], 'hex');
  return expected.length === key.length && crypto.timingSafeEqual(key, expected);
}

async function initDb() {
  if (!pool) return;
  await pool.query('SELECT 1');
  await pool.query(
    'CREATE TABLE IF NOT EXISTS exlent_users (' +
    'id UUID PRIMARY KEY, username VARCHAR(32) NOT NULL UNIQUE, ' +
    'display_name VARCHAR(60) NOT NULL, password_hash TEXT NOT NULL, ' +
    'avatar_url TEXT NOT NULL DEFAULT \\'\\', bio VARCHAR(160) NOT NULL DEFAULT \\'\\', ' +
    'created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW())'
  );
  await pool.query(
    'CREATE TABLE IF NOT EXISTS exlent_sessions (' +
    'token_hash CHAR(64) PRIMARY KEY, user_id UUID NOT NULL REFERENCES exlent_users(id) ON DELETE CASCADE, ' +
    'created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
  );
  await pool.query(
    'CREATE TABLE IF NOT EXISTS exlent_conversations (' +
    'id UUID PRIMARY KEY, type VARCHAR(16) NOT NULL DEFAULT \\'dm\\', title VARCHAR(80), ' +
    'created_by UUID REFERENCES exlent_users(id) ON DELETE SET NULL, ' +
    'created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
  );
  await pool.query(
    'CREATE TABLE IF NOT EXISTS exlent_conversation_members (' +
    'conversation_id UUID NOT NULL REFERENCES exlent_conversations(id) ON DELETE CASCADE, ' +
    'user_id UUID NOT NULL REFERENCES exlent_users(id) ON DELETE CASCADE, ' +
    'role VARCHAR(16) NOT NULL DEFAULT \\'member\\', joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), ' +
    'PRIMARY KEY (conversation_id, user_id))'
  );
  await pool.query(
    'CREATE TABLE IF NOT EXISTS exlent_messages (' +
    'id UUID PRIMARY KEY, conversation_id UUID NOT NULL REFERENCES exlent_conversations(id) ON DELETE CASCADE, ' +
    'sender_id UUID NOT NULL REFERENCES exlent_users(id) ON DELETE CASCADE, content TEXT NOT NULL, ' +
    'created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), edited_at TIMESTAMPTZ, read_at TIMESTAMPTZ)'
  );
  await pool.query('CREATE INDEX IF NOT EXISTS exlent_members_user_idx ON exlent_conversation_members(user_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS exlent_messages_chat_idx ON exlent_messages(conversation_id, created_at DESC)');
  await pool.query('CREATE INDEX IF NOT EXISTS exlent_messages_unread_idx ON exlent_messages(conversation_id, read_at) WHERE read_at IS NULL');
}

function requireDatabase(req, res, next) {
  if (!pool) return res.status(503).json({ error: 'База данных EXLENT ещё не подключена. Добавьте DATABASE_URL от Neon.' });
  next();
}

async function requireAuth(req, res, next) {
  try {
    if (!pool) return res.status(503).json({ error: 'База данных не подключена.' });
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Требуется авторизация.' });
    const result = await pool.query(
      'SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio, u.created_at, u.last_seen ' +
      'FROM exlent_sessions s JOIN exlent_users u ON u.id=s.user_id WHERE s.token_hash=$1',
      [hashToken(token)]
    );
    if (!result.rowCount) return res.status(401).json({ error: 'Сессия истекла. Войдите снова.' });
    req.user = result.rows[0];
    req.tokenHash = hashToken(token);
    pool.query('UPDATE exlent_users SET last_seen=NOW() WHERE id=$1', [req.user.id]).catch(() => {});
    next();
  } catch (error) {
    next(error);
  }
}

async function makeSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('INSERT INTO exlent_sessions(token_hash,user_id) VALUES($1,$2)', [hashToken(token), userId]);
  return token;
}

function profile(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || '',
    bio: row.bio || '',
    lastSeen: row.last_seen
  };
}

app.get('/api/health', async (req, res) => {
  if (!pool) return res.json({ ok: true, database: 'not_configured', service: 'EXLENT' });
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected', service: 'EXLENT' });
  } catch (error) {
    res.status(503).json({ ok: false, database: 'error' });
  }
});

app.post('/api/auth/register', requireDatabase, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
  const displayName = String(req.body.displayName || '').trim();
  const password = String(req.body.password || '');
  if (!/^[a-z0-9_]{3,32}$/.test(username)) return res.status(400).json({ error: 'Логин: 3–32 символа, латиница, цифры и _.' });
  if (displayName.length < 2 || displayName.length > 60) return res.status(400).json({ error: 'Имя должно содержать от 2 до 60 символов.' });
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Пароль должен быть не короче 8 символов.' });
  const passwordHash = await hashPassword(password);
  const id = crypto.randomUUID();
  try {
    await pool.query(
      'INSERT INTO exlent_users(id,username,display_name,password_hash) VALUES($1,$2,$3,$4)',
      [id, username, displayName, passwordHash]
    );
    const token = await makeSession(id);
    const user = (await pool.query('SELECT * FROM exlent_users WHERE id=$1', [id])).rows[0];
    res.status(201).json({ token, user: profile(user) });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Этот @логин уже занят.' });
    throw error;
  }
});

app.post('/api/auth/login', requireDatabase, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
  const password = String(req.body.password || '');
  const result = await pool.query('SELECT * FROM exlent_users WHERE username=$1', [username]);
  if (!result.rowCount || !(await verifyPassword(password, result.rows[0].password_hash))) {
    return res.status(401).json({ error: 'Неверный логин или пароль.' });
  }
  const token = await makeSession(result.rows[0].id);
  res.json({ token, user: profile(result.rows[0]) });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: profile(req.user) }));

app.patch('/api/me', requireAuth, async (req, res) => {
  const displayName = String(req.body.displayName || '').trim();
  const bio = String(req.body.bio || '').trim().slice(0, 160);
  const avatarUrl = String(req.body.avatarUrl || '').trim().slice(0, 500);
  if (displayName.length < 2 || displayName.length > 60) return res.status(400).json({ error: 'Проверьте имя профиля.' });
  const result = await pool.query(
    'UPDATE exlent_users SET display_name=$1,bio=$2,avatar_url=$3 WHERE id=$4 RETURNING *',
    [displayName, bio, avatarUrl, req.user.id]
  );
  res.json({ user: profile(result.rows[0]) });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM exlent_sessions WHERE token_hash=$1', [req.tokenHash]);
  res.json({ ok: true });
});

app.get('/api/users/search', requireAuth, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().replace(/^@/, '');
  if (q.length < 2) return res.json({ users: [] });
  const result = await pool.query(
    'SELECT id,username,display_name,avatar_url,bio,last_seen FROM exlent_users ' +
    'WHERE id<>$1 AND (username ILIKE $2 OR display_name ILIKE $2) ORDER BY username LIMIT 20',
    [req.user.id, '%' + q + '%']
  );
  res.json({ users: result.rows.map(profile) });
});

app.get('/api/chats', requireAuth, async (req, res) => {
  const result = await pool.query(
    'SELECT c.id,c.type,c.title,c.updated_at,' +
    'u.id AS peer_id,u.username AS peer_username,u.display_name AS peer_display_name,' +
    'u.avatar_url AS peer_avatar_url,u.last_seen AS peer_last_seen,' +
    'm.content AS last_message,m.created_at AS last_message_at,' +
    '(SELECT COUNT(*)::int FROM exlent_messages unread WHERE unread.conversation_id=c.id ' +
    'AND unread.sender_id<>$1 AND unread.read_at IS NULL) AS unread_count ' +
    'FROM exlent_conversations c ' +
    'JOIN exlent_conversation_members mine ON mine.conversation_id=c.id AND mine.user_id=$1 ' +
    'LEFT JOIN exlent_conversation_members peer ON peer.conversation_id=c.id AND peer.user_id<>$1 ' +
    'LEFT JOIN exlent_users u ON u.id=peer.user_id ' +
    'LEFT JOIN LATERAL (SELECT content,created_at FROM exlent_messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) m ON TRUE ' +
    'ORDER BY COALESCE(m.created_at,c.updated_at) DESC',
    [req.user.id]
  );
  res.json({ chats: result.rows.map((row) => ({
    id: row.id, type: row.type, title: row.title,
    peer: row.peer_id ? {
      id: row.peer_id, username: row.peer_username, displayName: row.peer_display_name,
      avatarUrl: row.peer_avatar_url || '', lastSeen: row.peer_last_seen
    } : null,
    lastMessage: row.last_message || '', lastMessageAt: row.last_message_at,
    unreadCount: row.unread_count
  })) });
});

app.post('/api/chats', requireAuth, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
  const found = await pool.query('SELECT id,username,display_name,avatar_url,bio,last_seen FROM exlent_users WHERE username=$1', [username]);
  if (!found.rowCount) return res.status(404).json({ error: 'Пользователь не найден.' });
  const peer = found.rows[0];
  if (peer.id === req.user.id) return res.status(400).json({ error: 'Нельзя открыть диалог с самим собой.' });
  const existing = await pool.query(
    'SELECT c.id FROM exlent_conversations c WHERE c.type=\\'dm\\' ' +
    'AND EXISTS (SELECT 1 FROM exlent_conversation_members m WHERE m.conversation_id=c.id AND m.user_id=$1) ' +
    'AND EXISTS (SELECT 1 FROM exlent_conversation_members m WHERE m.conversation_id=c.id AND m.user_id=$2) LIMIT 1',
    [req.user.id, peer.id]
  );
  let conversationId;
  if (existing.rowCount) {
    conversationId = existing.rows[0].id;
  } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      conversationId = crypto.randomUUID();
      await client.query('INSERT INTO exlent_conversations(id,type,created_by) VALUES($1,\\'dm\\',$2)', [conversationId, req.user.id]);
      await client.query('INSERT INTO exlent_conversation_members(conversation_id,user_id,role) VALUES($1,$2,\\'member\\'),($1,$3,\\'member\\')', [conversationId, req.user.id, peer.id]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  res.json({ chat: { id: conversationId, type: 'dm', peer: profile(peer) } });
});

async function isMember(conversationId, userId) {
  const result = await pool.query(
    'SELECT 1 FROM exlent_conversation_members WHERE conversation_id=$1 AND user_id=$2',
    [conversationId, userId]
  );
  return result.rowCount > 0;
}

app.get('/api/chats/:id/messages', requireAuth, async (req, res) => {
  if (!(await isMember(req.params.id, req.user.id))) return res.status(403).json({ error: 'Нет доступа к этому чату.' });
  const result = await pool.query(
    'SELECT m.id,m.conversation_id,m.sender_id,m.content,m.created_at,m.read_at,' +
    'u.username AS sender_username,u.display_name AS sender_name,u.avatar_url AS sender_avatar ' +
    'FROM exlent_messages m JOIN exlent_users u ON u.id=m.sender_id ' +
    'WHERE m.conversation_id=$1 ORDER BY m.created_at DESC LIMIT 100',
    [req.params.id]
  );
  await pool.query(
    'UPDATE exlent_messages SET read_at=NOW() WHERE conversation_id=$1 AND sender_id<>$2 AND read_at IS NULL',
    [req.params.id, req.user.id]
  );
  res.json({ messages: result.rows.reverse().map((m) => ({
    id: m.id, conversationId: m.conversation_id, senderId: m.sender_id,
    senderUsername: m.sender_username, senderName: m.sender_name, senderAvatar: m.sender_avatar || '',
    content: m.content, createdAt: m.created_at, readAt: m.read_at
  })) });
});

app.post('/api/chats/:id/messages', requireAuth, async (req, res) => {
  if (!(await isMember(req.params.id, req.user.id))) return res.status(403).json({ error: 'Нет доступа к этому чату.' });
  const content = String(req.body.content || '').trim();
  if (!content || content.length > 4000) return res.status(400).json({ error: 'Сообщение должно быть от 1 до 4000 символов.' });
  const id = crypto.randomUUID();
  const result = await pool.query(
    'INSERT INTO exlent_messages(id,conversation_id,sender_id,content) VALUES($1,$2,$3,$4) ' +
    'RETURNING id,conversation_id,sender_id,content,created_at,read_at',
    [id, req.params.id, req.user.id, content]
  );
  await pool.query('UPDATE exlent_conversations SET updated_at=NOW() WHERE id=$1', [req.params.id]);
  const message = {
    id, conversationId: req.params.id, senderId: req.user.id,
    senderUsername: req.user.username, senderName: req.user.display_name,
    senderAvatar: req.user.avatar_url || '', content,
    createdAt: result.rows[0].created_at, readAt: null
  };
  io.to('chat:' + req.params.id).emit('message:new', message);
  res.status(201).json({ message });
});

app.post('/api/chats/:id/read', requireAuth, async (req, res) => {
  if (!(await isMember(req.params.id, req.user.id))) return res.status(403).json({ error: 'Нет доступа к этому чату.' });
  await pool.query(
    'UPDATE exlent_messages SET read_at=NOW() WHERE conversation_id=$1 AND sender_id<>$2 AND read_at IS NULL',
    [req.params.id, req.user.id]
  );
  io.to('chat:' + req.params.id).emit('chat:read', { chatId: req.params.id, by: req.user.id });
  res.json({ ok: true });
});

io.use(async (socket, next) => {
  try {
    if (!pool) return next(new Error('DATABASE_NOT_CONFIGURED'));
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next(new Error('UNAUTHORIZED'));
    const result = await pool.query(
      'SELECT u.id,u.username,u.display_name FROM exlent_sessions s JOIN exlent_users u ON u.id=s.user_id WHERE s.token_hash=$1',
      [hashToken(token)]
    );
    if (!result.rowCount) return next(new Error('UNAUTHORIZED'));
    socket.user = result.rows[0];
    next();
  } catch (error) {
    next(error);
  }
});

io.on('connection', async (socket) => {
  const user = socket.user;
  socket.join('user:' + user.id);
  const memberships = await pool.query('SELECT conversation_id FROM exlent_conversation_members WHERE user_id=$1', [user.id]);
  memberships.rows.forEach((row) => socket.join('chat:' + row.conversation_id));
  socket.on('typing:start', (chatId) => {
    if (socket.rooms.has('chat:' + chatId)) socket.to('chat:' + chatId).emit('typing', { chatId, userId: user.id, name: user.display_name, active: true });
  });
  socket.on('typing:stop', (chatId) => {
    if (socket.rooms.has('chat:' + chatId)) socket.to('chat:' + chatId).emit('typing', { chatId, userId: user.id, active: false });
  });
});

app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get(/.*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Внутренняя ошибка EXLENT.' });
});

async function start() {
  if (pool) {
    try {
      await initDb();
      console.log('Neon PostgreSQL connected; EXLENT schema is ready.');
    } catch (error) {
      console.error('Database initialization failed:', error.message);
      process.exit(1);
    }
  } else {
    console.warn('DATABASE_URL is not set. UI will load, but account features are disabled.');
  }
  server.listen(PORT, '0.0.0.0', () => console.log('EXLENT listening on ' + PORT));
}

start();
