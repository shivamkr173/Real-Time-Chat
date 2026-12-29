const http = require('http');
const express = require('express');
const cors = require('cors');
const WebSocket = require('ws');
const {
  getDb,
  saveDb,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  addAuditLog,
  sanitizeUser,
  getDmKey,
  filterProfanity,
} = require('./store');

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Active connections
// rooms: Map<roomName, Set<{ ws, username }>>
const rooms = new Map();
// clients: Map<ws, { username, role, room }>
const clients = new Map();
// userSockets: Map<username, Set<ws>>
const userSockets = new Map();

function isUserOnline(username) {
  const set = userSockets.get(username);
  if (!set) return false;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

function getOnlineUsernames() {
  const online = [];
  for (const [uname, set] of userSockets.entries()) {
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        online.push(uname);
        break;
      }
    }
  }
  return online;
}

function sendTo(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function sendToUsername(username, data) {
  const set = userSockets.get(username);
  if (!set) return;
  const msg = JSON.stringify(data);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function getRoomUsers(room) {
  const names = new Set();
  for (const u of rooms.get(room) || []) {
    names.add(u.username);
  }
  return [...names];
}

function broadcastToRoom(room, data, excludeWs = null) {
  const roomSet = rooms.get(room);
  if (!roomSet) return;
  const msg = JSON.stringify(data);
  roomSet.forEach(({ ws }) => {
    if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  });
}

function broadcastToAll(data) {
  const msg = JSON.stringify(data);
  for (const ws of clients.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function sendToUserInRoom(room, targetUsername, data) {
  const roomSet = rooms.get(room);
  if (!roomSet) return false;
  let sent = false;
  for (const u of roomSet) {
    if (u.username === targetUsername && u.ws.readyState === WebSocket.OPEN) {
      sendTo(u.ws, data);
      sent = true;
    }
  }
  return sent;
}

function broadcastUserList(room) {
  const users = getRoomUsers(room);
  broadcastToRoom(room, { type: 'USERS', users, room });
}

function notifyFriendsPresence(username, online) {
  const db = getDb();
  const user = db.users[username];
  if (!user) return;
  for (const friend of user.friends || []) {
    sendToUsername(friend, {
      type: 'FRIEND_PRESENCE',
      username,
      online,
    });
  }
}

function syncUserFriendState(username) {
  const db = getDb();
  const user = db.users[username];
  if (!user) return;
  const friendsDetailed = (user.friends || []).map((fname) => {
    const f = db.users[fname];
    return {
      username: fname,
      online: isUserOnline(fname),
      publicKey: f?.publicKey || null,
    };
  });
  sendToUsername(username, {
    type: 'FRIENDS_SYNC',
    friends: friendsDetailed,
    incomingRequests: user.incomingRequests || [],
    outgoingRequests: user.outgoingRequests || [],
  });
}

function leaveRoom(ws, silent = false) {
  const client = clients.get(ws);
  if (!client || !client.room) return;
  const { username, room } = client;
  const roomSet = rooms.get(room);
  if (roomSet) {
    for (const u of roomSet) {
      if (u.ws === ws) {
        roomSet.delete(u);
        break;
      }
    }
    if (roomSet.size === 0) {
      rooms.delete(room);
    } else {
      if (!silent) {
        broadcastToRoom(room, {
          type: 'MESSAGE',
          sender: 'System',
          system: true,
          room,
          text: `${username} left the room`,
          timestamp: Date.now(),
          id: `sys-${Date.now()}-${Math.random()}`,
        });
      }
      broadcastUserList(room);
    }
  }
  client.room = null;
}

function detachSocketUser(ws) {
  const client = clients.get(ws);
  if (!client || !client.username) return;
  const { username } = client;
  const set = userSockets.get(username);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      userSockets.delete(username);
      const db = getDb();
      if (db.users[username]) {
        db.users[username].lastSeen = Date.now();
        saveDb();
      }
      notifyFriendsPresence(username, false);
    }
  }
}

// ─────────────────────────────────────────────
// Auth Middleware
// ─────────────────────────────────────────────
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const decoded = verifyToken(token);
  if (!decoded || !decoded.username) {
    return res.status(401).json({ error: 'Unauthorized: please log in.' });
  }
  const db = getDb();
  const user = db.users[decoded.username];
  if (!user) {
    return res.status(401).json({ error: 'User account not found.' });
  }
  if (user.banned) {
    return res.status(403).json({ error: 'Your account has been banned by an administrator.' });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Admin access required.' });
  }
  next();
}

// ─────────────────────────────────────────────
// REST API Routes
// ─────────────────────────────────────────────
const path = require('path');
const fs = require('fs');
const FRONTEND_BUILD = path.join(__dirname, '..', 'frontend', 'build');

app.get('/health', (req, res) => {
  res.status(200).send('KRCC Chat Server is running ✅');
});

if (fs.existsSync(FRONTEND_BUILD)) {
  app.use(express.static(FRONTEND_BUILD));
} else {
  app.get('/', (req, res) => {
    res.status(200).send('KRCC Chat Server is running ✅');
  });
}

app.post('/api/auth/register', (req, res) => {
  const { username, password, publicKey } = req.body || {};
  const cleanName = (username || '').trim();
  if (!cleanName || cleanName.length < 2 || cleanName.length > 20) {
    return res.status(400).json({ error: 'Username must be 2–20 characters.' });
  }
  if (!/^[a-zA-Z0-9_.-]+$/.test(cleanName)) {
    return res.status(400).json({ error: 'Username can only contain letters, numbers, _, ., -' });
  }
  if (!password || password.length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters.' });
  }

  const db = getDb();
  const existingKey = Object.keys(db.users).find((u) => u.toLowerCase() === cleanName.toLowerCase());
  if (existingKey) {
    return res.status(409).json({ error: 'Username is already taken.' });
  }

  const { salt, hash } = hashPassword(password);
  const newUser = {
    username: cleanName,
    passwordHash: hash,
    salt,
    role: 'user',
    banned: false,
    publicKey: publicKey || null,
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    createdAt: Date.now(),
    lastSeen: Date.now(),
  };
  db.users[cleanName] = newUser;
  saveDb();
  addAuditLog('USER_REGISTER', cleanName, cleanName, 'New user registered');

  const token = signToken({ username: cleanName, role: newUser.role });
  res.json({ token, user: sanitizeUser(newUser), rooms: db.rooms, blockedWords: db.blockedWords });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password, publicKey } = req.body || {};
  const cleanName = (username || '').trim();
  if (!cleanName || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const db = getDb();
  const matchedKey = Object.keys(db.users).find((u) => u.toLowerCase() === cleanName.toLowerCase());
  const user = matchedKey ? db.users[matchedKey] : null;
  if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  if (user.banned) {
    return res.status(403).json({ error: 'Account is banned by admin.' });
  }

  if (publicKey) {
    user.publicKey = publicKey;
  }
  user.lastSeen = Date.now();
  saveDb();
  addAuditLog('USER_LOGIN', user.username, user.username, `Logged in (${user.role})`);

  const token = signToken({ username: user.username, role: user.role });
  const friendsDetailed = (user.friends || []).map((fname) => ({
    username: fname,
    online: isUserOnline(fname),
    publicKey: db.users[fname]?.publicKey || null,
  }));

  res.json({
    token,
    user: { ...sanitizeUser(user), friendsDetailed },
    rooms: db.rooms,
    blockedWords: db.blockedWords,
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const db = getDb();
  const user = req.user;
  const friendsDetailed = (user.friends || []).map((fname) => ({
    username: fname,
    online: isUserOnline(fname),
    publicKey: db.users[fname]?.publicKey || null,
  }));
  res.json({
    user: { ...sanitizeUser(user), friendsDetailed },
    rooms: db.rooms,
    blockedWords: db.blockedWords,
  });
});

app.post('/api/auth/public-key', requireAuth, (req, res) => {
  const { publicKey } = req.body || {};
  if (!publicKey) return res.status(400).json({ error: 'publicKey is required.' });
  req.user.publicKey = publicKey;
  saveDb();
  res.json({ ok: true });
});

app.get('/api/rooms', requireAuth, (req, res) => {
  const db = getDb();
  res.json({ rooms: db.rooms });
});

app.post('/api/rooms', requireAuth, (req, res) => {
  const { name, isPrivate } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean || clean.length < 2) {
    return res.status(400).json({ error: 'Room name must be at least 2 characters.' });
  }
  const db = getDb();
  if (!db.rooms.find((r) => r.name === clean)) {
    db.rooms.push({ name: clean, isPrivate: Boolean(isPrivate), createdBy: req.user.username });
    saveDb();
    addAuditLog('ROOM_CREATE', req.user.username, clean, `Created ${isPrivate ? 'private encrypted' : 'public'} room #${clean}`);
    broadcastToAll({ type: 'ROOMS_UPDATE', rooms: db.rooms });
  }
  res.json({ rooms: db.rooms });
});

app.get('/api/users/search', requireAuth, (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  const db = getDb();
  const me = req.user;
  const results = Object.values(db.users)
    .filter((u) => u.username !== me.username && !u.banned)
    .filter((u) => !q || u.username.toLowerCase().includes(q))
    .slice(0, 30)
    .map((u) => ({
      username: u.username,
      online: isUserOnline(u.username),
      publicKey: u.publicKey,
      isFriend: (me.friends || []).includes(u.username),
      requestedByMe: (me.outgoingRequests || []).includes(u.username),
      requestedMe: (me.incomingRequests || []).includes(u.username),
    }));
  res.json({ users: results });
});

app.get('/api/users/:username/key', requireAuth, (req, res) => {
  const db = getDb();
  const target = db.users[req.params.username];
  if (!target) return res.status(404).json({ error: 'User not found.' });
  res.json({ username: target.username, publicKey: target.publicKey || null });
});

app.get('/api/dm/:peer', requireAuth, (req, res) => {
  const db = getDb();
  const peer = req.params.peer;
  const key = getDmKey(req.user.username, peer);
  const messages = db.dmHistory[key] || [];
  res.json({ messages });
});

// ─────────────────────────────────────────────
// Admin Panel REST API
// ─────────────────────────────────────────────
app.get('/api/admin/overview', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const onlineUsers = getOnlineUsernames();
  const allUsers = Object.values(db.users).map((u) => ({
    ...sanitizeUser(u),
    online: isUserOnline(u.username),
    friendCount: (u.friends || []).length,
  }));

  const roomStats = db.rooms.map((r) => ({
    ...r,
    activeMembers: getRoomUsers(r.name),
    messageCount: (db.roomHistory[r.name] || []).length,
  }));

  const totalDmMessages = Object.values(db.dmHistory).reduce((acc, arr) => acc + arr.length, 0);
  const totalRoomMessages = Object.values(db.roomHistory).reduce((acc, arr) => acc + arr.length, 0);

  res.json({
    stats: {
      totalUsers: allUsers.length,
      onlineUsers: onlineUsers.length,
      totalRooms: db.rooms.length,
      totalRoomMessages,
      totalEncryptedDms: totalDmMessages,
      bannedUsers: allUsers.filter((u) => u.banned).length,
    },
    users: allUsers,
    rooms: roomStats,
    blockedWords: db.blockedWords,
    auditLogs: db.auditLogs.slice(0, 100),
  });
});

app.post('/api/admin/users/:username/ban', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const target = db.users[req.params.username];
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.username === req.user.username) {
    return res.status(400).json({ error: 'You cannot ban yourself.' });
  }
  target.banned = Boolean(req.body?.banned);
  saveDb();
  addAuditLog(target.banned ? 'USER_BAN' : 'USER_UNBAN', req.user.username, target.username, `${target.banned ? 'Banned' : 'Unbanned'} by admin`);

  if (target.banned) {
    const sockets = userSockets.get(target.username);
    if (sockets) {
      for (const ws of [...sockets]) {
        sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Your account was banned by an administrator.' });
        leaveRoom(ws);
        detachSocketUser(ws);
        ws.close();
      }
    }
  }
  res.json({ ok: true, user: sanitizeUser(target) });
});

