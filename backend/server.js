const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const WebSocket = require('ws');
const store = require('./store');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Active connections
const rooms = new Map();       // Map<roomName, Set<{ ws, username }>>
const clients = new Map();     // Map<ws, { username, role, room }>
const userSockets = new Map(); // Map<username, Set<ws>>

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

async function notifyFriendsPresence(username, online) {
  const user = await db.findUser(username);
  if (!user) return;
  for (const friend of user.friends || []) {
    sendToUsername(friend, { type: 'FRIEND_PRESENCE', username, online });
  }
}

async function syncUserFriendState(username) {
  const user = await db.findUser(username);
  if (!user) return;
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const friendsDetailed = (user.friends || []).map((fname) => {
    const f = userMap.get(fname);
    return {
      username: fname,
      online: isUserOnline(fname),
      publicKey: f?.publicKey || null,
      statusText: f?.statusText || 'Available',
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

async function detachSocketUser(ws) {
  const client = clients.get(ws);
  if (!client || !client.username) return;
  const { username } = client;
  const set = userSockets.get(username);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      userSockets.delete(username);
      await db.updateUser(username, { lastSeen: Date.now() });
      await notifyFriendsPresence(username, false);
    }
  }
}

function sanitize(user) {
  if (!user) return null;
  return {
    username: user.username,
    role: user.role,
    banned: user.banned,
    bio: user.bio || '',
    statusText: user.statusText || 'Available',
    publicKey: user.publicKey || null,
    friends: user.friends || [],
    incomingRequests: user.incomingRequests || [],
    outgoingRequests: user.outgoingRequests || [],
    createdAt: user.createdAt,
    lastSeen: user.lastSeen,
  };
}

// ─────────────────────────────────────────────
// Auth Middleware
// ─────────────────────────────────────────────
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const decoded = store.verifyToken(token);
  if (!decoded || !decoded.username) {
    return res.status(401).json({ error: 'Unauthorized: please log in.' });
  }
  const user = await db.findUser(decoded.username);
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
// Static Frontend & Health Check
// ─────────────────────────────────────────────
const FRONTEND_BUILD = path.join(__dirname, '..', 'frontend', 'build');

app.get('/health', (req, res) => {
  res.status(200).json({
    ok: true,
    service: 'KRCC Chat Server',
    database: db.isMongoConnected() ? 'MongoDB Atlas' : 'Local JSON Fallback',
  });
});

if (fs.existsSync(FRONTEND_BUILD)) {
  app.use(express.static(FRONTEND_BUILD));
} else {
  app.get('/', (req, res) => {
    res.status(200).send('KRCC Chat Server is running ✅');
  });
}

// ─────────────────────────────────────────────
// Auth & User REST APIs
// ─────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  try {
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

    const existing = await db.findUserCI(cleanName);
    if (existing) {
      return res.status(409).json({ error: 'Username is already taken.' });
    }

    const { salt, hash } = store.hashPassword(password);
    const newUser = await db.createUser({
      username: cleanName,
      passwordHash: hash,
      salt,
      role: 'user',
      banned: false,
      bio: '',
      statusText: 'Available',
      publicKey: publicKey || null,
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      createdAt: Date.now(),
      lastSeen: Date.now(),
    });
    await db.addAuditLog('USER_REGISTER', cleanName, cleanName, 'New user registered');

    const token = store.signToken({ username: cleanName, role: newUser.role });
    const [roomsList, blockedWords] = await Promise.all([db.listRooms(), db.getBlockedWords()]);
    res.json({ token, user: sanitize(newUser), rooms: roomsList, blockedWords });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password, publicKey } = req.body || {};
    const cleanName = (username || '').trim();
    if (!cleanName || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const user = await db.findUserCI(cleanName);
    if (!user || !store.verifyPassword(password, user.salt, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    if (user.banned) {
      return res.status(403).json({ error: 'Account is banned by admin.' });
    }

    const patch = { lastSeen: Date.now() };
    if (publicKey) patch.publicKey = publicKey;
    const updatedUser = await db.updateUser(user.username, patch);
    await db.addAuditLog('USER_LOGIN', user.username, user.username, `Logged in (${user.role})`);

    const [allUsers, roomsList, blockedWords] = await Promise.all([
      db.listUsers(),
      db.listRooms(),
      db.getBlockedWords(),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.username, u]));
    const friendsDetailed = (updatedUser.friends || []).map((fname) => ({
      username: fname,
      online: isUserOnline(fname),
      publicKey: userMap.get(fname)?.publicKey || null,
      statusText: userMap.get(fname)?.statusText || 'Available',
    }));

    const token = store.signToken({ username: updatedUser.username, role: updatedUser.role });
    res.json({
      token,
      user: { ...sanitize(updatedUser), friendsDetailed },
      rooms: roomsList,
      blockedWords,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Login failed.' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const [allUsers, roomsList, blockedWords] = await Promise.all([
    db.listUsers(),
    db.listRooms(),
    db.getBlockedWords(),
  ]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const friendsDetailed = (req.user.friends || []).map((fname) => ({
    username: fname,
    online: isUserOnline(fname),
    publicKey: userMap.get(fname)?.publicKey || null,
    statusText: userMap.get(fname)?.statusText || 'Available',
  }));
  res.json({
    user: { ...sanitize(req.user), friendsDetailed },
    rooms: roomsList,
    blockedWords,
  });
});

app.put('/api/auth/profile', requireAuth, async (req, res) => {
  const { bio, statusText } = req.body || {};
  const patch = {};
  if (typeof bio === 'string') patch.bio = bio.slice(0, 160);
  if (typeof statusText === 'string') patch.statusText = statusText.slice(0, 40) || 'Available';
  const updated = await db.updateUser(req.user.username, patch);
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/auth/public-key', requireAuth, async (req, res) => {
  const { publicKey } = req.body || {};
  if (!publicKey) return res.status(400).json({ error: 'publicKey is required.' });
  await db.updateUser(req.user.username, { publicKey });
  res.json({ ok: true });
});

app.get('/api/rooms', requireAuth, async (req, res) => {
  res.json({ rooms: await db.listRooms() });
});

app.post('/api/rooms', requireAuth, async (req, res) => {
  const { name, isPrivate } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean || clean.length < 2) {
    return res.status(400).json({ error: 'Room name must be at least 2 characters.' });
  }
  const roomsList = await db.ensureRoom(clean, Boolean(isPrivate), req.user.username);
  await db.addAuditLog('ROOM_CREATE', req.user.username, clean, `Created ${isPrivate ? 'private encrypted' : 'public'} room #${clean}`);
  broadcastToAll({ type: 'ROOMS_UPDATE', rooms: roomsList });
  res.json({ rooms: roomsList });
});

app.get('/api/users/search', requireAuth, async (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  const me = req.user;
  const allUsers = await db.listUsers();
  const results = allUsers
    .filter((u) => u.username !== me.username && !u.banned)
    .filter((u) => !q || u.username.toLowerCase().includes(q))
    .slice(0, 30)
    .map((u) => ({
      username: u.username,
      online: isUserOnline(u.username),
      publicKey: u.publicKey || null,
      statusText: u.statusText || 'Available',
      isFriend: (me.friends || []).includes(u.username),
      requestedByMe: (me.outgoingRequests || []).includes(u.username),
      requestedMe: (me.incomingRequests || []).includes(u.username),
    }));
  res.json({ users: results });
});

app.get('/api/users/:username/key', requireAuth, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  res.json({ username: target.username, publicKey: target.publicKey || null });
});

