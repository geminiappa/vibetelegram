const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

const io = new Server(server, { 
  maxHttpBufferSize: 1e8,
  cors: { origin: "*" }
});

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use(express.static('public'));

app.use('/uploads', express.static(uploadsDir, {
  acceptRanges: true,
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.webm') res.setHeader('Content-Type', 'video/webm');
    else if (ext === '.mp4') res.setHeader('Content-Type', 'video/mp4');
    else if (ext === '.ogg' || ext === '.opus') res.setHeader('Content-Type', 'audio/ogg');
    else if (ext === '.m4a') res.setHeader('Content-Type', 'audio/mp4');
    else if (ext === '.wav') res.setHeader('Content-Type', 'audio/wav');
  }
}));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    let ext = path.extname(file.originalname);
    if (!ext || ext === '.') {
      if (file.mimetype.includes('webm')) ext = '.webm';
      else if (file.mimetype.includes('mp4')) ext = '.mp4';
      else if (file.mimetype.includes('ogg')) ext = '.ogg';
      else ext = '.bin';
    }
    cb(null, `${Date.now()}_${Math.random().toString(36).substring(2, 8)}${ext}`);
  }
});

const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } });

app.post('/upload', upload.single('media'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не выбран' });
  res.json({ url: `/uploads/${req.file.filename}`, mimeType: req.file.mimetype });
});

const users = {}; 

function getPublicProfile(targetUser, viewerUsername) {
  if (!targetUser) return null;
  const p = targetUser.privacy || { online: 'everybody', about: 'everybody' };
  
  let showOnline = p.online === 'everybody' || targetUser.username === viewerUsername;
  let showAbout = p.about === 'everybody' || targetUser.username === viewerUsername;

  return {
    username: targetUser.username,
    name: targetUser.name,
    avatar: targetUser.avatar,
    about: showAbout ? (targetUser.about || '') : '',
    isOnline: showOnline ? targetUser.isOnline : false,
    lastSeen: showOnline ? targetUser.lastSeen : null,
    privacy: targetUser.privacy
  };
}

io.on('connection', (socket) => {
  socket.on('register user', (userData) => {
    if (!userData || !userData.username) return;
    
    socket.username = userData.username;
    const existing = users[userData.username] || {};
    
    users[userData.username] = {
      ...existing,
      socketId: socket.id,
      name: userData.name || userData.username,
      username: userData.username,
      avatar: userData.avatar || '',
      about: userData.about || '',
      privacy: userData.privacy || { online: 'everybody', about: 'everybody' },
      isOnline: true,
      lastSeen: null
    };
    
    io.emit('user status changed', getPublicProfile(users[userData.username], null));
  });

  socket.on('search user', (query) => {
    const q = (query || '').toLowerCase().replace('@', '').trim();
    const searchResult = Object.values(users)
      .filter(u => u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
      .map(u => getPublicProfile(u, socket.username));

    socket.emit('search result', searchResult);
  });

  socket.on('get profile', (username) => {
    const target = users[username];
    if (target) {
      socket.emit('profile data', getPublicProfile(target, socket.username));
    }
  });

  socket.on('private message', (data) => {
    if (!data.toUsername) return;
    const recipient = users[data.toUsername];
    const msgId = data.id || Date.now().toString();

    if (recipient && recipient.isOnline) {
      io.to(recipient.socketId).emit('private message', {
        id: msgId,
        fromUsername: socket.username,
        senderName: data.senderName,
        avatar: data.avatar,
        type: data.type,
        text: data.text,
        url: data.url,
        mimeType: data.mimeType || '',
        time: data.time,
        replyTo: data.replyTo || null
      });
    }
  });

  socket.on('message reaction', (data) => {
    const recipient = users[data.toUsername];
    if (recipient && recipient.isOnline) {
      io.to(recipient.socketId).emit('message reaction', {
        msgId: data.msgId,
        fromUsername: socket.username,
        reaction: data.reaction
      });
    }
  });

  socket.on('mark read', (data) => {
    const sender = users[data.fromUsername];
    if (sender && sender.isOnline) {
      io.to(sender.socketId).emit('messages read', {
        byUsername: socket.username
      });
    }
  });

  socket.on('disconnect', () => {
    if (socket.username && users[socket.username]) {
      users[socket.username].isOnline = false;
      users[socket.username].lastSeen = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      io.emit('user status changed', getPublicProfile(users[socket.username], null));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`[SERVER RUNNING] http://localhost:${PORT}`);
});