app.post('/api/admin/users/:username/role', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const target = db.users[req.params.username];
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.username === req.user.username) {
    return res.status(400).json({ error: 'Cannot change your own role.' });
  }
  const role = req.body?.role === 'admin' ? 'admin' : 'user';
  target.role = role;
  saveDb();
  addAuditLog('ROLE_CHANGE', req.user.username, target.username, `Role changed to ${role}`);
  sendToUsername(target.username, { type: 'ROLE_UPDATED', role });
  res.json({ ok: true, user: sanitizeUser(target) });
});

app.post('/api/admin/users/:username/kick', requireAuth, requireAdmin, (req, res) => {
  const targetName = req.params.username;
  const sockets = userSockets.get(targetName);
  if (sockets) {
    for (const ws of [...sockets]) {
      leaveRoom(ws);
      sendTo(ws, { type: 'KICKED', message: 'You were removed from the room by an admin.' });
    }
  }
  addAuditLog('USER_KICK', req.user.username, targetName, 'Kicked from active room');
  res.json({ ok: true });
});

app.delete('/api/admin/users/:username', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const targetName = req.params.username;
  if (!db.users[targetName]) return res.status(404).json({ error: 'User not found.' });
  if (targetName === req.user.username) {
    return res.status(400).json({ error: 'Cannot delete yourself.' });
  }

  const sockets = userSockets.get(targetName);
  if (sockets) {
    for (const ws of [...sockets]) {
      sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Your account was deleted by an administrator.' });
      leaveRoom(ws);
      detachSocketUser(ws);
      ws.close();
    }
  }

  delete db.users[targetName];
  for (const u of Object.values(db.users)) {
    u.friends = (u.friends || []).filter((f) => f !== targetName);
    u.incomingRequests = (u.incomingRequests || []).filter((f) => f !== targetName);
    u.outgoingRequests = (u.outgoingRequests || []).filter((f) => f !== targetName);
  }
  saveDb();
  addAuditLog('USER_DELETE', req.user.username, targetName, 'User account deleted');
  res.json({ ok: true });
});