app.get('/api/dm/:peer', requireAuth, async (req, res) => {
  const messages = await db.getDmHistory(req.user.username, req.params.peer, 100);
  res.json({ messages });
});

// ─────────────────────────────────────────────
// Admin Panel REST APIs
// ─────────────────────────────────────────────
app.get('/api/admin/overview', requireAuth, requireAdmin, async (req, res) => {
  const [allUsersRaw, roomsList, blockedWords, auditLogs, counts, roomCountsMap] = await Promise.all([
    db.listUsers(),
    db.listRooms(),
    db.getBlockedWords(),
    db.getAuditLogs(100),
    db.getMessageCounts(),
    db.getRoomMessageCountsMap(),
  ]);

  const onlineUsers = getOnlineUsernames();
  const allUsers = allUsersRaw.map((u) => ({
    ...sanitize(u),
    online: isUserOnline(u.username),
    friendCount: (u.friends || []).length,
  }));

  const roomStats = roomsList.map((r) => ({
    ...r,
    activeMembers: getRoomUsers(r.name),
    messageCount: roomCountsMap[r.name] || 0,
  }));

  res.json({
    database: db.isMongoConnected() ? 'MongoDB Atlas' : 'Local JSON Fallback',
    stats: {
      totalUsers: allUsers.length,
      onlineUsers: onlineUsers.length,
      totalRooms: roomsList.length,
      totalRoomMessages: counts.totalRoomMessages,
      totalEncryptedDms: counts.totalEncryptedDms,
      bannedUsers: allUsers.filter((u) => u.banned).length,
    },
    users: allUsers,
    rooms: roomStats,
    blockedWords,
    auditLogs,
  });
});