app.post('/api/admin/rooms', requireAuth, requireAdmin, (req, res) => {
  const { name, isPrivate } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean) return res.status(400).json({ error: 'Invalid room name.' });
  const db = getDb();
  if (db.rooms.find((r) => r.name === clean)) {
    return res.status(409).json({ error: 'Room already exists.' });
  }
  db.rooms.push({ name: clean, isPrivate: Boolean(isPrivate), createdBy: req.user.username });
  saveDb();
  addAuditLog('ROOM_CREATE', req.user.username, clean, `Admin created #${clean}`);
  broadcastToAll({ type: 'ROOMS_UPDATE', rooms: db.rooms });
  res.json({ ok: true, rooms: db.rooms });
});

app.delete('/api/admin/rooms/:room', requireAuth, requireAdmin, (req, res) => {
  const roomName = req.params.room;
  if (roomName === 'general') {
    return res.status(400).json({ error: 'Cannot delete the default #general room.' });
  }
  const db = getDb();
  db.rooms = db.rooms.filter((r) => r.name !== roomName);
  delete db.roomHistory[roomName];
  saveDb();
  addAuditLog('ROOM_DELETE', req.user.username, roomName, `Admin deleted #${roomName}`);

  const roomSet = rooms.get(roomName);
  if (roomSet) {
    for (const u of [...roomSet]) {
      sendTo(u.ws, { type: 'ROOM_DELETED', room: roomName });
      leaveRoom(u.ws, true);
    }
  }
  broadcastToAll({ type: 'ROOMS_UPDATE', rooms: db.rooms });
  res.json({ ok: true, rooms: db.rooms });
});