app.post('/api/admin/users/:username/ban', requireAuth, requireAdmin, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.username === req.user.username) {
    return res.status(400).json({ error: 'You cannot ban yourself.' });
  }
  const banned = Boolean(req.body?.banned);
  const updated = await db.updateUser(target.username, { banned });
  await db.addAuditLog(banned ? 'USER_BAN' : 'USER_UNBAN', req.user.username, target.username, `${banned ? 'Banned' : 'Unbanned'} by admin`);

  if (banned) {
    const sockets = userSockets.get(target.username);
    if (sockets) {
      for (const ws of [...sockets]) {
        sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Your account was banned by an administrator.' });
        leaveRoom(ws);
        await detachSocketUser(ws);
        ws.close();
      }
    }
  }
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/admin/users/:username/role', requireAuth, requireAdmin, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.username === req.user.username) {
    return res.status(400).json({ error: 'Cannot change your own role.' });
  }
  const role = req.body?.role === 'admin' ? 'admin' : 'user';
  const updated = await db.updateUser(target.username, { role });
  await db.addAuditLog('ROLE_CHANGE', req.user.username, target.username, `Role changed to ${role}`);
  sendToUsername(target.username, { type: 'ROLE_UPDATED', role });
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/admin/users/:username/kick', requireAuth, requireAdmin, async (req, res) => {
  const targetName = req.params.username;
  const sockets = userSockets.get(targetName);
  if (sockets) {
    for (const ws of [...sockets]) {
      leaveRoom(ws);
      sendTo(ws, { type: 'KICKED', message: 'You were removed from the room by an admin.' });
    }
  }
  await db.addAuditLog('USER_KICK', req.user.username, targetName, 'Kicked from active room');
  res.json({ ok: true });
});

app.delete('/api/admin/users/:username', requireAuth, requireAdmin, async (req, res) => {
  const targetName = req.params.username;
  const target = await db.findUser(targetName);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (targetName === req.user.username) {
    return res.status(400).json({ error: 'Cannot delete yourself.' });
  }

  const sockets = userSockets.get(targetName);
  if (sockets) {
    for (const ws of [...sockets]) {
      sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Your account was deleted by an administrator.' });
      leaveRoom(ws);
      await detachSocketUser(ws);
      ws.close();
    }
  }

  await db.deleteUser(targetName);
  await db.addAuditLog('USER_DELETE', req.user.username, targetName, 'User account deleted');
  res.json({ ok: true });
});