app.post('/api/admin/announce', requireAuth, requireAdmin, (req, res) => {
  const { text, room } = req.body || {};
  const msgText = (text || '').trim();
  if (!msgText) return res.status(400).json({ error: 'Announcement text required.' });

  const payload = {
    type: 'MESSAGE',
    id: `ann-${Date.now()}`,
    sender: 'Admin Announcement',
    system: true,
    isAnnouncement: true,
    room: room || 'ALL',
    text: `📢 [ADMIN]: ${msgText}`,
    timestamp: Date.now(),
  };

  if (room && room !== 'ALL') {
    broadcastToRoom(room, payload);
  } else {
    broadcastToAll(payload);
  }
  addAuditLog('ADMIN_ANNOUNCE', req.user.username, room || 'ALL', msgText);
  res.json({ ok: true });
});

app.post('/api/admin/blocked-words', requireAuth, requireAdmin, (req, res) => {
  const { words } = req.body || {};
  if (!Array.isArray(words)) return res.status(400).json({ error: 'words array required.' });
  const db = getDb();
  db.blockedWords = [...new Set(words.map((w) => String(w).trim().toLowerCase()).filter(Boolean))];
  saveDb();
  addAuditLog('FILTER_UPDATE', req.user.username, 'blockedWords', `Updated ${db.blockedWords.length} blocked words`);
  broadcastToAll({ type: 'BLOCKED_WORDS_UPDATE', blockedWords: db.blockedWords });
  res.json({ ok: true, blockedWords: db.blockedWords });
});