app.post('/api/admin/rooms', requireAuth, requireAdmin, async (req, res) => {
  const { name, isPrivate } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean) return res.status(400).json({ error: 'Invalid room name.' });
  const existing = (await db.listRooms()).find((r) => r.name === clean);
  if (existing) return res.status(409).json({ error: 'Room already exists.' });
  const roomsList = await db.ensureRoom(clean, Boolean(isPrivate), req.user.username);
  await db.addAuditLog('ROOM_CREATE', req.user.username, clean, `Admin created #${clean}`);
  broadcastToAll({ type: 'ROOMS_UPDATE', rooms: roomsList });
  res.json({ ok: true, rooms: roomsList });
});

app.delete('/api/admin/rooms/:room', requireAuth, requireAdmin, async (req, res) => {
  const roomName = req.params.room;
  if (roomName === 'general') {
    return res.status(400).json({ error: 'Cannot delete the default #general room.' });
  }
  const roomsList = await db.deleteRoom(roomName);
  await db.addAuditLog('ROOM_DELETE', req.user.username, roomName, `Admin deleted #${roomName}`);

  const roomSet = rooms.get(roomName);
  if (roomSet) {
    for (const u of [...roomSet]) {
      sendTo(u.ws, { type: 'ROOM_DELETED', room: roomName });
      leaveRoom(u.ws, true);
    }
  }
  broadcastToAll({ type: 'ROOMS_UPDATE', rooms: roomsList });
  res.json({ ok: true, rooms: roomsList });
});

app.post('/api/admin/announce', requireAuth, requireAdmin, async (req, res) => {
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
  await db.addAuditLog('ADMIN_ANNOUNCE', req.user.username, room || 'ALL', msgText);
  res.json({ ok: true });
});

app.post('/api/admin/blocked-words', requireAuth, requireAdmin, async (req, res) => {
  const { words } = req.body || {};
  if (!Array.isArray(words)) return res.status(400).json({ error: 'words array required.' });
  const cleaned = [...new Set(words.map((w) => String(w).trim().toLowerCase()).filter(Boolean))];
  await db.setBlockedWords(cleaned);
  await db.addAuditLog('FILTER_UPDATE', req.user.username, 'blockedWords', `Updated ${cleaned.length} blocked words`);
  broadcastToAll({ type: 'BLOCKED_WORDS_UPDATE', blockedWords: cleaned });
  res.json({ ok: true, blockedWords: cleaned });
});

// ─────────────────────────────────────────────
// WebSocket Server
// ─────────────────────────────────────────────
wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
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
        const decoded = store.verifyToken(data.token);
        if (!decoded || !decoded.username) {
          sendTo(ws, { type: 'AUTH_ERROR', error: 'Invalid or expired session token.' });
          return;
        }
        const user = await db.findUser(decoded.username);
        if (!user || user.banned) {
          sendTo(ws, { type: 'FORCE_LOGOUT', reason: user?.banned ? 'Account banned.' : 'User not found.' });
          return;
        }

        if (data.publicKey) {
          await db.updateUser(user.username, { publicKey: data.publicKey });
        }

        const wasOnline = isUserOnline(user.username);
        clients.set(ws, { username: user.username, role: user.role, room: client.room || null });
        if (!userSockets.has(user.username)) userSockets.set(user.username, new Set());
        userSockets.get(user.username).add(ws);

        sendTo(ws, { type: 'AUTH_OK', username: user.username, role: user.role });
        await syncUserFriendState(user.username);
        if (!wasOnline) {
          await notifyFriendsPresence(user.username, true);
        }
        break;
      }

      case 'LOGOUT': {
        leaveRoom(ws);
        await detachSocketUser(ws);
        clients.delete(ws);
        break;
      }

      case 'JOIN': {
        if (!client.username) return;
        const roomName = (data.room || 'general').trim();
        const roomsList = await db.ensureRoom(roomName, Boolean(data.isPrivate), client.username);
        broadcastToAll({ type: 'ROOMS_UPDATE', rooms: roomsList });

        if (client.room) leaveRoom(ws);

        client.room = roomName;
        clients.set(ws, client);

        if (!rooms.has(roomName)) rooms.set(roomName, new Set());
        rooms.get(roomName).add({ ws, username: client.username });

        const history = await db.getRoomHistory(roomName, 60);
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

        let textOut = data.text || '';
        let wasFiltered = false;
        if (!data.encrypted && textOut) {
          const res = await db.filterProfanityAsync(textOut);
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

        await db.pushRoomMessage(msg);

        if (wasFiltered) {
          await db.addAuditLog('CONTENT_FILTERED', c.username, `#${c.room}`, 'Blocked word masked in room message');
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

      case 'PRIVATE_MESSAGE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.recipient) return;
        const recipientUser = await db.findUser(data.recipient);
        if (!recipientUser) return;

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

        await db.pushDmMessage(dmMsg);
        sendToUsername(data.recipient, dmMsg);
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

      case 'FRIEND_REQUEST': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target || me.username === target.username || target.banned) return;
        if ((me.friends || []).includes(target.username)) return;

        if ((me.incomingRequests || []).includes(target.username)) {
          await Promise.all([
            db.updateUser(me.username, {
              incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
              friends: [...new Set([...(me.friends || []), target.username])],
            }),
            db.updateUser(target.username, {
              outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
              friends: [...new Set([...(target.friends || []), me.username])],
            }),
          ]);
          await syncUserFriendState(me.username);
          await syncUserFriendState(target.username);
          return;
        }

        await Promise.all([
          db.updateUser(me.username, {
            outgoingRequests: [...new Set([...(me.outgoingRequests || []), target.username])],
          }),
          db.updateUser(target.username, {
            incomingRequests: [...new Set([...(target.incomingRequests || []), me.username])],
          }),
        ]);
        await db.addAuditLog('FRIEND_REQUEST', me.username, target.username, 'Sent friend request');
        await syncUserFriendState(me.username);
        await syncUserFriendState(target.username);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'request' });
        break;
      }

      case 'FRIEND_ACCEPT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;

        await Promise.all([
          db.updateUser(me.username, {
            incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
            friends: [...new Set([...(me.friends || []), target.username])],
          }),
          db.updateUser(target.username, {
            outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
            friends: [...new Set([...(target.friends || []), me.username])],
          }),
        ]);
        await db.addAuditLog('FRIEND_ACCEPT', me.username, target.username, 'Accepted friend request');
        await syncUserFriendState(me.username);
        await syncUserFriendState(target.username);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'accepted' });
        break;
      }

      case 'FRIEND_REJECT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;
        await Promise.all([
          db.updateUser(me.username, {
            incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
          }),
          db.updateUser(target.username, {
            outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
          }),
        ]);
        await syncUserFriendState(me.username);
        await syncUserFriendState(target.username);
        break;
      }

      case 'FRIEND_REMOVE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;
        await Promise.all([
          db.updateUser(me.username, { friends: (me.friends || []).filter((u) => u !== target.username) }),
          db.updateUser(target.username, { friends: (target.friends || []).filter((u) => u !== me.username) }),
        ]);
        await syncUserFriendState(me.username);
        await syncUserFriendState(target.username);
        break;
      }

      case 'CALL_OFFER':
      case 'CALL_ANSWER':
      case 'ICE_CANDIDATE':
      case 'CALL_REJECT':
      case 'CALL_END': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const payload = { ...data, from: c.username };
        if (data.target) {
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

  ws.on('close', async () => {
    leaveRoom(ws);
    await detachSocketUser(ws);
    clients.delete(ws);
  });

  ws.on('error', async () => {
    leaveRoom(ws);
    await detachSocketUser(ws);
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
db.initDb().then(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 KRCC Chat Server running on port ${PORT}`);
  });
});