// ─────────────────────────────────────────────
// WebSocket Server
// ─────────────────────────────────────────────
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const client = clients.get(ws) || {};

    switch (data.type) {
      case 'AUTH':
      case 'LOGIN': {
        const decoded = verifyToken(data.token);
        if (!decoded || !decoded.username) {
          sendTo(ws, { type: 'AUTH_ERROR', error: 'Invalid or expired session token.' });
          return;
        }
        const db = getDb();
        const user = db.users[decoded.username];
        if (!user || user.banned) {
          sendTo(ws, { type: 'FORCE_LOGOUT', reason: user?.banned ? 'Account banned.' : 'User not found.' });
          return;
        }

        if (data.publicKey) {
          user.publicKey = data.publicKey;
          saveDb();
        }

        const wasOnline = isUserOnline(user.username);
        clients.set(ws, { username: user.username, role: user.role, room: client.room || null });
        if (!userSockets.has(user.username)) userSockets.set(user.username, new Set());
        userSockets.get(user.username).add(ws);

        sendTo(ws, { type: 'AUTH_OK', username: user.username, role: user.role });
        syncUserFriendState(user.username);
        if (!wasOnline) {
          notifyFriendsPresence(user.username, true);
        }
        break;
      }

      case 'LOGOUT': {
        leaveRoom(ws);
        detachSocketUser(ws);
        clients.delete(ws);
        break;
      }

      case 'JOIN': {
        if (!client.username) return;
        const db = getDb();
        const roomName = (data.room || 'general').trim();

        if (!db.rooms.find((r) => r.name === roomName)) {
          db.rooms.push({ name: roomName, isPrivate: Boolean(data.isPrivate), createdBy: client.username });
          saveDb();
          broadcastToAll({ type: 'ROOMS_UPDATE', rooms: db.rooms });
        }

        if (client.room) leaveRoom(ws);

        client.room = roomName;
        clients.set(ws, client);

        if (!rooms.has(roomName)) rooms.set(roomName, new Set());
        rooms.get(roomName).add({ ws, username: client.username });

        // Send room history to joiner
        const history = (db.roomHistory[roomName] || []).slice(-60);
        sendTo(ws, { type: 'ROOM_HISTORY', room: roomName, messages: history });

        broadcastToRoom(roomName, {
          type: 'MESSAGE',
          sender: 'System',
          system: true,
          room: roomName,
          text: `${client.username} joined the room ✨`,
          timestamp: Date.now(),
          id: `sys-${Date.now()}-${Math.random()}`,
        });

        broadcastUserList(roomName);
        break;
      }

      case 'LEAVE': {
        leaveRoom(ws);
        break;
      }

      case 'MESSAGE': {
        const c = clients.get(ws);
        if (!c || !c.username || !c.room) return;
        const db = getDb();

        let textOut = data.text || '';
        let wasFiltered = false;
        if (!data.encrypted && textOut) {
          const res = filterProfanity(textOut);
          textOut = res.text;
          wasFiltered = res.filtered;
        }

        const msg = {
          type: 'MESSAGE',
          id: data.id || `${Date.now()}-${Math.random()}`,
          room: c.room,
          sender: c.username,
          text: textOut,
          encrypted: Boolean(data.encrypted),
          ciphertext: data.ciphertext || null,
          iv: data.iv || null,
          file: data.file || null,
          fileCiphertext: data.fileCiphertext || null,
          fileIv: data.fileIv || null,
          fileName: data.fileName || null,
          fileType: data.fileType || null,
          fileSize: data.fileSize || null,
          isVoice: Boolean(data.isVoice),
          filtered: wasFiltered,
          timestamp: Date.now(),
        };

        if (!db.roomHistory[c.room]) db.roomHistory[c.room] = [];
        db.roomHistory[c.room].push(msg);
        if (db.roomHistory[c.room].length > 100) {
          db.roomHistory[c.room] = db.roomHistory[c.room].slice(-100);
        }
        saveDb();

        if (wasFiltered) {
          addAuditLog('CONTENT_FILTERED', c.username, `#${c.room}`, 'Blocked word masked in room message');
          sendTo(ws, { type: 'MESSAGE_FILTERED', id: msg.id, text: textOut });
        }

        broadcastToRoom(c.room, msg, ws);
        break;
      }

      case 'TYPING': {
        const c = clients.get(ws);
        if (!c || !c.username || !c.room) return;
        broadcastToRoom(c.room, {
          type: 'TYPING',
          room: c.room,
          username: c.username,
          isTyping: data.isTyping,
        }, ws);
        break;
      }

      // ─── End-to-End Encrypted Private Messaging (DM) ───
      case 'PRIVATE_MESSAGE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.recipient) return;
        const db = getDb();
        const recipientUser = db.users[data.recipient];
        if (!recipientUser) return;

        // Server ONLY stores & relays encrypted ciphertext + IV + public keys
        const dmMsg = {
          type: 'PRIVATE_MESSAGE',
          id: data.id || `dm-${Date.now()}-${Math.random()}`,
          sender: c.username,
          recipient: data.recipient,
          encrypted: true,
          ciphertext: data.ciphertext || '',
          iv: data.iv || '',
          senderPubKey: data.senderPubKey || null,
          recipientPubKey: data.recipientPubKey || null,
          fileCiphertext: data.fileCiphertext || null,
          fileIv: data.fileIv || null,
          fileName: data.fileName || null,
          fileType: data.fileType || null,
          fileSize: data.fileSize || null,
          isVoice: Boolean(data.isVoice),
          timestamp: Date.now(),
        };

        const dmKey = getDmKey(c.username, data.recipient);
        if (!db.dmHistory[dmKey]) db.dmHistory[dmKey] = [];
        db.dmHistory[dmKey].push(dmMsg);
        if (db.dmHistory[dmKey].length > 150) {
          db.dmHistory[dmKey] = db.dmHistory[dmKey].slice(-150);
        }
        saveDb();

        sendToUsername(data.recipient, dmMsg);
        // Also send to sender's other open tabs
        const senderSet = userSockets.get(c.username);
        if (senderSet) {
          for (const sWs of senderSet) {
            if (sWs !== ws && sWs.readyState === WebSocket.OPEN) {
              sendTo(sWs, dmMsg);
            }
          }
        }
        break;
      }

      case 'PRIVATE_TYPING': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.recipient) return;
        sendToUsername(data.recipient, {
          type: 'PRIVATE_TYPING',
          username: c.username,
          isTyping: data.isTyping,
        });
        break;
      }

      // ─── Friends System ───
      case 'FRIEND_REQUEST': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const db = getDb();
        const me = db.users[c.username];
        const target = db.users[data.target];
        if (!me || !target || me.username === target.username || target.banned) return;
        if (me.friends.includes(target.username)) return;

        // If target already requested me, auto-accept
        if (me.incomingRequests.includes(target.username)) {
          me.incomingRequests = me.incomingRequests.filter((u) => u !== target.username);
          target.outgoingRequests = target.outgoingRequests.filter((u) => u !== me.username);
          me.friends.push(target.username);
          target.friends.push(me.username);
          saveDb();
          syncUserFriendState(me.username);
          syncUserFriendState(target.username);
          return;
        }

        if (!me.outgoingRequests.includes(target.username)) {
          me.outgoingRequests.push(target.username);
        }
        if (!target.incomingRequests.includes(me.username)) {
          target.incomingRequests.push(me.username);
        }
        saveDb();
        addAuditLog('FRIEND_REQUEST', me.username, target.username, 'Sent friend request');
        syncUserFriendState(me.username);
        syncUserFriendState(target.username);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'request' });
        break;
      }

      case 'FRIEND_ACCEPT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const db = getDb();
        const me = db.users[c.username];
        const target = db.users[data.target];
        if (!me || !target) return;

        me.incomingRequests = (me.incomingRequests || []).filter((u) => u !== target.username);
        target.outgoingRequests = (target.outgoingRequests || []).filter((u) => u !== me.username);
        if (!me.friends.includes(target.username)) me.friends.push(target.username);
        if (!target.friends.includes(me.username)) target.friends.push(me.username);
        saveDb();
        addAuditLog('FRIEND_ACCEPT', me.username, target.username, 'Accepted friend request');
        syncUserFriendState(me.username);
        syncUserFriendState(target.username);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'accepted' });
        break;
      }

      case 'FRIEND_REJECT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const db = getDb();
        const me = db.users[c.username];
        const target = db.users[data.target];
        if (!me || !target) return;

        me.incomingRequests = (me.incomingRequests || []).filter((u) => u !== target.username);
        target.outgoingRequests = (target.outgoingRequests || []).filter((u) => u !== me.username);
        saveDb();
        syncUserFriendState(me.username);
        syncUserFriendState(target.username);
        break;
      }

      case 'FRIEND_REMOVE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const db = getDb();
        const me = db.users[c.username];
        const target = db.users[data.target];
        if (!me || !target) return;

        me.friends = (me.friends || []).filter((u) => u !== target.username);
        target.friends = (target.friends || []).filter((u) => u !== me.username);
        saveDb();
        syncUserFriendState(me.username);
        syncUserFriendState(target.username);
        break;
      }

      // ─── WebRTC Signaling (Rooms & Private DMs) ───
      case 'CALL_OFFER':
      case 'CALL_ANSWER':
      case 'ICE_CANDIDATE':
      case 'CALL_REJECT':
      case 'CALL_END': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const payload = { ...data, from: c.username };
        if (data.target) {
          // Try sending directly to user (works for both DM calls and room calls)
          if (userSockets.has(data.target)) {
            sendToUsername(data.target, payload);
          } else if (c.room) {
            sendToUserInRoom(c.room, data.target, payload);
          }
        } else if (c.room) {
          broadcastToRoom(c.room, payload, ws);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    leaveRoom(ws);
    detachSocketUser(ws);
    clients.delete(ws);
  });

  ws.on('error', () => {
    leaveRoom(ws);
    detachSocketUser(ws);
    clients.delete(ws);
  });
});

// Keep Render from spinning down — ping every 14 minutes
const https = require('https');
const SELF_URL = process.env.RENDER_EXTERNAL_URL;
if (SELF_URL) {
  setInterval(() => {
    https.get(SELF_URL, () => {}).on('error', () => {});
  }, 14 * 60 * 1000);
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 KRCC Chat Server running on port ${PORT}`);
});
