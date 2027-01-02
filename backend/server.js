const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const WebSocket = require('ws');
const store = require('./store');
const db = require('./db');
const mailer = require('./mailer');
const objectStorage = require('./objectStorage');
const push = require('./push');
const razorpay = require('./razorpay');

const app = express();
app.use(cors());
const jsonSmall = express.json({ limit: '2mb' });
const jsonLarge = express.json({ limit: '8mb' });
const LARGE_BODY_PATHS = new Set(['/api/posts', '/api/auth/profile', '/api/storage/upload']);
app.use((req, res, next) => {
  if (LARGE_BODY_PATHS.has(req.path)) return jsonLarge(req, res, next);
  return jsonSmall(req, res, next);
});

async function notifyUserPush(username, payload) {
  if (!username || !push.isConfigured()) return;
  try {
    const user = await db.findUser(username);
    const subs = Array.isArray(user?.pushSubscriptions) ? user.pushSubscriptions : [];
    if (subs.length === 0) return;
    await push.sendPushToSubscriptions(subs, payload, async (expiredEndpoint) => {
      await db.removePushSubscription(username, expiredEndpoint);
    });
  } catch {}
}

const server = http.createServer(app);
const wss = new WebSocket.Server({ server, maxPayload: 8 * 1024 * 1024 });

// Active connections
const rooms = new Map();       // Map<roomName, Set<{ ws, username }>>
const clients = new Map();     // Map<ws, { username, role, room }>
const userSockets = new Map(); // Map<username, Set<ws>>
const activeCalls = new Map(); // Map<callId, { id, callType, host, createdAt, participants: Set<string>, invited: Map<string, { by, at, timer }> }>
const userActiveCall = new Map(); // Map<username, callId>
const MAX_CALL_PARTICIPANTS = 6;
const CALL_RING_TIMEOUT_MS = 45 * 1000;

const OTP_TTL_MS = 15 * 60 * 1000;
const ALLOWED_GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

function isValidGmail(email) {
  const clean = (email || '').trim().toLowerCase();
  return /^[a-z0-9._%+-]+@gmail\.com$/.test(clean);
}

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
    sendToUsername(friend, {
      type: 'FRIEND_PRESENCE',
      username,
      online,
      publicKey: user.publicKey || null,
    });
  }
}

async function notifyFriendsKeyUpdated(username, publicKey) {
  const user = await db.findUser(username);
  if (!user || !publicKey) return;
  for (const friend of user.friends || []) {
    sendToUsername(friend, { type: 'FRIEND_KEY_UPDATED', username, publicKey });
  }
}

async function buildFriendsDetailed(user) {
  const friendNames = user?.friends || [];
  if (!friendNames.length) return [];
  const friendUsers = await db.findUsersByUsernames(friendNames);
  const userMap = new Map(friendUsers.map((u) => [u.username, u]));
  return friendNames.map((fname) => {
    const f = userMap.get(fname);
    return {
      username: fname,
      name: f?.name || fname,
      avatarUrl: f?.avatarUrl || null,
      online: isUserOnline(fname),
      publicKey: f?.publicKey || null,
      statusText: f?.statusText || 'Available',
      bio: f?.bio || '',
    };
  });
}

async function syncUserFriendState(username, knownUser = null) {
  const user = knownUser || (await db.findUser(username));
  if (!user) return;
  const friendsDetailed = await buildFriendsDetailed(user);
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
    // If this exact socket owned an active call, remove user from that call even if other idle tabs stay open
    const ownedCallId = userActiveCall.get(username);
    if (ownedCallId) {
      const ownedCall = activeCalls.get(ownedCallId);
      const ownerWs = ownedCall?.participantSockets?.get(username);
      if (ownedCall && ownerWs === ws) {
        removeUserFromActiveCall(username, 'disconnected');
      }
    }
    if (set.size === 0) {
      userSockets.delete(username);
      removeUserFromActiveCall(username, 'disconnected');
      await db.updateUser(username, { lastSeen: Date.now() });
      await notifyFriendsPresence(username, false);
    }
  }
}

async function getCallProfiles(usernames = []) {
  const map = {};
  await Promise.all(
    [...new Set(usernames)].map(async (u) => {
      const user = await db.findUser(u);
      map[u] = {
        username: u,
        displayName: user?.name || user?.displayName || u,
        avatar: user?.avatarUrl || user?.avatar || null,
      };
    })
  );
  return map;
}

function sendToOtherUserSockets(username, excludeWs, data) {
  const set = userSockets.get(username);
  if (!set) return;
  const msg = JSON.stringify(data);
  for (const sock of set) {
    if (sock !== excludeWs && sock.readyState === WebSocket.OPEN) {
      sock.send(msg);
    }
  }
}

function sendToCallMember(call, username, data) {
  const ownerWs = call?.participantSockets?.get(username);
  if (ownerWs && ownerWs.readyState === WebSocket.OPEN) {
    sendTo(ownerWs, data);
    return;
  }
  sendToUsername(username, data);
}

function broadcastToCall(call, payload, excludeUsername = null) {
  if (!call) return;
  for (const member of call.participants) {
    if (excludeUsername && member === excludeUsername) continue;
    sendToCallMember(call, member, payload);
  }
}

function clearCallInviteTimer(call, username) {
  const inv = call?.invited?.get(username);
  if (inv?.timer) {
    clearTimeout(inv.timer);
    inv.timer = null;
  }
}

function deleteCall(call, reason = 'ended') {
  if (!call || !activeCalls.has(call.id)) return;
  const endedAt = Date.now();
  const allParts = [...new Set([call.host, ...(call.allInvited || []), ...(call.everJoined || []), ...call.participants, ...call.invited.keys()])].filter(Boolean);
  const joinedParts = [...new Set([...(call.everJoined || []), call.host])].filter(Boolean);
  const declinedBy = [...new Set([...(call.declinedSet || [])])];
  const connected = Boolean(call.connectedAt);
  const durationSec = connected ? Math.max(1, Math.round((endedAt - call.connectedAt) / 1000)) : 0;
  let status = 'completed';
  if (!connected) {
    if (reason === 'declined' || declinedBy.length > 0) status = 'declined';
    else if (reason === 'no_answer' || reason === 'missed') status = 'missed';
    else status = 'missed';
  }
  const logEntry = {
    id: call.id,
    callType: call.callType || 'audio',
    host: call.host,
    allParticipants: allParts,
    joinedParticipants: joinedParts,
    declinedBy,
    status,
    startedAt: call.createdAt || endedAt,
    connectedAt: call.connectedAt || null,
    endedAt,
    durationSec,
    hiddenFor: [],
  };

  for (const [invUser] of call.invited.entries()) {
    clearCallInviteTimer(call, invUser);
    sendToUsername(invUser, { type: 'CALL_CANCELLED', callId: call.id, reason });
  }
  call.invited.clear();
  for (const member of call.participants) {
    if (userActiveCall.get(member) === call.id) userActiveCall.delete(member);
    sendToCallMember(call, member, { type: 'CALL_ENDED', callId: call.id, reason });
  }
  call.participants.clear();
  if (call.participantSockets) call.participantSockets.clear();
  activeCalls.delete(call.id);

  // Persist call history separately from chat messages
  db.createCallLog(logEntry)
    .then(async () => {
      const profiles = await getCallProfiles(allParts);
      for (const u of allParts) {
        sendToUsername(u, { type: 'CALL_LOG_NEW', call: { ...logEntry, profiles } });
      }
    })
    .catch((e) => console.error('Call log save failed:', e.message));
}

function removeUserFromActiveCall(username, reason = 'left') {
  // Also cancel any pending incoming invites targeting this disconnected user
  for (const call of activeCalls.values()) {
    if (call.invited.has(username)) {
      clearCallInviteTimer(call, username);
      call.invited.delete(username);
      broadcastToCall(call, {
        type: 'CALL_DECLINED',
        callId: call.id,
        username,
        reason,
        invited: [...call.invited.keys()],
        participants: [...call.participants],
      });
      if (call.participants.size <= 1 && call.invited.size === 0) {
        deleteCall(call, reason);
      }
    }
  }

  const callId = userActiveCall.get(username);
  if (!callId) return;
  userActiveCall.delete(username);
  const call = activeCalls.get(callId);
  if (!call) return;

  call.participants.delete(username);
  if (call.participantSockets) call.participantSockets.delete(username);

  if (call.participants.size === 0 || (call.participants.size === 1 && call.invited.size === 0)) {
    deleteCall(call, 'ended');
    return;
  }

  broadcastToCall(call, {
    type: 'CALL_PARTICIPANT_LEFT',
    callId: call.id,
    username,
    reason,
    participants: [...call.participants],
    invited: [...call.invited.keys()],
  });
}

function sanitize(user, opts) {
  return store.sanitizeUser(user, opts);
}

// Cooldown maps (in-memory) to avoid spamming emails on rapid messages or DB writes on every request
const lastDmEmailAt = new Map();       // `${sender}->${recipient}` -> timestamp
const lastSessionTouchAt = new Map();  // sid -> timestamp
const DM_EMAIL_COOLDOWN_MS = 5 * 60 * 1000;
const RESET_LINK_TTL_MS = 30 * 60 * 1000;

function getAppBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  if (process.env.RENDER_EXTERNAL_URL) return process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '');
  const origin = req?.headers?.origin;
  if (origin && /^https?:\/\//i.test(origin)) return origin.replace(/\/$/, '');
  const proto = req?.headers?.['x-forwarded-proto'] || req?.protocol || 'https';
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  if (host) return `${proto}://${host}`.replace(/\/$/, '');
  return '';
}

function canSendPrefEmail(user, prefKey) {
  if (!user || !mailer.isMailConfigured() || !mailer.isRealRecipientEmail(user.email)) return false;
  if (prefKey === 'security') return true;
  const prefs = user.emailPrefs || {};
  return prefs[prefKey] !== false;
}

function kickSocketsBySessionIds(username, sids, reason) {
  const sidSet = new Set(sids || []);
  const set = userSockets.get(username);
  if (!set || !sidSet.size) return;
  for (const ws of [...set]) {
    const c = clients.get(ws);
    if (c && c.sid && sidSet.has(c.sid)) {
      sendTo(ws, { type: 'FORCE_LOGOUT', reason: reason || 'This session was logged out.' });
      leaveRoom(ws);
      ws.close();
    }
  }
}

const TWO_FA_TTL_MS = 10 * 60 * 1000;

function maskEmail(email) {
  const clean = String(email || '').trim();
  const parts = clean.split('@');
  if (parts.length !== 2) return clean;
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, local.length - 2)))}@${domain}`;
}

function generateBackupCodes(count = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = [];
  for (let i = 0; i < count; i++) {
    let seg = '';
    const bytes = require('crypto').randomBytes(8);
    for (let j = 0; j < 8; j++) {
      seg += chars[bytes[j] % chars.length];
    }
    codes.push(`${seg.slice(0, 4)}-${seg.slice(4, 8)}`);
  }
  return codes;
}

function normalizeRecoveryCode(code) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '');
}

async function consumeBackupCodeIfValid(user, inputCode) {
  const norm = normalizeRecoveryCode(inputCode);
  const hashes = Array.isArray(user?.twoFactorBackupHashes) ? [...user.twoFactorBackupHashes] : [];
  if (!norm || !hashes.length) return { matched: false, remainingHashes: hashes };
  const idx = hashes.findIndex((h) => store.verifyOtpHash(norm, h));
  if (idx === -1) return { matched: false, remainingHashes: hashes };
  hashes.splice(idx, 1);
  return { matched: true, remainingHashes: hashes };
}

async function pushNotification({ recipient, type, actor = '', actorName = '', message = '', postId = null, reactionType = null }) {
  if (!recipient) return null;
  try {
    const recUser = await db.findUser(recipient);
    const np = recUser?.notifPrefs || {};
    if ((type === 'react' || type === 'comment') && np.posts === false) return null;
    if ((type === 'friend_request' || type === 'friend_accept') && np.friends === false) return null;
    if (type === 'login' && np.logins === false) return null;
    if (actor && actor !== recipient && Array.isArray(recUser?.blockedUsers) && recUser.blockedUsers.includes(actor)) {
      return null;
    }

    const notification = await db.createNotification({
      recipient,
      type,
      actor,
      actorName: actorName || actor,
      message,
      postId,
      reactionType,
    });
    const unreadCount = await db.countUnreadNotifications(recipient);
    sendToUsername(recipient, {
      type: 'NOTIFICATION',
      notification,
      unreadCount,
    });
    return notification;
  } catch (err) {
    console.error('pushNotification error:', err.message);
    return null;
  }
}

async function issueSessionToken(user, req) {
  const sid = `sid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const device = store.parseUserAgent(req?.headers?.['user-agent'] || '');
  const ip = store.extractIp(req);
  await db.createSession({ sid, username: user.username, device, ip });
  const token = store.signToken({ username: user.username, role: user.role, sid });
  // Persist & push real-time security login notification
  pushNotification({
    recipient: user.username,
    type: 'login',
    actor: user.username,
    actorName: user.name || user.username,
    message: `New login from ${device || 'Browser'}${ip && ip !== 'unknown' ? ` (${ip})` : ''}`,
  });
  return { token, sid };
}

async function createResetLinkForUser(user, req) {
  const rawToken = store.generateResetToken();
  await db.updateUser(user.username, {
    resetTokenHash: store.hashOtp(rawToken),
    resetTokenExpiry: Date.now() + RESET_LINK_TTL_MS,
  });
  const baseUrl = getAppBaseUrl(req);
  if (!baseUrl) return null;
  return `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
}

// ─────────────────────────────────────────────
// Auth Middleware
// ─────────────────────────────────────────────
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const decoded = store.verifyToken(token);
  if (!decoded || !decoded.username) {
    return res.status(401).json({ error: 'Unauthorised: please log in.' });
  }
  if (decoded.sid) {
    const sess = await db.getSession(decoded.sid);
    if (!sess || sess.revoked) {
      return res.status(401).json({ error: 'Session expired or logged out. Please sign in again.' });
    }
    const lastT = lastSessionTouchAt.get(decoded.sid) || 0;
    if (Date.now() - lastT > 60_000) {
      lastSessionTouchAt.set(decoded.sid, Date.now());
      db.touchSession(decoded.sid).catch(() => {});
    }
  }
  const user = await db.findUser(decoded.username);
  if (!user) {
    return res.status(401).json({ error: 'User account not found.' });
  }
  if (user.banned) {
    return res.status(403).json({ error: 'Your account has been banned by an administrator.' });
  }
  if (user.emailVerified === false && user.role !== 'admin') {
    return res.status(403).json({ error: 'Please verify your Gmail address before accessing KRCC Chat.' });
  }
  const p = req.path || '';
  const orig = req.originalUrl || '';
  const isAuthAllowed =
    orig.startsWith('/api/auth/me') ||
    orig.startsWith('/api/auth/complete-profile') ||
    orig.startsWith('/api/auth/logout') ||
    orig.startsWith('/api/auth/public-key') ||
    p === '/me' ||
    p === '/complete-profile' ||
    p === '/logout';
  if (user.profileCompleted === false && !isAuthAllowed) {
    return res.status(403).json({
      error: 'Please complete your profile before using KRCC Chat.',
      needsProfileCompletion: true,
    });
  }
  req.user = user;
  req.sid = decoded.sid || null;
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

function parseTurnEnv() {
  const clean = (v) => String(v || '').trim().replace(/^['"]|['"]$/g, '').trim();
  const rawUrls = clean(process.env.TURN_URL);
  const username = clean(process.env.TURN_USERNAME);
  const credential = clean(process.env.TURN_PASSWORD);
  const urls = rawUrls
    ? [...new Set(rawUrls.split(/[\s,;]+/).map((u) => clean(u)).filter((u) => /^turns?:/i.test(u)))]
    : [];
  return { urls, username, credential, hasMeteredEndpoint: Boolean(clean(process.env.METERED_TURN_URL)) };
}

app.get('/health', (req, res) => {
  const turnInfo = parseTurnEnv();
  const mem = process.memoryUsage();
  res.status(200).json({
    ok: true,
    service: 'KRCC Chat Server',
    database: db.isMongoConnected() ? 'MongoDB Atlas' : 'Local JSON Fallback',
    memMb: {
      rss: Math.round(mem.rss / 1048576),
      heapUsed: Math.round(mem.heapUsed / 1048576),
      heapTotal: Math.round(mem.heapTotal / 1048576),
    },
    emailConfigured: mailer.isMailConfigured(),
    mailProvider: mailer.getMailProvider(),
    turnConfigured: turnInfo.hasMeteredEndpoint || turnInfo.urls.length > 0,
    turnUrlCount: turnInfo.urls.length,
    turnHasCreds: Boolean(turnInfo.username && turnInfo.credential),
  });
});

if (fs.existsSync(FRONTEND_BUILD)) {
  app.use(express.static(FRONTEND_BUILD, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  }));
} else {
  app.get('/', (req, res) => {
    res.status(200).send('KRCC Chat Server is running ✅');
  });
}

// ─────────────────────────────────────────────
// Auth, Gmail Verification & Password REST APIs
// ─────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  try {
    const {
      name,
      username,
      email,
      dob,
      gender,
      password,
      confirmPassword,
      publicKey,
    } = req.body || {};

    const cleanName = (name || '').trim();
    const cleanUser = (username || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanDob = (dob || '').trim();
    const cleanGender = ALLOWED_GENDERS.includes(gender) ? gender : '';

    if (!cleanName || cleanName.length < 2 || cleanName.length > 50) {
      return res.status(400).json({ error: 'Full name must be 2–50 characters.' });
    }
    if (!cleanUser || cleanUser.length < 2 || cleanUser.length > 20) {
      return res.status(400).json({ error: 'Username must be 2–20 characters.' });
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUser)) {
      return res.status(400).json({ error: 'Username can only contain letters, numbers, _, ., -' });
    }
    if (!isValidGmail(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid Gmail address (e.g. yourname@gmail.com).' });
    }
    if (!cleanDob || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
      return res.status(400).json({ error: 'Please select a valid Date of Birth.' });
    }
    const dobDate = new Date(cleanDob);
    const now = new Date();
    const age = (now - dobDate) / (365.25 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(dobDate.getTime()) || age < 13 || age > 120) {
      return res.status(400).json({ error: 'You must be at least 13 years old to sign up.' });
    }
    if (!cleanGender) {
      return res.status(400).json({ error: 'Please select your gender.' });
    }
    const pwErr = store.validatePassword(password, cleanUser);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Password and re-entered password do not match.' });
    }

    const existingUser = await db.findUserCI(cleanUser);
    if (existingUser) {
      return res.status(409).json({ error: 'Username is already taken.' });
    }
    const existingEmail = await db.findUserByEmail(cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: 'This Gmail address is already registered.' });
    }

    const { salt, hash } = store.hashPassword(password);
    const otp = store.generateOtp();
    const otpHash = store.hashOtp(otp);

    await db.createUser({
      username: cleanUser,
      name: cleanName,
      email: cleanEmail,
      dob: cleanDob,
      gender: cleanGender,
      emailVerified: false,
      verificationOtpHash: otpHash,
      verificationOtpExpiry: Date.now() + OTP_TTL_MS,
      resetOtpHash: null,
      resetOtpExpiry: null,
      passwordHash: hash,
      salt,
      role: 'user',
      banned: false,
      bio: '',
      statusText: 'Available',
      avatarUrl: null,
      publicKey: publicKey || null,
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      createdAt: Date.now(),
      lastSeen: Date.now(),
    });

    const mailRes = await mailer.sendVerificationOtp(cleanEmail, cleanName, otp);
    await db.addAuditLog(
      'USER_REGISTER',
      cleanUser,
      cleanUser,
      `Registered (${cleanEmail}) — OTP ${mailRes.sent ? 'sent' : 'pending SMTP config'}`
    );

    if (!mailRes.sent) {
      return res.status(201).json({
        needsVerification: true,
        email: cleanEmail,
        username: cleanUser,
        emailSent: false,
        message: mailRes.configured
          ? `Account created, but failed to send OTP email: ${mailRes.error}. Please use Resend OTP.`
          : 'Account created! Server SMTP (SMTP_USER & SMTP_PASS) is not configured yet, so OTP email could not be delivered. Admin must configure Gmail SMTP on Render to verify users.',
      });
    }

    return res.status(201).json({
      needsVerification: true,
      email: cleanEmail,
      username: cleanUser,
      emailSent: true,
      message: `A 6-digit verification OTP has been sent to ${cleanEmail}. Verify it to sign in.`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/verify-email', async (req, res) => {
  try {
    const { email, username, otp, publicKey } = req.body || {};
    const identifier = (email || username || '').trim();
    const cleanOtp = String(otp || '').trim();
    if (!identifier || !cleanOtp) {
      return res.status(400).json({ error: 'Email and 6-digit OTP are required.' });
    }

    const user = await db.findUserByIdentifier(identifier);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (user.banned) {
      return res.status(403).json({ error: 'Account is banned by admin.' });
    }
    if (user.emailVerified) {
      const { token } = await issueSessionToken(user, req);
      const [friendsDetailed, roomsList, blockedWords] = await Promise.all([
        buildFriendsDetailed(user),
        listVisibleRoomsForUser(user.username, user.role),
        db.getBlockedWords(),
      ]);
      return res.json({
        token,
        user: { ...sanitize(user), friendsDetailed },
        rooms: roomsList,
        blockedWords,
      });
    }

    if (!user.verificationOtpHash || !user.verificationOtpExpiry || Date.now() > user.verificationOtpExpiry) {
      return res.status(400).json({ error: 'OTP has expired. Please click Resend OTP.' });
    }
    if (!store.verifyOtpHash(cleanOtp, user.verificationOtpHash)) {
      return res.status(400).json({ error: 'Invalid OTP code. Please check your Gmail and try again.' });
    }

    const patch = {
      emailVerified: true,
      verificationOtpHash: null,
      verificationOtpExpiry: null,
      lastSeen: Date.now(),
    };
    if (publicKey) patch.publicKey = publicKey;
    const updatedUser = await db.updateUser(user.username, patch);
    await db.addAuditLog('EMAIL_VERIFIED', user.username, user.email, 'Gmail address verified via OTP');

    const [friendsDetailed, roomsList, blockedWords] = await Promise.all([
      buildFriendsDetailed(updatedUser),
      listVisibleRoomsForUser(user.username, user.role),
      db.getBlockedWords(),
    ]);
    const { token } = await issueSessionToken(updatedUser, req);

    res.json({
      token,
      user: { ...sanitize(updatedUser), friendsDetailed },
      rooms: roomsList,
      blockedWords,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Verification failed.' });
  }
});

app.post('/api/auth/resend-otp', async (req, res) => {
  try {
    const identifier = ((req.body || {}).email || (req.body || {}).username || '').trim();
    if (!identifier) {
      return res.status(400).json({ error: 'Gmail address or username is required.' });
    }
    const user = await db.findUserByIdentifier(identifier);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (user.emailVerified) {
      return res.status(400).json({ error: 'This account is already verified. You can log in directly.' });
    }

    const otp = store.generateOtp();
    await db.updateUser(user.username, {
      verificationOtpHash: store.hashOtp(otp),
      verificationOtpExpiry: Date.now() + OTP_TTL_MS,
    });

    const mailRes = await mailer.sendVerificationOtp(user.email, user.name, otp);
    if (!mailRes.sent) {
      return res.status(500).json({
        error: mailRes.configured
          ? `Could not send email: ${mailRes.error}`
          : 'Server SMTP is not configured (SMTP_USER / SMTP_PASS missing).',
      });
    }
    res.json({ ok: true, message: `New verification OTP sent to ${user.email}.` });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to resend OTP.' });
  }
});

// ─────────────────────────────────────────────
// Google Sign-In / Sign-Up + First-Time Profile Completion Gate
// ─────────────────────────────────────────────
app.get('/api/auth/config', (req, res) => {
  res.json({
    googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  });
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!clientId) {
      return res.status(503).json({
        error: 'Google Sign-In is currently unavailable. Please sign in with your Gmail and password.',
      });
    }
    const { credential, publicKey } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ error: 'Missing Google credential token.' });
    }

    // Verify ID token directly with Google's tokeninfo endpoint
    const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const info = await resp.json().catch(() => ({}));
    if (!resp.ok || !info.email) {
      return res.status(401).json({ error: 'Invalid or expired Google token.' });
    }
    if (info.aud !== clientId) {
      return res.status(401).json({ error: 'Google token audience mismatch.' });
    }
    if (!(info.email_verified === true || info.email_verified === 'true')) {
      return res.status(401).json({ error: 'Google account email is not verified.' });
    }

    const email = info.email.trim().toLowerCase();
    let user = await db.findUserByEmail(email);
    let isNewUser = false;

    if (user) {
      if (user.banned) {
        return res.status(403).json({ error: 'Your account has been banned by an administrator.' });
      }
      const patch = { emailVerified: true, lastSeen: Date.now() };
      if (!user.googleSub && info.sub) patch.googleSub = info.sub;
      if (!user.avatarUrl && info.picture) patch.avatarUrl = info.picture;
      if (publicKey) patch.publicKey = publicKey;
      user = await db.updateUser(user.username, patch);
    } else {
      isNewUser = true;
      const basePrefix = (email.split('@')[0] || 'user').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 12) || 'user';
      const tempUsername = `g_${basePrefix}_${Math.random().toString(36).slice(2, 6)}`;
      const randomPass = `G!${Math.random().toString(36).slice(2)}${Date.now()}`;
      const { salt, hash } = store.hashPassword(randomPass);
      user = await db.createUser({
        username: tempUsername,
        name: (info.name || basePrefix).trim().slice(0, 50),
        email,
        dob: '',
        gender: 'Prefer not to say',
        emailVerified: true,
        authProvider: 'google',
        googleSub: info.sub || null,
        profileCompleted: false, // Mandatory profile setup on first Google sign-up!
        passwordHash: hash,
        salt,
        role: 'user',
        avatarUrl: info.picture || null,
        publicKey: publicKey || null,
      });
      await db.addAuditLog('GOOGLE_SIGNUP', user.username, email, 'New user signed up via Google (profile pending)');
    }

    const { token } = await issueSessionToken(user, req);
    const needsProfileCompletion = user.profileCompleted === false;
    const roomsList = await listVisibleRoomsForUser(user.username, user.role);
    const blockedWords = await db.getBlockedWords();
    res.json({
      ok: true,
      token,
      user: { ...sanitize(user), friendsDetailed: await buildFriendsDetailed(user) },
      rooms: roomsList,
      blockedWords,
      isNewUser,
      needsProfileCompletion,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Google Sign-In failed.' });
  }
});

app.post('/api/auth/complete-profile', requireAuth, async (req, res) => {
  try {
    const oldUsername = req.user.username;
    const { name, username, dob, gender, bio, password, confirmPassword, publicKey } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanUser = String(username || '').trim();
    const cleanDob = String(dob || '').trim();
    const cleanGender = String(gender || '').trim();
    const cleanBio = String(bio || '').trim().slice(0, 200);

    if (cleanName.length < 2) return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    if (!/^[a-zA-Z0-9_.-]{2,24}$/.test(cleanUser)) {
      return res.status(400).json({ error: 'Username must be 2–24 chars (letters, numbers, _, ., -).' });
    }
    if (!cleanDob) return res.status(400).json({ error: 'Date of Birth is required.' });
    if (!ALLOWED_GENDERS.includes(cleanGender)) return res.status(400).json({ error: 'Please select a valid gender.' });

    if (cleanUser.toLowerCase() !== oldUsername.toLowerCase()) {
      const taken = await db.findUserCI(cleanUser);
      if (taken) return res.status(409).json({ error: 'That username is already taken. Choose another one.' });
    }

    const patch = {
      name: cleanName,
      dob: cleanDob,
      gender: cleanGender,
      bio: cleanBio,
      profileCompleted: true,
      lastSeen: Date.now(),
    };
    if (publicKey) patch.publicKey = publicKey;

    if (password) {
      const pwErr = store.validatePassword(password, cleanUser);
      if (pwErr) return res.status(400).json({ error: pwErr });
      if (password !== confirmPassword) return res.status(400).json({ error: 'Passwords do not match.' });
      const { salt, hash } = store.hashPassword(password);
      patch.salt = salt;
      patch.passwordHash = hash;
    }

    const updated = await db.renameUser(oldUsername, cleanUser, patch);
    if (!updated) return res.status(404).json({ error: 'User account not found.' });

    await db.addAuditLog('PROFILE_COMPLETED', updated.username, updated.email, 'Completed first-time Google profile');

    // Issue fresh JWT signed with the chosen canonical username (keeps same sid!)
    const newToken = store.signToken({
      username: updated.username,
      role: updated.role,
      ...(req.sid ? { sid: req.sid } : {}),
    });
    const roomsList = await listVisibleRoomsForUser(updated.username, updated.role);
    const blockedWords = await db.getBlockedWords();
    res.json({
      ok: true,
      token: newToken,
      user: { ...sanitize(updated), friendsDetailed: await buildFriendsDetailed(updated) },
      rooms: roomsList,
      blockedWords,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not save profile.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, email, identifier, password, publicKey } = req.body || {};
    const loginId = (identifier || email || username || '').trim();
    if (!loginId || !password) {
      return res.status(400).json({ error: 'Gmail/Username and password are required.' });
    }

    const user = await db.findUserByIdentifier(loginId);
    if (!user || !store.verifyPassword(password, user.salt, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid Gmail/username or password.' });
    }
    if (user.banned) {
      return res.status(403).json({ error: 'Account is banned by admin.' });
    }
    if (user.emailVerified === false && user.role !== 'admin') {
      return res.status(403).json({
        error: 'Your Gmail address is not verified yet. Please verify your OTP first.',
        needsVerification: true,
        email: user.email,
        username: user.username,
      });
    }

    if (user.twoFactorEnabled) {
      const challengeToken = require('crypto').randomBytes(24).toString('hex');
      const otp = store.generateOtp();
      const expiry = Date.now() + TWO_FA_TTL_MS;
      await db.updateUser(user.username, {
        twoFactorChallengeHash: store.hashOtp(challengeToken),
        twoFactorChallengeExpiry: expiry,
        twoFactorOtpHash: store.hashOtp(otp),
        twoFactorOtpExpiry: expiry,
        twoFactorOtpPurpose: 'login',
      });
      mailer.sendTwoFactorOtp(user.email, user.name, otp, 'login')
        .catch((e) => console.error('2FA login OTP email failed:', e.message));
      return res.json({
        requiresTwoFactor: true,
        challengeToken,
        username: user.username,
        maskedEmail: maskEmail(user.email),
      });
    }

    const patch = { lastSeen: Date.now() };
    if (publicKey) patch.publicKey = publicKey;
    const updatedUser = await db.updateUser(user.username, patch);
    await db.addAuditLog('USER_LOGIN', user.username, user.username, `Logged in (${user.role})`);

    const [friendsDetailed, roomsList, blockedWords] = await Promise.all([
      buildFriendsDetailed(updatedUser),
      listVisibleRoomsForUser(updatedUser.username, updatedUser.role),
      db.getBlockedWords(),
    ]);

    const { token } = await issueSessionToken(updatedUser, req);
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

app.post('/api/auth/login/verify-2fa', async (req, res) => {
  try {
    const { username, challengeToken, code, publicKey } = req.body || {};
    const cleanCode = String(code || '').trim();
    if (!username || !challengeToken || !cleanCode) {
      return res.status(400).json({ error: 'Verification code is required.' });
    }
    const user = await db.findUserCI(String(username).trim());
    if (!user || !user.twoFactorChallengeHash || !user.twoFactorChallengeExpiry || Date.now() > user.twoFactorChallengeExpiry) {
      return res.status(401).json({ error: '2FA session expired. Please sign in again.' });
    }
    if (!store.verifyOtpHash(String(challengeToken), user.twoFactorChallengeHash)) {
      return res.status(401).json({ error: 'Invalid 2FA session. Please sign in again.' });
    }

    let ok = false;
    let remainingHashes = Array.isArray(user.twoFactorBackupHashes) ? user.twoFactorBackupHashes : [];
    let usedBackup = false;

    if (/^\d{6}$/.test(cleanCode) && user.twoFactorOtpHash && user.twoFactorOtpExpiry && Date.now() <= user.twoFactorOtpExpiry) {
      ok = store.verifyOtpHash(cleanCode, user.twoFactorOtpHash);
    }
    if (!ok) {
      const check = await consumeBackupCodeIfValid(user, cleanCode);
      if (check.matched) {
        ok = true;
        usedBackup = true;
        remainingHashes = check.remainingHashes;
      }
    }
    if (!ok) {
      return res.status(401).json({ error: 'Invalid or expired 2FA / backup code.' });
    }

    const patch = {
      twoFactorChallengeHash: null,
      twoFactorChallengeExpiry: null,
      twoFactorOtpHash: null,
      twoFactorOtpExpiry: null,
      twoFactorOtpPurpose: null,
      twoFactorBackupHashes: remainingHashes,
      lastSeen: Date.now(),
    };
    if (publicKey) patch.publicKey = publicKey;
    const updatedUser = await db.updateUser(user.username, patch);
    await db.addAuditLog(
      'USER_LOGIN_2FA',
      user.username,
      user.username,
      usedBackup ? 'Logged in using 2FA backup code' : 'Logged in with email 2FA'
    );

    const [friendsDetailed, roomsList, blockedWords] = await Promise.all([
      buildFriendsDetailed(updatedUser),
      listVisibleRoomsForUser(updatedUser.username, updatedUser.role),
      db.getBlockedWords(),
    ]);
    const { token } = await issueSessionToken(updatedUser, req);
    res.json({
      token,
      user: { ...sanitize(updatedUser), friendsDetailed },
      rooms: roomsList,
      blockedWords,
      usedBackup,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || '2FA verification failed.' });
  }
});

app.post('/api/auth/login/resend-2fa', async (req, res) => {
  try {
    const { username, challengeToken } = req.body || {};
    if (!username || !challengeToken) return res.status(400).json({ error: 'Missing challenge token.' });
    const user = await db.findUserCI(String(username).trim());
    if (!user || !user.twoFactorChallengeHash || !user.twoFactorChallengeExpiry || Date.now() > user.twoFactorChallengeExpiry) {
      return res.status(401).json({ error: '2FA session expired. Please sign in again.' });
    }
    if (!store.verifyOtpHash(String(challengeToken), user.twoFactorChallengeHash)) {
      return res.status(401).json({ error: 'Invalid 2FA session.' });
    }
    const otp = store.generateOtp();
    await db.updateUser(user.username, {
      twoFactorOtpHash: store.hashOtp(otp),
      twoFactorOtpExpiry: Date.now() + TWO_FA_TTL_MS,
      twoFactorOtpPurpose: 'login',
    });
    const mailRes = await mailer.sendTwoFactorOtp(user.email, user.name, otp, 'login');
    res.json({ ok: true, mailSent: Boolean(mailRes?.sent), maskedEmail: maskEmail(user.email) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not resend 2FA code.' });
  }
});

app.post('/api/auth/2fa/request-enable', requireAuth, async (req, res) => {
  if (!mailer.isRealRecipientEmail(req.user.email)) {
    return res.status(400).json({ error: 'A verified real email address is required to enable 2FA.' });
  }
  const otp = store.generateOtp();
  await db.updateUser(req.user.username, {
    twoFactorOtpHash: store.hashOtp(otp),
    twoFactorOtpExpiry: Date.now() + TWO_FA_TTL_MS,
    twoFactorOtpPurpose: 'enable',
  });
  const mailRes = await mailer.sendTwoFactorOtp(req.user.email, req.user.name, otp, 'enable');
  if (!mailRes?.sent) {
    return res.status(502).json({ error: mailRes?.error || 'Could not send 2FA verification email.' });
  }
  res.json({ ok: true, maskedEmail: maskEmail(req.user.email) });
});

app.post('/api/auth/2fa/confirm-enable', requireAuth, async (req, res) => {
  const cleanCode = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) return res.status(400).json({ error: 'Enter the 6-digit code sent to your email.' });
  const user = req.user;
  if (
    user.twoFactorOtpPurpose !== 'enable' ||
    !user.twoFactorOtpHash ||
    !user.twoFactorOtpExpiry ||
    Date.now() > user.twoFactorOtpExpiry
  ) {
    return res.status(400).json({ error: 'Verification code expired. Request a new code.' });
  }
  if (!store.verifyOtpHash(cleanCode, user.twoFactorOtpHash)) {
    return res.status(401).json({ error: 'Invalid verification code.' });
  }
  const backupCodes = generateBackupCodes(8);
  const backupHashes = backupCodes.map((c) => store.hashOtp(normalizeRecoveryCode(c)));
  const updated = await db.updateUser(user.username, {
    twoFactorEnabled: true,
    twoFactorOtpHash: null,
    twoFactorOtpExpiry: null,
    twoFactorOtpPurpose: null,
    twoFactorBackupHashes: backupHashes,
  });
  await db.addAuditLog('2FA_ENABLED', user.username, user.username, 'Enabled email 2FA');
  pushNotification({
    recipient: user.username,
    type: 'login',
    actor: user.username,
    actorName: user.name || user.username,
    message: 'Two-Factor Authentication (2FA) is now turned ON for your account',
  });
  res.json({ ok: true, backupCodes, user: sanitize(updated) });
});

app.post('/api/auth/2fa/request-disable', requireAuth, async (req, res) => {
  const otp = store.generateOtp();
  await db.updateUser(req.user.username, {
    twoFactorOtpHash: store.hashOtp(otp),
    twoFactorOtpExpiry: Date.now() + TWO_FA_TTL_MS,
    twoFactorOtpPurpose: 'disable',
  });
  const mailRes = await mailer.sendTwoFactorOtp(req.user.email, req.user.name, otp, 'disable');
  if (!mailRes?.sent) {
    return res.status(502).json({ error: mailRes?.error || 'Could not send email code.' });
  }
  res.json({ ok: true, maskedEmail: maskEmail(req.user.email) });
});

app.post('/api/auth/2fa/disable', requireAuth, async (req, res) => {
  const { password, code } = req.body || {};
  const user = req.user;
  let verified = false;

  if (password && store.verifyPassword(String(password), user.salt, user.passwordHash)) {
    verified = true;
  } else if (code) {
    const cleanCode = String(code).trim();
    if (
      user.twoFactorOtpPurpose === 'disable' &&
      user.twoFactorOtpHash &&
      user.twoFactorOtpExpiry &&
      Date.now() <= user.twoFactorOtpExpiry &&
      store.verifyOtpHash(cleanCode, user.twoFactorOtpHash)
    ) {
      verified = true;
    } else {
      const check = await consumeBackupCodeIfValid(user, cleanCode);
      if (check.matched) verified = true;
    }
  }
  if (!verified) {
    return res.status(401).json({ error: 'Enter your current password, email OTP, or backup code to disable 2FA.' });
  }
  const updated = await db.updateUser(user.username, {
    twoFactorEnabled: false,
    twoFactorOtpHash: null,
    twoFactorOtpExpiry: null,
    twoFactorOtpPurpose: null,
    twoFactorBackupHashes: [],
    twoFactorChallengeHash: null,
    twoFactorChallengeExpiry: null,
  });
  await db.addAuditLog('2FA_DISABLED', user.username, user.username, 'Disabled email 2FA');
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/auth/2fa/regenerate-codes', requireAuth, async (req, res) => {
  if (!req.user.twoFactorEnabled) {
    return res.status(400).json({ error: 'Enable 2FA first before generating backup codes.' });
  }
  const { password } = req.body || {};
  if (req.user.authProvider !== 'google') {
    if (!password || !store.verifyPassword(String(password), req.user.salt, req.user.passwordHash)) {
      return res.status(401).json({ error: 'Enter your current password to regenerate backup codes.' });
    }
  }
  const backupCodes = generateBackupCodes(8);
  const backupHashes = backupCodes.map((c) => store.hashOtp(normalizeRecoveryCode(c)));
  const updated = await db.updateUser(req.user.username, { twoFactorBackupHashes: backupHashes });
  await db.addAuditLog('2FA_CODES_REGEN', req.user.username, req.user.username, 'Regenerated 2FA backup codes');
  res.json({ ok: true, backupCodes, user: sanitize(updated) });
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const cleanEmail = ((req.body || {}).email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Please enter your registered Gmail address.' });
    }
    const user = await db.findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No account found with that Gmail address.' });
    }

    const otp = store.generateOtp();
    await db.updateUser(user.username, {
      resetOtpHash: store.hashOtp(otp),
      resetOtpExpiry: Date.now() + OTP_TTL_MS,
    });

    const mailRes = await mailer.sendPasswordResetOtp(user.email, user.name, otp);
    if (!mailRes.sent) {
      return res.status(500).json({
        error: mailRes.configured
          ? `Could not send reset email: ${mailRes.error}`
          : 'Server SMTP is not configured (SMTP_USER / SMTP_PASS missing).',
      });
    }
    await db.addAuditLog('PASSWORD_RESET_REQUEST', user.username, user.email, 'Password reset OTP sent');
    res.json({ ok: true, message: `Password reset OTP sent to ${user.email}.` });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to request password reset.' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { email, otp, resetToken, newPassword, confirmPassword } = req.body || {};
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || (!otp && !resetToken) || !newPassword) {
      return res.status(400).json({ error: 'Email, OTP or reset link token, and new password are required.' });
    }
    const resetPwErr = store.validatePassword(newPassword);
    if (resetPwErr) {
      return res.status(400).json({ error: resetPwErr });
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const user = await db.findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    let valid = false;
    if (resetToken) {
      valid = Boolean(
        user.resetTokenHash &&
        user.resetTokenExpiry &&
        Date.now() <= user.resetTokenExpiry &&
        store.verifyOtpHash(resetToken, user.resetTokenHash)
      );
      if (!valid) {
        return res.status(400).json({ error: 'This password reset link is invalid or expired.' });
      }
    } else {
      if (!user.resetOtpHash || !user.resetOtpExpiry || Date.now() > user.resetOtpExpiry) {
        return res.status(400).json({ error: 'Reset OTP has expired. Request a new one.' });
      }
      if (!store.verifyOtpHash(otp, user.resetOtpHash)) {
        return res.status(400).json({ error: 'Invalid OTP code.' });
      }
      valid = true;
    }

    const { salt, hash } = store.hashPassword(newPassword);
    await db.updateUser(user.username, {
      passwordHash: hash,
      salt,
      resetOtpHash: null,
      resetOtpExpiry: null,
      resetTokenHash: null,
      resetTokenExpiry: null,
    });
    const revokedSids = await db.revokeAllUserSessions(user.username);
    kickSocketsBySessionIds(user.username, revokedSids, 'Your password was reset. Please sign in again.');
    await db.addAuditLog('PASSWORD_RESET', user.username, user.email, resetToken ? 'Password reset via email link' : 'Password reset via Gmail OTP');

    const canAlert = canSendPrefEmail(user, 'security');
    if (canAlert) {
      createResetLinkForUser(user, req).then((resetUrl) => {
        return mailer.sendPasswordChangedAlert(user.email, user.name, user.username, resetUrl);
      }).catch((e) => console.error('Background reset alert email failed:', e.message));
    }
    res.json({
      ok: true,
      emailAlertSent: canAlert,
      message: canAlert
        ? `Password reset successful! Security alert with reset link sent to ${user.email}. All old sessions logged out.`
        : 'Password reset successful! All old sessions logged out. You can now sign in.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Password reset failed.' });
  }
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    const chPwErr = store.validatePassword(newPassword, req.user.username);
    if (chPwErr) {
      return res.status(400).json({ error: chPwErr });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New password and re-entered password do not match.' });
    }

    const user = req.user;
    if (!store.verifyPassword(currentPassword, user.salt, user.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const { salt, hash } = store.hashPassword(newPassword);
    await db.updateUser(user.username, { passwordHash: hash, salt });
    // Revoke all other devices for security
    const revokedSids = await db.revokeOtherSessions(user.username, req.sid || '__none__');
    kickSocketsBySessionIds(user.username, revokedSids, 'Your password was changed on another device.');
    await db.addAuditLog('PASSWORD_CHANGE', user.username, user.email || user.username, 'User changed password (other sessions revoked)');

    const targetEmail = (user.email || '').trim().toLowerCase();
    const canAlert = canSendPrefEmail(user, 'security');
    if (canAlert) {
      // Generate a one-time "If not you, click here to reset" link and send strictly to registered user's Gmail
      createResetLinkForUser(user, req).then((resetUrl) => {
        return mailer.sendPasswordChangedAlert(targetEmail, user.name, user.username, resetUrl);
      }).catch((e) => console.error('Background password alert email failed:', e.message));
    }

    res.json({
      ok: true,
      emailAlertSent: canAlert,
      revokedSessions: revokedSids.length,
      message: canAlert
        ? `Password updated! Alert email with "If not you, reset password" link is being sent to ${targetEmail}.`
        : mailer.isRealRecipientEmail(targetEmail)
          ? 'Password updated! (Email server not configured for alerts.)'
          : 'Password updated! (No real Gmail is linked to this account.)',
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Password change failed.' });
  }
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  if (req.sid) {
    await db.revokeSession(req.sid, req.user.username);
    kickSocketsBySessionIds(req.user.username, [req.sid], 'Logged out.');
  }
  res.json({ ok: true });
});

app.get('/api/auth/sessions', requireAuth, async (req, res) => {
  const sessions = await db.listUserSessions(req.user.username);
  res.json({
    sessions: sessions.map((s) => ({
      sid: s.sid,
      device: s.device,
      ip: s.ip,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      isCurrent: Boolean(req.sid && s.sid === req.sid),
    })),
  });
});

app.delete('/api/auth/sessions/:sid', requireAuth, async (req, res) => {
  const sid = req.params.sid;
  const revoked = await db.revokeSession(sid, req.user.username);
  if (!revoked) return res.status(404).json({ error: 'Session not found.' });
  kickSocketsBySessionIds(req.user.username, [sid], 'This session was logged out from your account settings.');
  await db.addAuditLog('SESSION_REVOKE', req.user.username, sid, `Logged out device ${revoked.device}`);
  res.json({ ok: true, wasCurrent: sid === req.sid });
});

app.post('/api/auth/sessions/revoke-others', requireAuth, async (req, res) => {
  const revokedSids = await db.revokeOtherSessions(req.user.username, req.sid || '__none__');
  kickSocketsBySessionIds(req.user.username, revokedSids, 'All other sessions were logged out.');
  await db.addAuditLog('SESSION_REVOKE_OTHERS', req.user.username, req.user.username, `Logged out ${revokedSids.length} other devices`);
  res.json({ ok: true, revokedCount: revokedSids.length });
});

app.put('/api/auth/email-prefs', requireAuth, async (req, res) => {
  const cur = req.user.emailPrefs || { security: true, friends: true, messages: true, profile: true };
  const next = {
    security: true, // Always keep security alerts enabled
    friends: req.body?.friends !== undefined ? Boolean(req.body.friends) : cur.friends !== false,
    messages: req.body?.messages !== undefined ? Boolean(req.body.messages) : cur.messages !== false,
    profile: req.body?.profile !== undefined ? Boolean(req.body.profile) : cur.profile !== false,
  };
  const updated = await db.updateUser(req.user.username, { emailPrefs: next });
  res.json({ ok: true, emailPrefs: sanitize(updated).emailPrefs });
});

app.put('/api/auth/settings', requireAuth, async (req, res) => {
  const user = req.user;
  const patch = {};
  if (['public', 'personal', 'private'].includes(req.body?.accountMode)) {
    patch.accountMode = req.body.accountMode;
    patch.isPrivateAccount = req.body.accountMode === 'private';
  } else if (typeof req.body?.isPrivateAccount === 'boolean') {
    patch.isPrivateAccount = req.body.isPrivateAccount;
    patch.accountMode = req.body.isPrivateAccount ? 'private' : 'public';
  }
  if (req.body?.messagePrivacy === 'everyone' || req.body?.messagePrivacy === 'friends') {
    patch.messagePrivacy = req.body.messagePrivacy;
  }
  if (Array.isArray(req.body?.hiddenWords)) {
    const cleaned = [...new Set(
      req.body.hiddenWords
        .map((w) => String(w || '').trim().toLowerCase().slice(0, 40))
        .filter(Boolean)
    )].slice(0, 50);
    patch.hiddenWords = cleaned;
  }
  if (req.body?.notifPrefs && typeof req.body.notifPrefs === 'object') {
    const cur = user.notifPrefs || { friends: true, messages: true, posts: true, logins: true };
    patch.notifPrefs = {
      friends: req.body.notifPrefs.friends !== undefined ? Boolean(req.body.notifPrefs.friends) : cur.friends !== false,
      messages: req.body.notifPrefs.messages !== undefined ? Boolean(req.body.notifPrefs.messages) : cur.messages !== false,
      posts: req.body.notifPrefs.posts !== undefined ? Boolean(req.body.notifPrefs.posts) : cur.posts !== false,
      logins: req.body.notifPrefs.logins !== undefined ? Boolean(req.body.notifPrefs.logins) : cur.logins !== false,
    };
  }
  const updated = Object.keys(patch).length ? await db.updateUser(user.username, patch) : user;
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/auth/close-friends/:target', requireAuth, async (req, res) => {
  const target = String(req.params.target || '').trim();
  if (!target || target === req.user.username) return res.status(400).json({ error: 'Invalid user.' });
  const list = new Set(Array.isArray(req.user.closeFriends) ? req.user.closeFriends : []);
  let added = false;
  if (list.has(target)) {
    list.delete(target);
  } else {
    if (!(req.user.friends || []).includes(target)) {
      return res.status(400).json({ error: 'You can only add your friends to Close Friends.' });
    }
    list.add(target);
    added = true;
  }
  const updated = await db.updateUser(req.user.username, { closeFriends: [...list] });
  res.json({ ok: true, added, closeFriends: [...list], user: sanitize(updated) });
});

app.post('/api/auth/block/:target', requireAuth, async (req, res) => {
  const targetName = String(req.params.target || '').trim();
  if (!targetName || targetName === req.user.username) return res.status(400).json({ error: 'Invalid user.' });
  const targetUser = await db.findUser(targetName);
  if (!targetUser) return res.status(404).json({ error: 'User not found.' });
  const blocked = new Set(Array.isArray(req.user.blockedUsers) ? req.user.blockedUsers : []);
  let isBlocked = false;
  if (blocked.has(targetName)) {
    blocked.delete(targetName);
    isBlocked = false;
  } else {
    blocked.add(targetName);
    isBlocked = true;
    // Clean up any pending requests / close friend link on block
    const nextClose = (req.user.closeFriends || []).filter((u) => u !== targetName);
    const nextIn = (req.user.incomingRequests || []).filter((u) => u !== targetName);
    const nextOut = (req.user.outgoingRequests || []).filter((u) => u !== targetName);
    await db.updateUser(req.user.username, {
      blockedUsers: [...blocked],
      closeFriends: nextClose,
      incomingRequests: nextIn,
      outgoingRequests: nextOut,
    });
    const updatedAfter = await db.findUser(req.user.username);
    return res.json({ ok: true, blocked: isBlocked, blockedUsers: [...blocked], user: sanitize(updatedAfter) });
  }
  const updated = await db.updateUser(req.user.username, { blockedUsers: [...blocked] });
  res.json({ ok: true, blocked: isBlocked, blockedUsers: [...blocked], user: sanitize(updated) });
});

app.get('/api/users/suggestions', requireAuth, async (req, res) => {
  const me = req.user;
  const exclude = new Set([
    me.username,
    ...(me.friends || []),
    ...(me.blockedUsers || []),
  ]);
  const myFriends = new Set(me.friends || []);
  const allUsers = await db.listUsers();
  const suggestions = allUsers
    .filter((u) => !u.banned && u.profileCompleted !== false && !exclude.has(u.username))
    .map((u) => {
      const theirFriends = Array.isArray(u.friends) ? u.friends : [];
      const mutuals = theirFriends.filter((f) => myFriends.has(f)).length;
      return {
        username: u.username,
        name: u.name || u.username,
        avatarUrl: u.avatarUrl || null,
        bio: u.bio || '',
        online: isUserOnline(u.username),
        mutuals,
        requestedByMe: (me.outgoingRequests || []).includes(u.username),
        requestedMe: (me.incomingRequests || []).includes(u.username),
      };
    })
    .sort((a, b) => (b.mutuals - a.mutuals) || (Number(b.online) - Number(a.online)))
    .slice(0, 12);
  res.json({ suggestions });
});

app.get('/api/account/activity', requireAuth, async (req, res) => {
  const me = req.user;
  const allPosts = await db.listPosts({
    includeArchived: true,
    limit: 500,
    projection: 'author archived highlighted comments.author reactions likes',
  });
  const myPosts = allPosts.filter((p) => p.author === me.username);
  let commentsGiven = 0;
  let reactionsGiven = 0;
  for (const p of allPosts) {
    if (Array.isArray(p.comments)) {
      commentsGiven += p.comments.filter((c) => c.author === me.username).length;
    }
    if (p.reactions && typeof p.reactions === 'object' && p.reactions[me.username]) {
      reactionsGiven += 1;
    } else if (Array.isArray(p.likes) && p.likes.includes(me.username)) {
      reactionsGiven += 1;
    }
  }
  res.json({
    activity: {
      totalPosts: myPosts.filter((p) => !p.archived).length,
      highlightedPosts: myPosts.filter((p) => p.highlighted && !p.archived).length,
      archivedPosts: myPosts.filter((p) => Boolean(p.archived)).length,
      savedPosts: Array.isArray(me.savedPosts) ? me.savedPosts.length : 0,
      friendsCount: (me.friends || []).length,
      closeFriendsCount: (me.closeFriends || []).length,
      blockedCount: (me.blockedUsers || []).length,
      commentsGiven,
      reactionsGiven,
      joinedAt: me.createdAt || null,
      twoFactorEnabled: Boolean(me.twoFactorEnabled),
    },
  });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const [friendsDetailed, roomsList, blockedWords] = await Promise.all([
    buildFriendsDetailed(req.user),
    listVisibleRoomsForUser(req.user.username, req.user.role),
    db.getBlockedWords(),
  ]);
  res.json({
    user: { ...sanitize(req.user), friendsDetailed },
    rooms: roomsList,
    blockedWords,
  });
});

app.put('/api/auth/profile', requireAuth, async (req, res) => {
  const { name, bio, statusText, gender, dob, avatarUrl } = req.body || {};
  const patch = {};
  const changed = [];
  if (typeof name === 'string' && name.trim().length >= 2 && name.trim() !== req.user.name) {
    patch.name = name.trim().slice(0, 50);
    changed.push('Full Name');
  }
  if (typeof bio === 'string' && bio !== (req.user.bio || '')) {
    patch.bio = bio.slice(0, 300);
    changed.push('Bio');
  }
  if (typeof statusText === 'string' && (statusText.slice(0, 40) || 'Available') !== (req.user.statusText || 'Available')) {
    patch.statusText = statusText.slice(0, 40) || 'Available';
    changed.push('Status');
  }
  if (gender && ALLOWED_GENDERS.includes(gender) && gender !== req.user.gender) {
    patch.gender = gender;
    changed.push('Gender');
  }
  if (typeof dob === 'string' && (!dob || /^\d{4}-\d{2}-\d{2}$/.test(dob)) && dob !== (req.user.dob || '')) {
    patch.dob = dob;
    changed.push('Date of Birth');
  }
  if (avatarUrl !== undefined && avatarUrl !== req.user.avatarUrl && (avatarUrl === null || (typeof avatarUrl === 'string' && avatarUrl.length < 2_500_000))) {
    patch.avatarUrl = avatarUrl;
    changed.push('Avatar');
  }

  const updated = Object.keys(patch).length ? await db.updateUser(req.user.username, patch) : req.user;
  await db.addAuditLog('PROFILE_UPDATE', req.user.username, req.user.username, `Updated: ${changed.join(', ') || 'none'}`);

  if (changed.length && canSendPrefEmail(req.user, 'profile')) {
    mailer.sendProfileUpdatedEmail(req.user.email, updated.name, req.user.username, changed, getAppBaseUrl(req))
      .catch((e) => console.error('Profile email failed:', e.message));
  }
  res.json({ ok: true, user: sanitize(updated) });
});

app.post('/api/auth/public-key', requireAuth, async (req, res) => {
  const { publicKey } = req.body || {};
  if (!publicKey) return res.status(400).json({ error: 'publicKey is required.' });
  await db.updateUser(req.user.username, { publicKey });
  notifyFriendsKeyUpdated(req.user.username, publicKey).catch(() => {});
  res.json({ ok: true });
});

// Server-side AES-256-GCM encrypted key vault so a user's own devices (phone, laptop,
// cleared browser) share the same ECDH key pair and can decrypt older messages.
const nodeCrypto = require('crypto');
function deriveVaultKey(username) {
  const secret = process.env.KRCC_KEY_VAULT_SECRET || process.env.JWT_SECRET || 'krcc-default-vault-secret-change-in-env';
  return nodeCrypto.createHash('sha256').update(`${secret}:krcc-e2ee-vault:${String(username).toLowerCase()}`).digest();
}
function encryptVaultBundle(username, bundle) {
  const key = deriveVaultKey(username);
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify(bundle);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    x: bundle.publicKeyJwk.x,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: enc.toString('base64'),
    savedAt: Date.now(),
  };
}
function decryptVaultBundle(username, record) {
  if (!record?.ct || !record?.iv || !record?.tag) return null;
  try {
    const key = deriveVaultKey(username);
    const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(record.ct, 'base64')),
      decipher.final(),
    ]);
    const parsed = JSON.parse(dec.toString('utf8'));
    if (parsed?.publicKeyJwk?.x && parsed?.privateKeyJwk?.d) return parsed;
  } catch {}
  return null;
}
function isValidKeyBundle(b) {
  return Boolean(b && b.publicKeyJwk?.x && b.publicKeyJwk?.y && b.privateKeyJwk?.d);
}

app.post('/api/auth/e2ee-key-vault', requireAuth, async (req, res) => {
  const me = req.user;
  const { primaryBundle, localBundles } = req.body || {};
  const incoming = [];
  if (isValidKeyBundle(primaryBundle)) incoming.push(primaryBundle);
  if (Array.isArray(localBundles)) {
    for (const b of localBundles) {
      if (isValidKeyBundle(b)) incoming.push(b);
    }
  }

  // Load existing encrypted vault + history from DB
  const rawPrimary = me.e2eeKeyVault ? decryptVaultBundle(me.username, me.e2eeKeyVault) : null;
  const existingHistRaw = Array.isArray(me.e2eeKeyHistory) ? me.e2eeKeyHistory : [];
  const mergedMap = new Map(); // key = publicKeyJwk.x -> { bundle, record }

  const putEntry = (bundle, existingRec = null) => {
    if (!isValidKeyBundle(bundle)) return;
    const x = bundle.publicKeyJwk.x;
    if (!mergedMap.has(x)) {
      mergedMap.set(x, { bundle, record: existingRec || encryptVaultBundle(me.username, bundle) });
    }
  };

  if (rawPrimary) putEntry(rawPrimary, me.e2eeKeyVault);
  for (const rec of existingHistRaw) {
    const dec = decryptVaultBundle(me.username, rec);
    if (dec) putEntry(dec, rec);
  }
  for (const b of incoming) {
    putEntry(b);
  }

  // Keep existing canonical primary bundle if present so new devices never clobber it!
  const canonical = rawPrimary || incoming[0] || null;
  let canonicalRec = me.e2eeKeyVault || null;
  if (!rawPrimary && canonical) {
    canonicalRec = mergedMap.get(canonical.publicKeyJwk.x)?.record || encryptVaultBundle(me.username, canonical);
  }

  const historyRecords = [...mergedMap.values()].map((e) => e.record).slice(0, 12);
  const historyBundles = [...mergedMap.values()].map((e) => e.bundle).slice(0, 12);

  const patch = {};
  let changed = false;
  if (canonical && !rawPrimary) {
    patch.e2eeKeyVault = canonicalRec;
    patch.publicKey = canonical.publicKeyJwk;
    changed = true;
  } else if (canonical && (!me.publicKey || me.publicKey.x !== canonical.publicKeyJwk.x)) {
    patch.publicKey = canonical.publicKeyJwk;
    changed = true;
  }
  if (historyRecords.length !== existingHistRaw.length) {
    patch.e2eeKeyHistory = historyRecords;
    changed = true;
  }
  if (changed) {
    await db.updateUser(me.username, patch);
    if (patch.publicKey) {
      notifyFriendsKeyUpdated(me.username, patch.publicKey).catch(() => {});
    }
  }

  res.json({
    ok: true,
    primaryBundle: canonical,
    historyBundles,
  });
});

// ─────────────────────────────────────────────
// Rooms, User Search & Profiles
// ─────────────────────────────────────────────
// Fast STUN defaults (replaces dead openrelay.metered.ca) + optional TURN via env vars
let cachedIceServers = null;
let cachedIceAt = 0;
let cachedHasTurn = false;
const ICE_CACHE_TTL_MS = 15 * 60 * 1000;
const ICE_EMPTY_CACHE_TTL_MS = 30 * 1000;

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function iceListHasTurn(list = []) {
  return list.some((s) => {
    const u = s?.urls;
    if (Array.isArray(u)) return u.some((x) => /^turns?:/i.test(String(x || '').trim()));
    return /^turns?:/i.test(String(u || '').trim());
  });
}

app.get('/api/ice-servers', requireAuth, async (req, res) => {
  const ttl = cachedHasTurn ? ICE_CACHE_TTL_MS : ICE_EMPTY_CACHE_TTL_MS;
  if (cachedIceServers && Date.now() - cachedIceAt < ttl) {
    return res.json({ iceServers: cachedIceServers, hasTurn: cachedHasTurn });
  }
  const servers = [...DEFAULT_STUN_SERVERS];
  let fetchFailed = false;
  try {
    const turnInfo = parseTurnEnv();
    if (turnInfo.hasMeteredEndpoint) {
      const endpoint = String(process.env.METERED_TURN_URL || '').trim().replace(/^['"]|['"]$/g, '');
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const resp = await fetch(endpoint, { signal: ctrl.signal });
      clearTimeout(t);
      if (resp.ok) {
        const list = await resp.json();
        if (Array.isArray(list) && list.length) {
          const normalized = [...DEFAULT_STUN_SERVERS];
          for (const item of list) {
            if (!item?.urls) continue;
            const entry = { urls: item.urls };
            if (item.username) entry.username = item.username;
            if (item.credential) entry.credential = item.credential;
            normalized.push(entry);
          }
          const hasTurn = iceListHasTurn(normalized);
          cachedIceServers = normalized;
          cachedHasTurn = hasTurn;
          cachedIceAt = Date.now();
          return res.json({ iceServers: normalized, hasTurn });
        }
      }
      fetchFailed = true;
    } else if (turnInfo.urls.length > 0) {
      // Emit one iceServer object per URL (best compatibility across Android Chrome & 5G carriers)
      for (const u of turnInfo.urls) {
        const entry = { urls: u };
        if (turnInfo.username) entry.username = turnInfo.username;
        if (turnInfo.credential) entry.credential = turnInfo.credential;
        servers.push(entry);
      }
    }
  } catch (err) {
    fetchFailed = true;
    console.warn('ICE/TURN fetch warning:', err.message);
  }
  const hasTurn = iceListHasTurn(servers);
  if (!fetchFailed || hasTurn) {
    cachedIceServers = servers;
    cachedHasTurn = hasTurn;
    cachedIceAt = Date.now();
  }
  res.json({ iceServers: servers, hasTurn });
});

function generateRoomJoinCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = require('crypto').randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function isRoomAdmin(room, username, role) {
  if (!room || !username) return false;
  return role === 'admin' || room.createdBy === username;
}

function isRoomAccessibleBy(room, username, role) {
  if (!room) return false;
  if (!room.isPrivate) return true;
  if (role === 'admin' || room.createdBy === username) return true;
  return Array.isArray(room.approvedMembers) && room.approvedMembers.includes(username);
}

function serializeRoomForUser(room, username, role) {
  const isOwnerOrAdmin = isRoomAdmin(room, username, role);
  return {
    name: room.name,
    isPrivate: Boolean(room.isPrivate),
    isAnnouncement: Boolean(room.isAnnouncement),
    disappearingSec: Number(room.disappearingSec || 0),
    createdBy: room.createdBy || 'system',
    isRoomAdmin: isOwnerOrAdmin,
    memberCount: Array.isArray(room.approvedMembers) ? room.approvedMembers.length : 0,
    ...(isOwnerOrAdmin && room.isPrivate ? {
      joinCode: room.joinCode || null,
      pendingMembers: Array.isArray(room.pendingMembers) ? room.pendingMembers : [],
    } : {}),
  };
}

async function listVisibleRoomsForUser(username, role) {
  const all = await db.listRooms();
  return all
    .filter((r) => isRoomAccessibleBy(r, username, role))
    .map((r) => serializeRoomForUser(r, username, role));
}

async function broadcastRoomsSync() {
  const allRooms = await db.listRooms();
  for (const [ws, client] of clients.entries()) {
    if (ws.readyState === WebSocket.OPEN && client?.username) {
      const visible = allRooms
        .filter((r) => isRoomAccessibleBy(r, client.username, client.role))
        .map((r) => serializeRoomForUser(r, client.username, client.role));
      sendTo(ws, { type: 'ROOMS_UPDATE', rooms: visible });
    }
  }
}

app.get('/api/rooms', requireAuth, async (req, res) => {
  res.json({ rooms: await listVisibleRoomsForUser(req.user.username, req.user.role) });
});

app.post('/api/rooms', requireAuth, async (req, res) => {
  const { name, isPrivate, joinCode } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean || clean.length < 2) {
    return res.status(400).json({ error: 'Room name must be at least 2 characters.' });
  }
  const existing = await db.getRoom(clean);
  if (existing) {
    return res.status(409).json({ error: `Room #${clean} already exists.` });
  }
  const priv = Boolean(isPrivate);
  let finalCode = null;
  if (priv) {
    const rawCode = String(joinCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (rawCode && rawCode.length < 4) {
      return res.status(400).json({ error: 'Room code must be at least 4 characters.' });
    }
    finalCode = rawCode ? rawCode.slice(0, 12) : generateRoomJoinCode();
    // Avoid rare code collision
    const clash = await db.getRoomByJoinCode(finalCode);
    if (clash) {
      return res.status(409).json({ error: 'That room code is already in use. Choose another code.' });
    }
  }
  await db.ensureRoom(clean, priv, req.user.username, finalCode);
  await db.addAuditLog(
    'ROOM_CREATE',
    req.user.username,
    clean,
    `Created ${priv ? 'private/personal code-gated' : 'public'} room #${clean}`
  );
  await broadcastRoomsSync();
  const visible = await listVisibleRoomsForUser(req.user.username, req.user.role);
  const created = visible.find((r) => r.name === clean) || null;
  res.json({ rooms: visible, room: created });
});

app.post('/api/rooms/join-by-code', requireAuth, async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Enter the private room access code.' });
  const room = await db.getRoomByJoinCode(code);
  if (!room) return res.status(404).json({ error: 'Invalid room code. No private room found.' });

  const me = req.user.username;
  if (isRoomAccessibleBy(room, me, req.user.role)) {
    return res.json({
      ok: true,
      status: 'approved',
      roomName: room.name,
      room: serializeRoomForUser(room, me, req.user.role),
    });
  }

  const pending = Array.isArray(room.pendingMembers) ? [...room.pendingMembers] : [];
  if (!pending.some((p) => p.username === me)) {
    pending.push({ username: me, name: req.user.name || me, requestedAt: Date.now() });
    await db.updateRoom(room.name, { pendingMembers: pending });
    await broadcastRoomsSync();
    if (room.createdBy && room.createdBy !== 'system') {
      pushNotification({
        recipient: room.createdBy,
        type: 'friend_request',
        actor: me,
        actorName: req.user.name || me,
        message: `${req.user.name || me} requested to join private room #${room.name} (needs approval)`,
      });
    }
  }
  res.json({
    ok: true,
    status: 'pending',
    roomName: room.name,
    message: `Code verified! Request sent to #${room.name} admin for approval.`,
  });
});

app.post('/api/rooms/:name/requests/:target/approve', requireAuth, async (req, res) => {
  const room = await db.getRoom(req.params.name);
  if (!room || !room.isPrivate) return res.status(404).json({ error: 'Private room not found.' });
  if (!isRoomAdmin(room, req.user.username, req.user.role)) {
    return res.status(403).json({ error: 'Only the room admin can approve members.' });
  }
  const target = String(req.params.target || '').trim();
  const approved = new Set(Array.isArray(room.approvedMembers) ? room.approvedMembers : []);
  approved.add(target);
  const pending = (Array.isArray(room.pendingMembers) ? room.pendingMembers : []).filter((p) => p.username !== target);
  await db.updateRoom(room.name, { approvedMembers: [...approved], pendingMembers: pending });
  await broadcastRoomsSync();
  pushNotification({
    recipient: target,
    type: 'friend_accept',
    actor: req.user.username,
    actorName: req.user.name || req.user.username,
    message: `Approved! You can now enter private room #${room.name}`,
  });
  res.json({ ok: true, rooms: await listVisibleRoomsForUser(req.user.username, req.user.role) });
});

app.post('/api/rooms/:name/requests/:target/reject', requireAuth, async (req, res) => {
  const room = await db.getRoom(req.params.name);
  if (!room || !room.isPrivate) return res.status(404).json({ error: 'Private room not found.' });
  if (!isRoomAdmin(room, req.user.username, req.user.role)) {
    return res.status(403).json({ error: 'Only the room admin can reject requests.' });
  }
  const target = String(req.params.target || '').trim();
  const pending = (Array.isArray(room.pendingMembers) ? room.pendingMembers : []).filter((p) => p.username !== target);
  await db.updateRoom(room.name, { pendingMembers: pending });
  await broadcastRoomsSync();
  res.json({ ok: true, rooms: await listVisibleRoomsForUser(req.user.username, req.user.role) });
});

app.get('/api/users/search', requireAuth, async (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  const me = req.user;
  const allUsers = await db.listUsers();
  const results = allUsers
    .filter((u) => u.username !== me.username && !u.banned && (u.emailVerified !== false || u.role === 'admin'))
    .filter((u) => {
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    })
    .slice(0, 40)
    .map((u) => ({
      username: u.username,
      name: u.name || u.username,
      bio: u.bio || '',
      gender: u.gender || '',
      avatarUrl: u.avatarUrl || null,
      online: isUserOnline(u.username),
      publicKey: u.publicKey || null,
      statusText: u.statusText || 'Available',
      isFriend: (me.friends || []).includes(u.username),
      requestedByMe: (me.outgoingRequests || []).includes(u.username),
      requestedMe: (me.incomingRequests || []).includes(u.username),
    }));
  res.json({ users: results });
});

const ALLOWED_REACTIONS = ['like', 'love', 'celebrate', 'support', 'insightful'];

function enrichPost(p, userMap) {
  const authorUser = userMap.get(p.author);
  const reactions = (p.reactions && typeof p.reactions === 'object' && !Array.isArray(p.reactions))
    ? { ...p.reactions }
    : {};
  // Backfill legacy likes into reactions map if not already present
  for (const u of p.likes || []) {
    if (!reactions[u]) reactions[u] = 'like';
  }
  const comments = Array.isArray(p.comments)
    ? p.comments.map((cm) => {
        const cu = userMap.get(cm.author);
        return {
          ...cm,
          authorName: cu?.name || cm.authorName || cm.author,
          authorAvatar: cu?.avatarUrl || null,
        };
      })
    : [];
  return {
    ...p,
    authorName: authorUser?.name || p.authorName || p.author,
    authorAvatar: authorUser?.avatarUrl || null,
    authorOnline: isUserOnline(p.author),
    reactions,
    comments,
  };
}

app.get('/api/users/:username/profile', requireAuth, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target || target.banned) {
    return res.status(404).json({ error: 'User not found.' });
  }
  const me = req.user;
  const isSelf = me.username === target.username;
  const isFriend = (me.friends || []).includes(target.username);
  const isBlocked = (me.blockedUsers || []).includes(target.username);
  const isPrivateLocked = Boolean(target.isPrivateAccount) && !isSelf && !isFriend && me.role !== 'admin';
  const [posts, allUsers] = await Promise.all([
    isPrivateLocked ? Promise.resolve([]) : db.listPosts({ author: target.username, limit: 60 }),
    db.listUsers(),
  ]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  res.json({
    profile: {
      ...sanitize(target, { includeEmail: isSelf || me.role === 'admin' }),
      online: isUserOnline(target.username),
      friendCount: (target.friends || []).length,
      isSelf,
      isFriend,
      isBlocked,
      isPrivateLocked,
      requestedByMe: (me.outgoingRequests || []).includes(target.username),
      requestedMe: (me.incomingRequests || []).includes(target.username),
    },
    posts: posts.map((p) => enrichPost(p, userMap)),
  });
});

app.get('/api/users/:username/friends', requireAuth, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target || target.banned) return res.status(404).json({ error: 'User not found.' });
  const me = req.user;
  const isSelf = me.username === target.username;
  const isFriend = (me.friends || []).includes(target.username);
  const isPrivateLocked = Boolean(target.isPrivateAccount) && !isSelf && !isFriend && me.role !== 'admin';
  if (isPrivateLocked) {
    return res.json({ friends: [], isPrivateLocked: true, totalCount: (target.friends || []).length });
  }
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const myFriends = new Set(me.friends || []);
  const myOut = new Set(me.outgoingRequests || []);
  const myIn = new Set(me.incomingRequests || []);
  const friends = (target.friends || [])
    .map((fname) => userMap.get(fname))
    .filter((u) => u && !u.banned)
    .map((u) => ({
      username: u.username,
      name: u.name || u.username,
      avatarUrl: u.avatarUrl || null,
      bio: u.bio || '',
      online: isUserOnline(u.username),
      isSelf: u.username === me.username,
      isFriend: myFriends.has(u.username),
      requestedByMe: myOut.has(u.username),
      requestedMe: myIn.has(u.username),
    }));
  res.json({ friends, isPrivateLocked: false, totalCount: friends.length });
});

app.post('/api/friends/:target/unfriend', requireAuth, async (req, res) => {
  const targetName = String(req.params.target || '').trim();
  const me = req.user;
  if (!targetName || targetName === me.username) {
    return res.status(400).json({ error: 'Invalid friend.' });
  }
  const target = await db.findUser(targetName);
  const nextMeFriends = (me.friends || []).filter((u) => u !== targetName);
  const nextMeClose = (me.closeFriends || []).filter((u) => u !== targetName);
  const ops = [
    db.updateUser(me.username, { friends: nextMeFriends, closeFriends: nextMeClose }),
  ];
  if (target) {
    ops.push(
      db.updateUser(target.username, {
        friends: (target.friends || []).filter((u) => u !== me.username),
        closeFriends: (target.closeFriends || []).filter((u) => u !== me.username),
      })
    );
  }
  const [updatedMe, updatedTarget] = await Promise.all(ops);
  Promise.all([
    syncUserFriendState(me.username, updatedMe || { ...me, friends: nextMeFriends, closeFriends: nextMeClose }),
    target ? syncUserFriendState(target.username, updatedTarget || { ...target, friends: (target.friends || []).filter((u) => u !== me.username) }) : Promise.resolve(),
  ]).catch(() => {});
  res.json({ ok: true, removed: targetName });
});

// ─────────────────────────────────────────────
// Normal Messages Group Chats REST APIs
// ─────────────────────────────────────────────
async function serializeGroupForUser(group, userMap) {
  const membersDetailed = (group.members || []).map((u) => {
    const usr = userMap.get(u);
    return {
      username: u,
      name: usr?.name || u,
      avatarUrl: usr?.avatarUrl || null,
      online: isUserOnline(u),
    };
  });
  const msgs = await db.getGroupMessages(group.id, 1);
  const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
  return {
    id: group.id,
    name: group.name,
    createdBy: group.createdBy,
    members: group.members || [],
    membersDetailed,
    avatarUrl: group.avatarUrl || null,
    createdAt: group.createdAt,
    lastMessageAt: group.lastMessageAt || group.createdAt,
    lastMessage: lastMsg ? (lastMsg.text || (lastMsg.fileName ? `Attachment: ${lastMsg.fileName}` : '')) : '',
    lastSender: lastMsg?.sender || '',
  };
}

app.get('/api/groups', requireAuth, async (req, res) => {
  const [list, allUsers] = await Promise.all([db.listGroupsForUser(req.user.username), db.listUsers()]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const groups = await Promise.all(list.map((g) => serializeGroupForUser(g, userMap)));
  res.json({ groups });
});

app.post('/api/groups', requireAuth, async (req, res) => {
  const cleanName = String(req.body?.name || '').trim().slice(0, 50);
  const rawMembers = Array.isArray(req.body?.members) ? req.body.members : [];
  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'Group name must be at least 2 characters.' });
  }
  const myFriends = new Set(req.user.friends || []);
  const validFriends = [...new Set(rawMembers.map((m) => String(m || '').trim()).filter((m) => m && m !== req.user.username && myFriends.has(m)))];
  if (validFriends.length < 1) {
    return res.status(400).json({ error: 'Select at least 1 friend to create a group chat.' });
  }
  const members = [req.user.username, ...validFriends];
  const group = await db.createGroup({
    id: `grp-${Date.now()}-${require('crypto').randomBytes(3).toString('hex')}`,
    name: cleanName,
    createdBy: req.user.username,
    members,
    avatarUrl: null,
    createdAt: Date.now(),
    lastMessageAt: Date.now(),
  });
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const serialized = await serializeGroupForUser(group, userMap);
  for (const m of members) {
    sendToUsername(m, { type: 'GROUPS_UPDATE', group: serialized });
    if (m !== req.user.username) {
      pushNotification({
        recipient: m,
        type: 'friend_accept',
        actor: req.user.username,
        actorName: req.user.name || req.user.username,
        message: `${req.user.name || req.user.username} added you to group "${cleanName}"`,
      });
    }
  }
  res.status(201).json({ ok: true, group: serialized });
});

app.get('/api/groups/:id/messages', requireAuth, async (req, res) => {
  const group = await db.getGroupById(req.params.id);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  if (!(group.members || []).includes(req.user.username)) {
    return res.status(403).json({ error: 'You are not a member of this group.' });
  }
  const messages = await db.getGroupMessages(group.id, 150);
  res.json({ messages });
});

app.post('/api/groups/:id/members', requireAuth, async (req, res) => {
  const group = await db.getGroupById(req.params.id);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  if (!(group.members || []).includes(req.user.username)) {
    return res.status(403).json({ error: 'Only group members can add friends.' });
  }
  const target = String(req.body?.username || '').trim();
  if (!target || !(req.user.friends || []).includes(target)) {
    return res.status(400).json({ error: 'You can only add your own friends.' });
  }
  const members = [...new Set([...(group.members || []), target])];
  const updated = await db.updateGroup(group.id, { members });
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const serialized = await serializeGroupForUser(updated, userMap);
  for (const m of members) sendToUsername(m, { type: 'GROUPS_UPDATE', group: serialized });
  res.json({ ok: true, group: serialized });
});

app.post('/api/groups/:id/leave', requireAuth, async (req, res) => {
  const group = await db.getGroupById(req.params.id);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  const nextMembers = (group.members || []).filter((u) => u !== req.user.username);
  if (nextMembers.length === 0) {
    await db.deleteGroup(group.id);
  } else {
    await db.updateGroup(group.id, { members: nextMembers });
    for (const m of nextMembers) sendToUsername(m, { type: 'GROUPS_UPDATE', groupId: group.id });
  }
  sendToUsername(req.user.username, { type: 'GROUPS_UPDATE', groupId: group.id });
  res.json({ ok: true });
});

app.get('/api/users/:username/key', requireAuth, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  res.json({ username: target.username, publicKey: target.publicKey || null });
});

app.get('/api/dm-threads', requireAuth, async (req, res) => {
  const [rawThreads, allUsers] = await Promise.all([
    db.listDmThreadsForUser(req.user.username),
    db.listUsers(),
  ]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const threads = rawThreads
    .filter((t) => t.peer && t.peer !== req.user.username)
    .map((t) => {
      const u = userMap.get(t.peer);
      return {
        ...t,
        name: u?.name || t.peer,
        avatarUrl: u?.avatarUrl || null,
        online: isUserOnline(t.peer),
        publicKey: u?.publicKey || null,
        isFriend: (req.user.friends || []).includes(t.peer),
      };
    });
  res.json({ threads });
});

app.get('/api/dm/:peer', requireAuth, async (req, res) => {
  const peer = req.params.peer;
  const limit = Math.max(1, Math.min(Number(req.query.limit) || 500, 2000));
  const before = req.query.before ? Number(req.query.before) : null;
  const messages = await db.getDmHistory(req.user.username, peer, limit, before);
  // Hide only messages this user explicitly deleted for themselves
  const visible = messages.filter((m) => !(m.deletedFor || []).includes(req.user.username));
  res.json({ messages: visible, hasMore: messages.length >= limit });
  // Mark incoming messages as read in background & notify sender
  db.markDmMessagesRead(req.user.username, peer, req.user.username)
    .then(() => {
      sendToUsername(peer, { type: 'MESSAGE_READ', scope: 'dm', reader: req.user.username, peer: req.user.username });
    })
    .catch(() => {});
});

// ─────────────────────────────────────────────
// WhatsApp-style Message Actions (Reply / Forward / Pin / Star / Edit / Delete / Read)
// ─────────────────────────────────────────────
app.post('/api/messages/action', requireAuth, async (req, res) => {
  const me = req.user.username;
  const { scope, target, msgId, action, text, ciphertext, iv, senderPubKey, recipientPubKey } = req.body || {};
  if (!['dm', 'room'].includes(scope) || !target || !msgId || !action) {
    return res.status(400).json({ error: 'scope, target, msgId, and action are required.' });
  }
  const key = scope === 'dm' ? store.getDmKey(me, target) : target;
  const existing = await db.findMessageById(scope, key, msgId);
  if (!existing) return res.status(404).json({ error: 'Message not found.' });

  const emitUpdate = (updatedMsg) => {
    const payload = { type: 'MESSAGE_UPDATED', scope, target, message: updatedMsg };
    if (scope === 'dm') {
      sendToUsername(existing.sender, { ...payload, peer: existing.recipient });
      sendToUsername(existing.recipient, { ...payload, peer: existing.sender });
    } else {
      broadcastToRoom(target, payload);
    }
  };

  if (action === 'star' || action === 'unstar') {
    const updated = await db.updateMessageArrayField(scope, key, msgId, 'starredBy', me, action === 'star');
    return res.json({ ok: true, message: updated });
  }

  if (action === 'delete_me') {
    const updated = await db.updateMessageArrayField(scope, key, msgId, 'deletedFor', me, true);
    return res.json({ ok: true, message: updated });
  }

  if (action === 'read') {
    const updated = await db.updateMessageArrayField(scope, key, msgId, 'readBy', me, true);
    if (scope === 'dm' && existing.sender !== me) {
      sendToUsername(existing.sender, { type: 'MESSAGE_READ', scope: 'dm', msgId, reader: me, peer: me });
    }
    return res.json({ ok: true, message: updated });
  }

  if (action === 'view_once') {
    if (!existing.viewOnce) {
      return res.status(400).json({ error: 'This message is not a view-once item.' });
    }
    if (existing.sender === me) {
      return res.json({ ok: true, message: existing });
    }
    const updated = await db.updateMessageArrayField(scope, key, msgId, 'viewedBy', me, true);
    emitUpdate(updated);
    return res.json({ ok: true, message: updated });
  }

  if (action === 'pin' || action === 'unpin') {
    const isPin = action === 'pin';
    const updated = await db.updateMessage(scope, key, msgId, {
      pinned: isPin,
      pinnedBy: isPin ? me : null,
      pinnedAt: isPin ? Date.now() : null,
    });
    emitUpdate(updated);
    return res.json({ ok: true, message: updated });
  }

  if (action === 'edit') {
    if (existing.sender !== me) return res.status(403).json({ error: 'You can only edit your own messages.' });
    if (existing.deletedForAll) return res.status(400).json({ error: 'Cannot edit a deleted message.' });
    const patch = { edited: true, editedAt: Date.now() };
    if (existing.encrypted) {
      if (!ciphertext || !iv) return res.status(400).json({ error: 'Encrypted payload required.' });
      patch.ciphertext = ciphertext;
      patch.iv = iv;
      if (senderPubKey) patch.senderPubKey = senderPubKey;
      if (recipientPubKey) patch.recipientPubKey = recipientPubKey;
    } else {
      const clean = String(text || '').trim();
      if (!clean) return res.status(400).json({ error: 'Message text cannot be empty.' });
      const { text: filteredText, filtered } = await db.filterProfanityAsync(clean);
      patch.text = filteredText;
      patch.filtered = filtered;
    }
    const updated = await db.updateMessage(scope, key, msgId, patch);
    emitUpdate(updated);
    return res.json({ ok: true, message: updated });
  }

  if (action === 'delete_everyone') {
    if (existing.sender !== me && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only the sender can delete this message for everyone.' });
    }
    const updated = await db.updateMessage(scope, key, msgId, {
      deletedForAll: true,
      deletedAt: Date.now(),
      text: '',
      ciphertext: '',
      iv: '',
      file: null,
      fileCiphertext: null,
      fileIv: null,
      pinned: false,
      pinnedBy: null,
      pinnedAt: null,
    });
    emitUpdate(updated);
    return res.json({ ok: true, message: updated });
  }

  return res.status(400).json({ error: 'Unknown action.' });
});

// ─────────────────────────────────────────────
// Separate Call History REST APIs (independent from friend chats!)
// ─────────────────────────────────────────────
app.get('/api/calls', requireAuth, async (req, res) => {
  const logs = await db.listCallLogsForUser(req.user.username, 120);
  const allUsers = [...new Set(logs.flatMap((l) => l.allParticipants || []))];
  const profiles = await getCallProfiles(allUsers);
  res.json({
    calls: logs.map((l) => ({ ...l, profiles })),
  });
});

app.delete('/api/calls/:id', requireAuth, async (req, res) => {
  await db.deleteCallLogForUser(req.user.username, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/calls', requireAuth, async (req, res) => {
  await db.clearCallLogsForUser(req.user.username);
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// Posts & Highlights REST APIs
// ─────────────────────────────────────────────
app.get('/api/posts', requireAuth, async (req, res) => {
  const filter = (req.query.filter || 'all').toLowerCase();
  const author = (req.query.author || '').trim();
  const me = req.user;
  const blockedSet = new Set(Array.isArray(me.blockedUsers) ? me.blockedUsers : []);
  const myFriendsSet = new Set(me.friends || []);
  const hiddenWords = Array.isArray(me.hiddenWords) ? me.hiddenWords.map((w) => String(w).toLowerCase()).filter(Boolean) : [];

  let opts = { limit: 100 };
  if (filter === 'saved') {
    const savedIds = Array.isArray(me.savedPosts) ? me.savedPosts : [];
    if (!savedIds.length) return res.json({ posts: [] });
    opts.ids = savedIds;
    opts.includeArchived = false;
  } else if (filter === 'archived') {
    opts.author = me.username;
    opts.archivedOnly = true;
  } else if (author) {
    opts.author = author;
  } else if (filter === 'mine') {
    opts.author = me.username;
  } else if (filter === 'friends') {
    opts.authors = [...(me.friends || []), me.username];
  } else if (filter === 'highlighted') {
    opts.highlightedOnly = true;
  }

  const [posts, allUsers] = await Promise.all([db.listPosts(opts), db.listUsers()]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));

  const visible = posts.filter((p) => {
    if (p.author === me.username) return true;
    if (blockedSet.has(p.author)) return false;
    const au = userMap.get(p.author);
    if (au?.isPrivateAccount && !myFriendsSet.has(p.author) && me.role !== 'admin') return false;
    if (filter !== 'saved' && hiddenWords.length && p.text) {
      const low = String(p.text).toLowerCase();
      if (hiddenWords.some((hw) => low.includes(hw))) return false;
    }
    return true;
  });

  const savedSet = new Set(Array.isArray(me.savedPosts) ? me.savedPosts : []);
  res.json({
    posts: visible.map((p) => ({
      ...enrichPost(p, userMap),
      savedByMe: savedSet.has(p.id),
    })),
  });
});

app.post('/api/posts', requireAuth, async (req, res) => {
  const { text, image, highlighted } = req.body || {};
  const cleanText = (text || '').trim().slice(0, 1500);
  if (!cleanText && !image) {
    return res.status(400).json({ error: 'Post needs text or an image.' });
  }
  if (image && (typeof image !== 'string' || image.length > 5_000_000)) {
    return res.status(400).json({ error: 'Image is too large (max ~3.5MB).' });
  }

  const post = await db.createPost({
    id: `post-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    author: req.user.username,
    authorName: req.user.name || req.user.username,
    text: cleanText,
    image: image || null,
    highlighted: Boolean(highlighted),
    likes: [],
    reactions: {},
    comments: [],
    createdAt: Date.now(),
  });
  await db.addAuditLog('POST_CREATE', req.user.username, post.id, post.highlighted ? 'Created highlighted post' : 'Created post');
  const allUsers = await db.listUsers();
  const enriched = enrichPost(post, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  res.status(201).json({ post: enriched });
});

app.post('/api/posts/:id/like', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const likes = new Set(post.likes || []);
  const reactions = (post.reactions && typeof post.reactions === 'object' && !Array.isArray(post.reactions))
    ? { ...post.reactions }
    : {};
  let addedLike = false;
  if (likes.has(req.user.username)) {
    likes.delete(req.user.username);
    delete reactions[req.user.username];
  } else {
    likes.add(req.user.username);
    reactions[req.user.username] = 'like';
    addedLike = true;
  }
  const updated = await db.updatePost(post.id, { likes: [...likes], reactions });
  const allUsers = await db.listUsers();
  const enriched = enrichPost(updated, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  if (addedLike && post.author !== req.user.username) {
    pushNotification({
      recipient: post.author,
      type: 'react',
      actor: req.user.username,
      actorName: req.user.name || req.user.username,
      message: `${req.user.name || req.user.username} liked your post`,
      postId: post.id,
      reactionType: 'like',
    });
  }
  res.json({ post: enriched });
});

app.post('/api/posts/:id/react', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const type = String(req.body?.type || 'like').trim().toLowerCase();
  if (!ALLOWED_REACTIONS.includes(type)) {
    return res.status(400).json({ error: 'Unsupported reaction type.' });
  }
  const reactions = (post.reactions && typeof post.reactions === 'object' && !Array.isArray(post.reactions))
    ? { ...post.reactions }
    : {};
  for (const u of post.likes || []) {
    if (!reactions[u]) reactions[u] = 'like';
  }
  let addedReaction = false;
  if (reactions[req.user.username] === type) {
    delete reactions[req.user.username];
  } else {
    reactions[req.user.username] = type;
    addedReaction = true;
  }
  const likes = Object.keys(reactions);
  const updated = await db.updatePost(post.id, { reactions, likes });
  const allUsers = await db.listUsers();
  const enriched = enrichPost(updated, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  if (addedReaction && post.author !== req.user.username) {
    const label = type.charAt(0).toUpperCase() + type.slice(1);
    pushNotification({
      recipient: post.author,
      type: 'react',
      actor: req.user.username,
      actorName: req.user.name || req.user.username,
      message: `${req.user.name || req.user.username} reacted (${label}) to your post`,
      postId: post.id,
      reactionType: type,
    });
  }
  res.json({ post: enriched });
});

app.post('/api/posts/:id/comments', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const cleanText = String(req.body?.text || '').trim().slice(0, 500);
  if (!cleanText) {
    return res.status(400).json({ error: 'Comment cannot be empty.' });
  }
  const comment = {
    id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    author: req.user.username,
    authorName: req.user.name || req.user.username,
    text: cleanText,
    createdAt: Date.now(),
  };
  const comments = [...(Array.isArray(post.comments) ? post.comments : []), comment];
  const updated = await db.updatePost(post.id, { comments });
  const allUsers = await db.listUsers();
  const enriched = enrichPost(updated, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  if (post.author !== req.user.username) {
    const snippet = cleanText.length > 50 ? `${cleanText.slice(0, 50)}…` : cleanText;
    pushNotification({
      recipient: post.author,
      type: 'comment',
      actor: req.user.username,
      actorName: req.user.name || req.user.username,
      message: `${req.user.name || req.user.username} commented: "${snippet}"`,
      postId: post.id,
    });
  }
  res.status(201).json({ post: enriched, comment });
});

app.delete('/api/posts/:id/comments/:commentId', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const list = Array.isArray(post.comments) ? post.comments : [];
  const target = list.find((c) => c.id === req.params.commentId);
  if (!target) return res.status(404).json({ error: 'Comment not found.' });
  const allowed =
    target.author === req.user.username ||
    post.author === req.user.username ||
    req.user.role === 'admin';
  if (!allowed) {
    return res.status(403).json({ error: 'You cannot delete this comment.' });
  }
  const comments = list.filter((c) => c.id !== req.params.commentId);
  const updated = await db.updatePost(post.id, { comments });
  const allUsers = await db.listUsers();
  const enriched = enrichPost(updated, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  res.json({ post: enriched });
});

app.post('/api/posts/:id/highlight', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.author !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the post owner or an admin can highlight this post.' });
  }
  const updated = await db.updatePost(post.id, { highlighted: !post.highlighted });
  await db.addAuditLog(
    updated.highlighted ? 'POST_HIGHLIGHT' : 'POST_UNHIGHLIGHT',
    req.user.username,
    post.id,
    `${updated.highlighted ? 'Highlighted' : 'Removed highlight from'} post`
  );
  broadcastToAll({ type: 'POSTS_UPDATE' });
  res.json({ post: updated });
});

app.post('/api/posts/:id/save', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const saved = new Set(Array.isArray(req.user.savedPosts) ? req.user.savedPosts : []);
  let savedByMe = false;
  if (saved.has(post.id)) {
    saved.delete(post.id);
    savedByMe = false;
  } else {
    saved.add(post.id);
    savedByMe = true;
  }
  const updatedUser = await db.updateUser(req.user.username, { savedPosts: [...saved] });
  res.json({ ok: true, savedByMe, savedPosts: [...saved], user: sanitize(updatedUser) });
});

app.post('/api/posts/:id/archive', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.author !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the post owner can archive this post.' });
  }
  const updated = await db.updatePost(post.id, { archived: !post.archived });
  const allUsers = await db.listUsers();
  const enriched = enrichPost(updated, new Map(allUsers.map((u) => [u.username, u])));
  broadcastToAll({ type: 'POSTS_UPDATE', postId: post.id });
  res.json({ ok: true, archived: Boolean(updated.archived), post: enriched });
});

app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  const post = await db.getPostById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.author !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the post owner or an admin can delete this post.' });
  }
  await db.deletePost(post.id);
  await db.addAuditLog('POST_DELETE', req.user.username, post.id, 'Post deleted');
  broadcastToAll({ type: 'POSTS_UPDATE' });
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// Notifications REST APIs (react / comment / friend / login)
// ─────────────────────────────────────────────
app.get('/api/notifications', requireAuth, async (req, res) => {
  const [list, unreadCount] = await Promise.all([
    db.listNotificationsForUser(req.user.username, 60),
    db.countUnreadNotifications(req.user.username),
  ]);
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const notifications = list.map((n) => {
    const actorUser = userMap.get(n.actor);
    return {
      ...n,
      actorName: actorUser?.name || n.actorName || n.actor,
      actorAvatar: actorUser?.avatarUrl || null,
    };
  });
  res.json({ notifications, unreadCount });
});

app.post('/api/notifications/read-all', requireAuth, async (req, res) => {
  await db.markAllNotificationsRead(req.user.username);
  res.json({ ok: true, unreadCount: 0 });
});

app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
  await db.markNotificationRead(req.user.username, req.params.id);
  const unreadCount = await db.countUnreadNotifications(req.user.username);
  res.json({ ok: true, unreadCount });
});

app.delete('/api/notifications', requireAuth, async (req, res) => {
  await db.clearNotificationsForUser(req.user.username);
  res.json({ ok: true, unreadCount: 0 });
});

// ─────────────────────────────────────────────
// KRCC Capsules (Time-Lock & 2-of-2 Mutual Reveal Pacts)
// ─────────────────────────────────────────────
function computeSealHash(username, nonce, text) {
  return require('crypto')
    .createHash('sha256')
    .update(`${username}::${nonce}::${text}`)
    .digest('hex');
}

function serializeCapsule(cap, viewer, userMap) {
  if (!cap) return null;
  const now = Date.now();
  const isTimeLock = cap.mode === 'timelock';
  const isUnlocked = isTimeLock
    ? now >= Number(cap.unlockAt || 0)
    : Boolean(cap.recipientSubmittedAt);
  const cu = userMap?.get(cap.creator);
  const ru = userMap?.get(cap.recipient);
  const remainingMs = isTimeLock ? Math.max(0, Number(cap.unlockAt || 0) - now) : 0;

  return {
    id: cap.id,
    mode: cap.mode,
    title: cap.title || (isTimeLock ? 'Time-Lock Capsule' : 'Mutual Reveal Pact'),
    prompt: cap.prompt || '',
    creator: cap.creator,
    creatorName: cu?.name || cap.creator,
    creatorAvatar: cu?.avatarUrl || null,
    recipient: cap.recipient,
    recipientName: ru?.name || cap.recipient,
    recipientAvatar: ru?.avatarUrl || null,
    isCreator: viewer === cap.creator,
    isRecipient: viewer === cap.recipient,
    isUnlocked,
    remainingMs,
    unlockAt: cap.unlockAt || null,
    unlockedAt: isTimeLock ? (isUnlocked ? cap.unlockAt : null) : (cap.unlockedAt || null),
    createdAt: cap.createdAt,
    // SHA-256 commitment hashes are always visible so neither party can tamper after sealing
    creatorSealHash: cap.creatorSealHash,
    recipientSealHash: cap.recipientSealHash || null,
    hasRecipientSealed: Boolean(cap.recipientSubmittedAt),
    // Strict server-side seal: payloads NEVER leave the server until unlock condition is met!
    creatorMessage: isUnlocked ? cap.creatorMessage : null,
    recipientMessage: isUnlocked ? (cap.recipientMessage || null) : null,
  };
}

app.get('/api/capsules', requireAuth, async (req, res) => {
  const [list, allUsers] = await Promise.all([
    db.listCapsulesForUser(req.user.username, 80),
    db.listUsers(),
  ]);
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const capsules = list.map((c) => serializeCapsule(c, req.user.username, userMap));
  const pendingPacts = capsules.filter(
    (c) => c.mode === 'pact' && c.isRecipient && !c.isUnlocked
  ).length;
  res.json({ capsules, pendingPacts, serverNow: Date.now() });
});

app.post('/api/capsules', requireAuth, async (req, res) => {
  const { mode, recipient, title, prompt, message, unlockAt } = req.body || {};
  const cleanMode = mode === 'pact' ? 'pact' : 'timelock';
  const cleanRecipient = String(recipient || '').trim();
  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanPrompt = String(prompt || '').trim().slice(0, 240);
  const cleanMsg = String(message || '').trim().slice(0, 1500);

  if (!cleanMsg) {
    return res.status(400).json({ error: 'Write a secret message to seal inside the capsule.' });
  }
  if (!cleanRecipient) {
    return res.status(400).json({ error: 'Choose a recipient.' });
  }

  const isSelf = cleanRecipient === req.user.username;
  if (cleanMode === 'pact' && isSelf) {
    return res.status(400).json({ error: 'Mutual Reveal Pact requires a friend to seal with you.' });
  }

  const targetUser = isSelf ? req.user : await db.findUser(cleanRecipient);
  if (!targetUser || targetUser.banned) {
    return res.status(404).json({ error: 'Recipient not found.' });
  }
  if (!isSelf) {
    if ((req.user.blockedUsers || []).includes(cleanRecipient) || (targetUser.blockedUsers || []).includes(req.user.username)) {
      return res.status(403).json({ error: 'Cannot send a capsule to this user.' });
    }
    if (!(req.user.friends || []).includes(cleanRecipient)) {
      return res.status(403).json({ error: 'You can send Capsules only to your friends.' });
    }
  }

  let parsedUnlockAt = null;
  if (cleanMode === 'timelock') {
    parsedUnlockAt = Number(unlockAt);
    if (!Number.isFinite(parsedUnlockAt) || parsedUnlockAt <= Date.now() + 10_000) {
      return res.status(400).json({ error: 'Choose a future unlock time (at least 1 minute ahead).' });
    }
    if (parsedUnlockAt > Date.now() + 366 * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: 'Unlock time must be within 1 year.' });
    }
  }

  const nonce = require('crypto').randomBytes(12).toString('hex');
  const cap = await db.createCapsule({
    id: `cap-${Date.now()}-${require('crypto').randomBytes(3).toString('hex')}`,
    mode: cleanMode,
    title: cleanTitle || (cleanMode === 'timelock' ? 'Time-Lock Capsule' : 'Mutual Reveal Pact'),
    prompt: cleanPrompt,
    creator: req.user.username,
    recipient: cleanRecipient,
    creatorMessage: cleanMsg,
    creatorNonce: nonce,
    creatorSealHash: computeSealHash(req.user.username, nonce, cleanMsg),
    recipientMessage: null,
    recipientNonce: null,
    recipientSealHash: null,
    recipientSubmittedAt: null,
    unlockAt: parsedUnlockAt,
    unlockedAt: null,
    createdAt: Date.now(),
  });

  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));

  sendToUsername(req.user.username, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'created' });
  if (!isSelf) {
    sendToUsername(cleanRecipient, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'created' });
    pushNotification({
      recipient: cleanRecipient,
      type: 'capsule',
      actor: req.user.username,
      actorName: req.user.name || req.user.username,
      message: cleanMode === 'pact'
        ? `${req.user.name || req.user.username} challenged you to a Mutual Reveal Pact: "${cap.title}"`
        : `${req.user.name || req.user.username} sent you a Time-Lock Capsule: "${cap.title}"`,
    });
  }

  res.status(201).json({ ok: true, capsule: serializeCapsule(cap, req.user.username, userMap) });
});

app.post('/api/capsules/:id/respond', requireAuth, async (req, res) => {
  const cap = await db.getCapsuleById(req.params.id);
  if (!cap) return res.status(404).json({ error: 'Capsule not found.' });
  if (cap.mode !== 'pact') {
    return res.status(400).json({ error: 'Only Mutual Reveal Pact capsules accept a reply.' });
  }
  if (cap.recipient !== req.user.username) {
    return res.status(403).json({ error: 'Only the invited friend can seal the other half.' });
  }
  if (cap.recipientSubmittedAt) {
    return res.status(409).json({ error: 'This pact is already unlocked.' });
  }
  const cleanMsg = String(req.body?.message || '').trim().slice(0, 1500);
  if (!cleanMsg) {
    return res.status(400).json({ error: 'Write your answer to unlock both sides simultaneously.' });
  }

  const nonce = require('crypto').randomBytes(12).toString('hex');
  const now = Date.now();
  const updated = await db.updateCapsule(cap.id, {
    recipientMessage: cleanMsg,
    recipientNonce: nonce,
    recipientSealHash: computeSealHash(req.user.username, nonce, cleanMsg),
    recipientSubmittedAt: now,
    unlockedAt: now,
  });

  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));

  sendToUsername(cap.creator, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'unlocked' });
  sendToUsername(cap.recipient, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'unlocked' });
  pushNotification({
    recipient: cap.creator,
    type: 'capsule',
    actor: req.user.username,
    actorName: req.user.name || req.user.username,
    message: `${req.user.name || req.user.username} sealed their half — "${cap.title}" is now UNLOCKED for both!`,
  });

  res.json({ ok: true, capsule: serializeCapsule(updated, req.user.username, userMap) });
});

app.delete('/api/capsules/:id', requireAuth, async (req, res) => {
  const cap = await db.getCapsuleById(req.params.id);
  if (!cap) return res.status(404).json({ error: 'Capsule not found.' });
  if (cap.creator !== req.user.username && cap.recipient !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Not allowed to delete this capsule.' });
  }
  await db.deleteCapsule(cap.id);
  sendToUsername(cap.creator, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'deleted' });
  if (cap.recipient !== cap.creator) {
    sendToUsername(cap.recipient, { type: 'CAPSULE_UPDATE', capsuleId: cap.id, action: 'deleted' });
  }
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// Persistent Search History REST APIs (never auto-clears!)
// ─────────────────────────────────────────────
app.get('/api/search-history', requireAuth, async (req, res) => {
  const me = await db.findUser(req.user.username);
  const raw = Array.isArray(me?.searchHistory) ? me.searchHistory : [];
  const allUsers = await db.listUsers();
  const userMap = new Map(allUsers.map((u) => [u.username, u]));
  const history = raw.map((item) => {
    if (item.targetUsername) {
      const u = userMap.get(item.targetUsername);
      if (u) {
        return { ...item, name: u.name || u.username, avatarUrl: u.avatarUrl || null, online: userSockets.has(u.username) };
      }
    }
    return item;
  });
  res.json({ history });
});

app.post('/api/search-history', requireAuth, async (req, res) => {
  const me = await db.findUser(req.user.username);
  if (!me) return res.status(404).json({ error: 'User not found.' });
  const targetUsername = req.body?.targetUsername ? String(req.body.targetUsername).trim() : '';
  const query = String(req.body?.query || targetUsername || '').trim().slice(0, 80);
  if (!query) return res.status(400).json({ error: 'Query is required.' });

  let entry = {
    id: `srch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    query,
    targetUsername: null,
    name: null,
    avatarUrl: null,
    timestamp: Date.now(),
  };

  if (targetUsername) {
    const targetUser = await db.findUser(targetUsername);
    if (targetUser) {
      entry.targetUsername = targetUser.username;
      entry.query = targetUser.username;
      entry.name = targetUser.name || targetUser.username;
      entry.avatarUrl = targetUser.avatarUrl || null;
    }
  }

  const prev = Array.isArray(me.searchHistory) ? me.searchHistory : [];
  const deduped = prev.filter((item) => {
    if (entry.targetUsername && item.targetUsername) return item.targetUsername !== entry.targetUsername;
    return String(item.query || '').toLowerCase() !== entry.query.toLowerCase();
  });
  const next = [entry, ...deduped].slice(0, 25);
  await db.updateUser(me.username, { searchHistory: next });
  res.json({ history: next, entry });
});

app.delete('/api/search-history/:id', requireAuth, async (req, res) => {
  const me = await db.findUser(req.user.username);
  if (!me) return res.status(404).json({ error: 'User not found.' });
  const prev = Array.isArray(me.searchHistory) ? me.searchHistory : [];
  const next = prev.filter((item) => item.id !== req.params.id);
  await db.updateUser(me.username, { searchHistory: next });
  res.json({ history: next });
});

app.delete('/api/search-history', requireAuth, async (req, res) => {
  const me = await db.findUser(req.user.username);
  if (!me) return res.status(404).json({ error: 'User not found.' });
  await db.updateUser(me.username, { searchHistory: [] });
  res.json({ history: [] });
});

// ─────────────────────────────────────────────
// Admin Panel REST APIs
app.post('/api/reports', requireAuth, async (req, res) => {
  const { targetType, targetId, targetUsername, reason, details, snapshot } = req.body || {};
  const cleanType = String(targetType || '').toLowerCase();
  if (!['user', 'message', 'post'].includes(cleanType)) {
    return res.status(400).json({ error: 'Invalid report type.' });
  }
  if (!targetId) {
    return res.status(400).json({ error: 'Report target is required.' });
  }
  const cleanReason = String(reason || '').trim().slice(0, 80);
  if (!cleanReason) {
    return res.status(400).json({ error: 'Please select a reason for this report.' });
  }
  if (cleanType === 'user' && String(targetUsername || targetId).toLowerCase() === req.user.username.toLowerCase()) {
    return res.status(400).json({ error: 'You cannot report your own account.' });
  }
  const report = await db.createReport({
    reporter: req.user.username,
    targetType: cleanType,
    targetId: String(targetId).slice(0, 120),
    targetUsername: String(targetUsername || '').slice(0, 60),
    reason: cleanReason,
    details: String(details || '').trim().slice(0, 600),
    snapshot: String(snapshot || '').trim().slice(0, 400),
  });
  await db.addAuditLog('REPORT_SUBMITTED', req.user.username, `${cleanType}:${targetUsername || targetId}`, cleanReason);
  res.status(201).json({ ok: true, report });
});

// ─────────────────────────────────────────────
// White-Label Branding APIs
// ─────────────────────────────────────────────
app.get('/api/branding', async (req, res) => {
  try {
    const branding = await db.getBranding();
    res.json({ branding });
  } catch (err) {
    res.status(500).json({ error: 'Could not load branding.' });
  }
});

app.put('/api/admin/branding', requireAuth, requireAdmin, async (req, res) => {
  try {
    const branding = await db.setBranding(req.body || {}, req.user.username);
    await db.addAuditLog('BRANDING_UPDATED', req.user.username, branding.appName, 'Updated white-label branding');
    broadcastToAll({ type: 'BRANDING_UPDATE', branding });
    res.json({ ok: true, branding });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not update branding.' });
  }
});

// ─────────────────────────────────────────────
// Web Push Notifications APIs
// ─────────────────────────────────────────────
app.get('/api/push/config', (req, res) => {
  res.json({
    enabled: push.isConfigured(),
    publicKey: push.getPublicKey(),
  });
});

app.post('/api/push/subscribe', requireAuth, async (req, res) => {
  const { subscription } = req.body || {};
  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ error: 'Valid push subscription is required.' });
  }
  const subs = await db.addPushSubscription(req.user.username, subscription);
  res.json({ ok: true, count: subs.length, enabled: push.isConfigured() });
});

app.post('/api/push/unsubscribe', requireAuth, async (req, res) => {
  const { endpoint } = req.body || {};
  const subs = await db.removePushSubscription(req.user.username, endpoint || null);
  res.json({ ok: true, count: subs.length });
});

app.post('/api/push/test', requireAuth, async (req, res) => {
  if (!push.isConfigured()) {
    const isAdmin = req.user?.role === 'admin';
    return res.status(503).json({
      error: isAdmin
        ? 'Admin setup: Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in your server environment.'
        : 'Push notifications are currently unavailable on this server.',
    });
  }
  const user = await db.findUser(req.user.username);
  const subs = Array.isArray(user?.pushSubscriptions) ? user.pushSubscriptions : [];
  if (subs.length === 0) {
    return res.status(400).json({ error: 'Enable push notifications on this device first.' });
  }
  const result = await push.sendPushToSubscriptions(subs, {
    title: (await db.getBranding()).appName || 'KRCC Chat',
    body: 'Push notifications are working on this device.',
    tag: 'krcc-test',
    url: '/',
  }, async (expired) => { await db.removePushSubscription(req.user.username, expired); });
  res.json({ ok: true, ...result });
});

// ─────────────────────────────────────────────
// Encrypted Object Storage (Cloudflare R2 / S3)
// Browser encrypts files & voice notes BEFORE uploading ciphertext here.
// ─────────────────────────────────────────────
app.get('/api/storage/status', requireAuth, (req, res) => {
  res.json(objectStorage.getConfigSummary());
});

app.post('/api/storage/upload', requireAuth, async (req, res) => {
  if (!objectStorage.isConfigured()) {
    return res.status(503).json({
      configured: false,
      error: 'Cloudflare R2 / S3 storage is not configured — falling back to database ciphertext storage.',
    });
  }
  const { ciphertextBase64, scope = 'dm', contentType = 'application/octet-stream' } = req.body || {};
  if (!ciphertextBase64 || typeof ciphertextBase64 !== 'string') {
    return res.status(400).json({ error: 'Encrypted payload is required.' });
  }
  const buf = Buffer.from(ciphertextBase64, 'base64');
  if (buf.length > 10 * 1024 * 1024) {
    return res.status(413).json({ error: 'Encrypted attachment exceeds 10 MB limit.' });
  }
  const safeScope = ['dm', 'room', 'group'].includes(scope) ? scope : 'dm';
  const key = `enc-${safeScope}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.bin`;
  try {
    const out = await objectStorage.putObject(key, buf, contentType === 'application/octet-stream' ? contentType : 'application/octet-stream');
    res.status(201).json({ ok: true, objectKey: out.key, provider: out.provider, size: buf.length });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Object storage upload failed.' });
  }
});

app.get('/api/storage/object/:key', requireAuth, async (req, res) => {
  const key = String(req.params.key || '');
  if (!/^enc-(dm|room|group)-[a-z0-9-]+\.bin$/i.test(key)) {
    return res.status(400).json({ error: 'Invalid object key.' });
  }
  if (!objectStorage.isConfigured()) {
    return res.status(503).json({ error: 'Object storage is not configured.' });
  }
  try {
    const obj = await objectStorage.getObject(key);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(obj.buffer);
  } catch (err) {
    res.status(err.status === 404 ? 404 : 502).json({ error: err.message || 'Could not retrieve object.' });
  }
});

// ─────────────────────────────────────────────
// Disappearing Messages Timer APIs
// ─────────────────────────────────────────────
app.get('/api/chat/disappearing', requireAuth, async (req, res) => {
  const scope = req.query.scope === 'dm' ? 'dm' : 'room';
  const target = String(req.query.target || '').trim();
  if (!target) return res.status(400).json({ error: 'Target is required.' });
  if (scope === 'dm') {
    const seconds = await db.getDmDisappearingSec(req.user.username, target);
    return res.json({ scope, target, seconds });
  }
  const roomObj = await db.getRoom(target);
  return res.json({ scope, target, seconds: Number(roomObj?.disappearingSec || 0) });
});

app.post('/api/chat/disappearing', requireAuth, async (req, res) => {
  const { scope, target, seconds } = req.body || {};
  const sec = Number(seconds || 0);
  if (!db.ALLOWED_DISAPPEARING_SECS.includes(sec)) {
    return res.status(400).json({ error: 'Invalid disappearing timer value.' });
  }
  const cleanTarget = String(target || '').trim();
  if (!cleanTarget) return res.status(400).json({ error: 'Target is required.' });

  if (scope === 'dm') {
    await db.setDmDisappearingSec(req.user.username, cleanTarget, sec);
    const evt = { type: 'DISAPPEARING_UPDATE', scope: 'dm', peer: cleanTarget, from: req.user.username, seconds: sec };
    sendToUsername(cleanTarget, { ...evt, peer: req.user.username });
    sendToUsername(req.user.username, evt);
    return res.json({ ok: true, scope: 'dm', target: cleanTarget, seconds: sec });
  }

  const roomObj = await db.getRoom(cleanTarget);
  if (!roomObj) return res.status(404).json({ error: 'Room not found.' });
  if (!isRoomAdmin(roomObj, req.user.username, req.user.role)) {
    return res.status(403).json({ error: 'Only room admins can change the disappearing message timer.' });
  }
  await db.updateRoom(cleanTarget, { disappearingSec: sec });
  broadcastToRoom(cleanTarget, { type: 'DISAPPEARING_UPDATE', scope: 'room', room: cleanTarget, seconds: sec, by: req.user.username });
  await broadcastRoomsSync();
  return res.json({ ok: true, scope: 'room', target: cleanTarget, seconds: sec });
});

// ─────────────────────────────────────────────
// Chat Message Emoji Reactions API
// ─────────────────────────────────────────────
app.post('/api/messages/react', requireAuth, async (req, res) => {
  const { scope, target, msgId, emoji } = req.body || {};
  const cleanScope = scope === 'dm' ? 'dm' : 'room';
  const cleanTarget = String(target || '').trim();
  const cleanEmoji = String(emoji || '').trim().slice(0, 12);
  if (!cleanTarget || !msgId || !cleanEmoji) {
    return res.status(400).json({ error: 'Target, message ID, and emoji are required.' });
  }
  const key = cleanScope === 'dm' ? store.getDmKey(req.user.username, cleanTarget) : cleanTarget;
  const updated = await db.toggleMessageReaction(cleanScope, key, msgId, req.user.username, cleanEmoji);
  if (!updated) return res.status(404).json({ error: 'Message not found.' });

  const payload = {
    type: 'MESSAGE_REACTION',
    scope: cleanScope,
    target: cleanTarget,
    msgId,
    reactions: updated.reactions || {},
  };
  if (cleanScope === 'dm') {
    sendToUsername(cleanTarget, { ...payload, peer: req.user.username });
    sendToUsername(req.user.username, { ...payload, peer: cleanTarget });
  } else {
    broadcastToRoom(cleanTarget, payload);
  }
  res.json({ ok: true, reactions: updated.reactions || {} });
});

// ─────────────────────────────────────────────
// Scheduled Calls & Razorpay Paid 1:1 Sessions
// ─────────────────────────────────────────────
app.get('/api/sessions/config', (req, res) => {
  res.json({
    razorpayEnabled: razorpay.isConfigured(),
    razorpayKeyId: razorpay.getKeyId(),
    currency: 'INR',
  });
});

app.get('/api/sessions', requireAuth, async (req, res) => {
  const list = await db.listScheduledSessionsForUser(req.user.username, req.user.role === 'admin');
  res.json({ sessions: list, razorpayEnabled: razorpay.isConfigured(), razorpayKeyId: razorpay.getKeyId() });
});

app.post('/api/sessions', requireAuth, async (req, res) => {
  const { title, description, guest, startsAt, durationMin, priceInr, isPublic } = req.body || {};
  const cleanTitle = String(title || '').trim().slice(0, 100);
  if (!cleanTitle) return res.status(400).json({ error: 'Session title is required.' });
  const startMs = Number(startsAt);
  if (!Number.isFinite(startMs) || startMs < Date.now() - 3600000) {
    return res.status(400).json({ error: 'Please pick a valid future date and time.' });
  }
  const cleanGuest = guest ? String(guest).trim().replace(/^@/, '') : null;
  if (cleanGuest && !(await db.findUser(cleanGuest))) {
    return res.status(404).json({ error: `User @${cleanGuest} was not found.` });
  }
  const price = Math.max(0, Math.round(Number(priceInr || 0)));
  if (price > 0 && !razorpay.isConfigured()) {
    return res.status(503).json({
      error: req.user.role === 'admin'
        ? 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render environment variables before creating paid sessions.'
        : 'Online payments are currently unavailable. Please schedule a free session instead.',
    });
  }
  const joinCode = Math.random().toString(36).slice(2, 10).toUpperCase();
  const session = await db.createScheduledSession({
    title: cleanTitle,
    description: String(description || '').trim().slice(0, 500),
    host: req.user.username,
    guest: cleanGuest,
    isPublic: Boolean(isPublic || !cleanGuest),
    startsAt: startMs,
    durationMin: Math.max(5, Math.min(Number(durationMin) || 30, 480)),
    priceInr: price,
    joinCode,
  });
  await db.addAuditLog('SESSION_SCHEDULED', req.user.username, session.id, `${cleanTitle} (₹${price})`);
  if (cleanGuest) {
    const inviteMsg = `@${req.user.username} invited you to "${cleanTitle}" (${new Date(startMs).toLocaleString('en-GB')})`;
    const notification = await db.createNotification({
      recipient: cleanGuest,
      actor: req.user.username,
      actorName: req.user.name || req.user.username,
      type: 'session_invite',
      message: inviteMsg,
      targetId: session.joinCode,
    });
    if (notification) {
      sendToUsername(cleanGuest, {
        type: 'NOTIFICATION',
        notification,
        unreadCount: await db.countUnreadNotifications(cleanGuest),
      });
    }
    notifyUserPush(cleanGuest, {
      title: 'Scheduled Call Invite',
      body: `@${req.user.username} scheduled "${cleanTitle}"${price > 0 ? ` · ₹${price}` : ''}`,
      tag: `ses-${session.id}`,
      url: `/?join=${session.joinCode}`,
    }).catch(() => {});
  }
  res.status(201).json({ ok: true, session });
});

app.get('/api/sessions/join/:code', requireAuth, async (req, res) => {
  const session = await db.getScheduledSessionByCode(req.params.code);
  if (!session) return res.status(404).json({ error: 'Invalid or expired join link.' });
  const isHostOrAdmin = session.host === req.user.username || req.user.role === 'admin';
  const hasPaid = !session.paymentRequired || session.paymentStatus === 'paid' || isHostOrAdmin;
  res.json({
    session,
    canJoin: session.status !== 'cancelled' && hasPaid,
    isHost: isHostOrAdmin,
    razorpayEnabled: razorpay.isConfigured(),
    razorpayKeyId: razorpay.getKeyId(),
  });
});

app.post('/api/sessions/:id/razorpay/order', requireAuth, async (req, res) => {
  const session = await db.getScheduledSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  if (!session.paymentRequired || session.priceInr <= 0) {
    return res.status(400).json({ error: 'This session is free.' });
  }
  if (session.paymentStatus === 'paid') {
    return res.status(400).json({ error: 'This session has already been paid for.' });
  }
  if (!razorpay.isConfigured()) {
    const isAdmin = req.user?.role === 'admin';
    return res.status(503).json({
      error: isAdmin
        ? 'Admin setup: Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render environment variables.'
        : 'Online payments are currently unavailable. Please contact the session host.',
    });
  }
  try {
    const order = await razorpay.createOrder({
      amountInr: session.priceInr,
      receipt: `ses_${session.joinCode}`,
      notes: { sessionId: session.id, host: session.host, payer: req.user.username, title: session.title },
    });
    await db.updateScheduledSession(session.id, { razorpayOrderId: order.id });
    res.json({ ok: true, order, keyId: razorpay.getKeyId() });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

app.post('/api/sessions/:id/razorpay/verify', requireAuth, async (req, res) => {
  const session = await db.getScheduledSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  const valid = razorpay.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!valid || (session.razorpayOrderId && session.razorpayOrderId !== orderId)) {
    return res.status(400).json({ error: 'Payment signature verification failed.' });
  }
  const updated = await db.updateScheduledSession(session.id, {
    paymentStatus: 'paid',
    razorpayOrderId: orderId,
    razorpayPaymentId: paymentId,
    paidBy: req.user.username,
    paidAt: Date.now(),
  });
  await db.addAuditLog('SESSION_PAID', req.user.username, session.id, `Paid ₹${session.priceInr} (${paymentId})`);
  notifyUserPush(session.host, {
    title: 'Paid Session Booked',
    body: `@${req.user.username} paid ₹${session.priceInr} for "${session.title}"`,
    tag: `ses-paid-${session.id}`,
    url: `/?join=${session.joinCode}`,
  }).catch(() => {});
  res.json({ ok: true, session: updated });
});

app.post('/api/sessions/:id/start', requireAuth, async (req, res) => {
  const session = await db.getScheduledSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  if (session.host !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the host can start this session.' });
  }
  const updated = await db.updateScheduledSession(session.id, { status: 'live' });
  if (session.guest) {
    notifyUserPush(session.guest, {
      title: 'Scheduled Call Is Live',
      body: `@${session.host} started "${session.title}" — tap to join`,
      tag: `ses-live-${session.id}`,
      url: `/?join=${session.joinCode}`,
    }).catch(() => {});
  }
  res.json({ ok: true, session: updated });
});

app.post('/api/sessions/:id/cancel', requireAuth, async (req, res) => {
  const session = await db.getScheduledSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  if (session.host !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the host or an admin can cancel this session.' });
  }
  const updated = await db.updateScheduledSession(session.id, { status: 'cancelled' });
  res.json({ ok: true, session: updated });
});

app.delete('/api/sessions/:id', requireAuth, async (req, res) => {
  const session = await db.getScheduledSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  if (session.host !== req.user.username && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only the host or an admin can delete this session.' });
  }
  await db.deleteScheduledSession(session.id);
  res.json({ ok: true });
});

// Admin: Provision / add verified member directly
app.post('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { username, name, email, password, role = 'user' } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanUser || cleanUser.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  if (!cleanEmail || !cleanEmail.includes('@')) return res.status(400).json({ error: 'A valid email address is required.' });
  const pwErr = store.validatePassword(password, cleanUser);
  if (pwErr) return res.status(400).json({ error: pwErr });
  if (await db.findUserCI(cleanUser)) return res.status(409).json({ error: 'Username already exists.' });
  if (await db.findUserByEmail(cleanEmail)) return res.status(409).json({ error: 'Email already registered.' });

  const { salt, hash } = store.hashPassword(String(password));
  const created = await db.createUser({
    username: cleanUser,
    name: String(name || cleanUser).trim().slice(0, 60),
    email: cleanEmail,
    passwordHash: hash,
    salt,
    role: role === 'admin' ? 'admin' : 'user',
    emailVerified: true,
    profileCompleted: true,
    authProvider: 'admin',
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    blockedUsers: [],
    createdAt: Date.now(),
  });
  await db.addAuditLog('USER_PROVISIONED', req.user.username, cleanUser, `Added member (${created.role})`);
  res.status(201).json({ ok: true, user: sanitize(created, { includeEmail: true }) });
});

// ─────────────────────────────────────────────
app.get('/api/admin/overview', requireAuth, requireAdmin, async (req, res) => {
  const [allUsersRaw, roomsList, blockedWords, auditLogs, counts, roomCountsMap, sessionCountsMap, reports] = await Promise.all([
    db.listUsers(),
    db.listRooms(),
    db.getBlockedWords(),
    db.getAuditLogs(100),
    db.getMessageCounts(),
    db.getRoomMessageCountsMap(),
    db.getActiveSessionCountsMap(),
    db.listReports(150),
  ]);

  const onlineUsers = getOnlineUsernames();
  const allUsers = allUsersRaw.map((u) => ({
    ...sanitize(u, { includeEmail: true }),
    online: isUserOnline(u.username),
    friendCount: (u.friends || []).length,
    sessionCount: sessionCountsMap[u.username] || 0,
  }));

  const roomStats = roomsList.map((r) => ({
    ...r,
    activeMembers: getRoomUsers(r.name),
    messageCount: roomCountsMap[r.name] || 0,
  }));

  res.json({
    database: db.isMongoConnected() ? 'MongoDB Atlas' : 'Local JSON Fallback',
    emailConfigured: mailer.isMailConfigured(),
    mailProvider: mailer.getMailProvider(),
    stats: {
      totalUsers: allUsers.length,
      verifiedUsers: allUsers.filter((u) => u.emailVerified !== false).length,
      onlineUsers: onlineUsers.length,
      totalRooms: roomsList.length,
      totalRoomMessages: counts.totalRoomMessages,
      totalEncryptedDms: counts.totalEncryptedDms,
      totalPosts: counts.totalPosts || 0,
      highlightedPosts: counts.highlightedPosts || 0,
      bannedUsers: allUsers.filter((u) => u.banned).length,
      openReports: (reports || []).filter((r) => r.status === 'open').length,
    },
    users: allUsers,
    rooms: roomStats,
    blockedWords,
    auditLogs,
    reports: reports || [],
  });
});

app.post('/api/admin/reports/:id/status', requireAuth, requireAdmin, async (req, res) => {
  const id = String(req.params.id || '').trim();
  const status = String(req.body?.status || '').trim();
  if (!['open', 'resolved', 'dismissed'].includes(status)) {
    return res.status(400).json({ error: 'Invalid report status.' });
  }
  const updated = await db.updateReportStatus(id, status, req.user.username);
  if (!updated) return res.status(404).json({ error: 'Report not found.' });
  await db.addAuditLog('REPORT_UPDATED', req.user.username, id, `Marked as ${status}`);
  res.json({ ok: true, report: updated });
});

app.post('/api/admin/users/:username/revoke-sessions', requireAuth, requireAdmin, async (req, res) => {
  const targetName = req.params.username;
  const revokedSids = await db.revokeAllUserSessions(targetName);
  kickSocketsBySessionIds(targetName, revokedSids, 'All your sessions were revoked by an administrator.');
  await db.addAuditLog('ADMIN_REVOKE_SESSIONS', req.user.username, targetName, `Revoked ${revokedSids.length} active sessions`);
  res.json({ ok: true, revokedCount: revokedSids.length });
});

app.post('/api/admin/users/:username/verify', requireAuth, requireAdmin, async (req, res) => {
  const target = await db.findUser(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const verified = req.body?.verified !== undefined ? Boolean(req.body.verified) : true;
  const updated = await db.updateUser(target.username, {
    emailVerified: verified,
    verificationOtpHash: null,
    verificationOtpExpiry: null,
  });
  await db.addAuditLog('ADMIN_VERIFY_USER', req.user.username, target.username, `Set emailVerified=${verified}`);
  if (canSendPrefEmail(target, 'security')) {
    mailer.sendAccountStatusEmail(
      target.email,
      target.name,
      target.username,
      verified ? 'Account Verified' : 'Account Unverified',
      verified ? 'An administrator has verified your KRCC Chat account.' : 'Your KRCC Chat account verification was removed by an administrator.',
      getAppBaseUrl(req)
    ).catch(() => {});
  }
  res.json({ ok: true, user: sanitize(updated) });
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

  if (canSendPrefEmail(target, 'security')) {
    mailer.sendAccountStatusEmail(
      target.email,
      target.name,
      target.username,
      banned ? 'Account Banned' : 'Account Restored',
      banned ? 'Your KRCC Chat account has been banned by an administrator.' : 'Your KRCC Chat account has been unbanned and restored.',
      getAppBaseUrl(req)
    ).catch(() => {});
  }

  if (banned) {
    await db.revokeAllUserSessions(target.username);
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
  const { name, isPrivate, isAnnouncement } = req.body || {};
  const clean = (name || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!clean) return res.status(400).json({ error: 'Invalid room name.' });
  const existing = (await db.listRooms()).find((r) => r.name === clean);
  if (existing) return res.status(409).json({ error: 'Room already exists.' });
  await db.ensureRoom(clean, Boolean(isPrivate), req.user.username);
  if (isAnnouncement) {
    await db.updateRoom(clean, { isAnnouncement: true });
  }
  const roomsList = await db.listRooms();
  await db.addAuditLog(
    'ROOM_CREATE',
    req.user.username,
    clean,
    `Admin created #${clean}${isAnnouncement ? ' (announcement channel)' : ''}`
  );
  await broadcastRoomsSync();
  res.json({ ok: true, rooms: roomsList });
});

app.post('/api/admin/rooms/:room/announcement', requireAuth, requireAdmin, async (req, res) => {
  const roomName = req.params.room;
  const roomObj = await db.getRoom(roomName);
  if (!roomObj) return res.status(404).json({ error: 'Room not found.' });
  const nextVal = Boolean(req.body?.isAnnouncement);
  await db.updateRoom(roomName, { isAnnouncement: nextVal });
  await db.addAuditLog('ROOM_ANNOUNCEMENT_TOGGLE', req.user.username, roomName, nextVal ? 'Set read-only announcement channel' : 'Opened for member posts');
  await broadcastRoomsSync();
  res.json({ ok: true, room: roomName, isAnnouncement: nextVal });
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

// SPA fallback for React client routes (Express)
if (fs.existsSync(FRONTEND_BUILD)) {
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API route not found.' });
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(FRONTEND_BUILD, 'index.html'));
  });
}

// ─────────────────────────────────────────────
// WebSocket Server + Dead-Socket Heartbeat Sweep
// ─────────────────────────────────────────────
const WS_HEARTBEAT_MS = 25000;
const wsHeartbeatTimer = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch {}
      return;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  });
}, WS_HEARTBEAT_MS);
wss.on('close', () => clearInterval(wsHeartbeatTimer));

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', async (raw) => {
    ws.isAlive = true;
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const client = clients.get(ws) || {};

    switch (data.type) {
      case 'PING':
        sendTo(ws, { type: 'PONG', ts: Number(data.ts) || Date.now() });
        return;

      case 'AUTH':
      case 'LOGIN': {
        const decoded = store.verifyToken(data.token);
        if (!decoded || !decoded.username) {
          sendTo(ws, { type: 'AUTH_ERROR', error: 'Invalid or expired session token.' });
          return;
        }
        if (decoded.sid) {
          const sess = await db.getSession(decoded.sid);
          if (!sess || sess.revoked) {
            sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Your session was logged out.' });
            return;
          }
        }
        const user = await db.findUser(decoded.username);
        if (!user || user.banned) {
          sendTo(ws, { type: 'FORCE_LOGOUT', reason: user?.banned ? 'Account banned.' : 'User not found.' });
          return;
        }
        if (user.emailVerified === false && user.role !== 'admin') {
          sendTo(ws, { type: 'FORCE_LOGOUT', reason: 'Please verify your Gmail address first.' });
          return;
        }
        if (user.profileCompleted === false) {
          sendTo(ws, { type: 'PROFILE_INCOMPLETE', message: 'Complete your profile before entering chat.' });
          return;
        }

        if (data.publicKey && (!user.e2eeKeyVault || !user.publicKey)) {
          await db.updateUser(user.username, { publicKey: data.publicKey });
          notifyFriendsKeyUpdated(user.username, data.publicKey).catch(() => {});
        }

        const wasOnline = isUserOnline(user.username);
        clients.set(ws, { username: user.username, role: user.role, sid: decoded.sid || null, room: client.room || null });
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
        const c = clients.get(ws);
        if (c && c.sid) {
          await db.revokeSession(c.sid, c.username);
        }
        leaveRoom(ws);
        await detachSocketUser(ws);
        clients.delete(ws);
        break;
      }

      case 'JOIN': {
        if (!client.username) return;
        const roomName = (data.room || 'general').trim();
        let existingRoom = await db.getRoom(roomName);
        if (existingRoom && existingRoom.isPrivate && !isRoomAccessibleBy(existingRoom, client.username, client.role)) {
          sendTo(ws, {
            type: 'ERROR',
            error: `Room #${roomName} is private. Enter its Join Code and wait for admin approval.`,
          });
          return;
        }
        if (!existingRoom) {
          const code = Boolean(data.isPrivate) ? generateRoomJoinCode() : null;
          await db.ensureRoom(roomName, Boolean(data.isPrivate), client.username, code);
          await broadcastRoomsSync();
        }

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
          text: `${client.username} joined the room`,
          timestamp: Date.now(),
          id: `sys-${Date.now()}-${Math.random()}`,
        });

        broadcastUserList(roomName);
        break;
      }

      case 'GROUP_MESSAGE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.groupId) return;
        const group = await db.getGroupById(String(data.groupId));
        if (!group || !(group.members || []).includes(c.username)) return;
        const text = String(data.text || '').trim().slice(0, 4000);
        if (!text && !data.file) return;
        const filtered = text ? await db.filterProfanityAsync(text) : { text: '', filtered: false };
        const msg = await db.pushGroupMessage({
          id: data.id || `gmsg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          groupId: group.id,
          sender: c.username,
          text: filtered.text,
          file: data.file || null,
          fileName: data.fileName || null,
          fileType: data.fileType || null,
          fileSize: data.fileSize || null,
          isVoice: Boolean(data.isVoice),
          timestamp: Date.now(),
        });
        for (const member of group.members || []) {
          sendToUsername(member, { type: 'GROUP_MESSAGE', groupId: group.id, message: msg });
        }
        break;
      }

      case 'LEAVE': {
        leaveRoom(ws);
        break;
      }

      case 'MESSAGE': {
        const c = clients.get(ws);
        if (!c || !c.username || !c.room) return;

        const roomObj = await db.getRoom(c.room);
        if (roomObj?.isAnnouncement && c.role !== 'admin') {
          sendTo(ws, { type: 'ERROR', error: 'Only admins can post in this announcement channel.' });
          return;
        }

        let textOut = data.text || '';
        let wasFiltered = false;
        if (!data.encrypted && textOut) {
          const res = await db.filterProfanityAsync(textOut);
          textOut = res.text;
          wasFiltered = res.filtered;
        }

        const now = Date.now();
        const dSec = Number(roomObj?.disappearingSec || 0);
        const msg = {
          type: 'MESSAGE',
          id: data.id || `${now}-${Math.random()}`,
          room: c.room,
          sender: c.username,
          text: textOut,
          encrypted: Boolean(data.encrypted),
          ciphertext: data.ciphertext || null,
          iv: data.iv || null,
          file: data.file || null,
          fileObjectKey: data.fileObjectKey || null,
          fileCiphertext: data.fileCiphertext || null,
          fileIv: data.fileIv || null,
          fileName: data.fileName || null,
          fileType: data.fileType || null,
          fileSize: data.fileSize || null,
          isVoice: Boolean(data.isVoice),
          viewOnce: Boolean(data.viewOnce),
          viewedBy: [],
          reactions: {},
          expiresAt: dSec > 0 ? now + dSec * 1000 : null,
          replyTo: data.replyTo || null,
          forwarded: Boolean(data.forwarded),
          filtered: wasFiltered,
          timestamp: now,
        };

        await db.pushRoomMessage(msg);

        if (wasFiltered) {
          await db.addAuditLog('CONTENT_FILTERED', c.username, `#${c.room}`, 'Blocked word masked in room message');
          sendTo(ws, { type: 'MESSAGE_FILTERED', id: msg.id, text: textOut });
        }

        broadcastToRoom(c.room, msg, ws);
        if (msg.expiresAt) {
          sendTo(ws, { type: 'MESSAGE_META', id: msg.id, expiresAt: msg.expiresAt });
        }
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
        const [senderUser, recipientUser] = await Promise.all([db.findUser(c.username), db.findUser(data.recipient)]);
        if (!senderUser || !recipientUser) return;
        if (
          (senderUser.blockedUsers || []).includes(recipientUser.username) ||
          (recipientUser.blockedUsers || []).includes(senderUser.username)
        ) {
          sendTo(ws, { type: 'ERROR', error: 'You cannot send messages to this user.' });
          return;
        }

        const now = Date.now();
        const dmTimerSec = await db.getDmDisappearingSec(c.username, data.recipient);
        const dmMsg = {
          type: 'PRIVATE_MESSAGE',
          id: data.id || `dm-${now}-${Math.random()}`,
          sender: c.username,
          recipient: data.recipient,
          encrypted: true,
          ciphertext: data.ciphertext || '',
          iv: data.iv || '',
          senderPubKey: data.senderPubKey || null,
          recipientPubKey: data.recipientPubKey || null,
          fileObjectKey: data.fileObjectKey || null,
          fileCiphertext: data.fileCiphertext || null,
          fileIv: data.fileIv || null,
          fileName: data.fileName || null,
          fileType: data.fileType || null,
          fileSize: data.fileSize || null,
          isVoice: Boolean(data.isVoice),
          viewOnce: Boolean(data.viewOnce),
          viewedBy: [],
          reactions: {},
          expiresAt: dmTimerSec > 0 ? now + dmTimerSec * 1000 : null,
          replyTo: data.replyTo || null,
          forwarded: Boolean(data.forwarded),
          timestamp: now,
        };

        await db.pushDmMessage(dmMsg);
        sendToUsername(data.recipient, dmMsg);
        if (dmMsg.expiresAt) {
          sendTo(ws, { type: 'MESSAGE_META', id: dmMsg.id, expiresAt: dmMsg.expiresAt });
        }
        const senderSet = userSockets.get(c.username);
        if (senderSet) {
          for (const sWs of senderSet) {
            if (sWs !== ws && sWs.readyState === WebSocket.OPEN) {
              sendTo(sWs, dmMsg);
            }
          }
        }
        // Web Push alert (never exposes plaintext)
        notifyUserPush(data.recipient, {
          title: `New message from @${c.username}`,
          body: dmMsg.isVoice ? 'Sent a voice note' : (dmMsg.fileName ? 'Sent an encrypted attachment' : 'Sent an encrypted message'),
          tag: `dm-${c.username}`,
          url: '/',
        }).catch(() => {});
        // Email notification (cooldown: max 1 email per 5 min per sender->recipient, never includes plaintext)
        if (canSendPrefEmail(recipientUser, 'messages')) {
          const cdKey = `${c.username}->${recipientUser.username}`;
          const lastAt = lastDmEmailAt.get(cdKey) || 0;
          if (Date.now() - lastAt > DM_EMAIL_COOLDOWN_MS) {
            lastDmEmailAt.set(cdKey, Date.now());
            mailer.sendNewMessageEmail(recipientUser.email, recipientUser.name, c.username, getAppBaseUrl())
              .catch((e) => console.error('DM email failed:', e.message));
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
        if ((me.blockedUsers || []).includes(target.username) || (target.blockedUsers || []).includes(me.username)) {
          sendTo(ws, { type: 'ERROR', error: 'Cannot send friend request to this user.' });
          return;
        }
        if ((me.friends || []).includes(target.username)) return;

        if ((me.incomingRequests || []).includes(target.username)) {
          const mePatch = {
            incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
            friends: [...new Set([...(me.friends || []), target.username])],
          };
          const targetPatch = {
            outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
            friends: [...new Set([...(target.friends || []), me.username])],
          };
          const [updatedMe, updatedTarget] = await Promise.all([
            db.updateUser(me.username, mePatch),
            db.updateUser(target.username, targetPatch),
          ]);
          await Promise.all([
            syncUserFriendState(me.username, updatedMe || { ...me, ...mePatch }),
            syncUserFriendState(target.username, updatedTarget || { ...target, ...targetPatch }),
          ]);
          sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'accepted' });
          pushNotification({
            recipient: target.username,
            type: 'friend_accept',
            actor: me.username,
            actorName: me.name || me.username,
            message: `${me.name || me.username} accepted your friend request`,
          });
          if (canSendPrefEmail(target, 'friends')) {
            mailer.sendFriendAcceptedEmail(target.email, target.name, me.username, getAppBaseUrl()).catch(() => {});
          }
          return;
        }

        const meReqPatch = {
          outgoingRequests: [...new Set([...(me.outgoingRequests || []), target.username])],
        };
        const targetReqPatch = {
          incomingRequests: [...new Set([...(target.incomingRequests || []), me.username])],
        };
        const [updatedMe, updatedTarget] = await Promise.all([
          db.updateUser(me.username, meReqPatch),
          db.updateUser(target.username, targetReqPatch),
        ]);
        await Promise.all([
          syncUserFriendState(me.username, updatedMe || { ...me, ...meReqPatch }),
          syncUserFriendState(target.username, updatedTarget || { ...target, ...targetReqPatch }),
        ]);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'request' });
        db.addAuditLog('FRIEND_REQUEST', me.username, target.username, 'Sent friend request').catch(() => {});
        pushNotification({
          recipient: target.username,
          type: 'friend_request',
          actor: me.username,
          actorName: me.name || me.username,
          message: `${me.name || me.username} sent you a friend request`,
        });
        if (canSendPrefEmail(target, 'friends')) {
          mailer.sendFriendRequestEmail(target.email, target.name, me.username, getAppBaseUrl())
            .catch((e) => console.error('Friend request email failed:', e.message));
        }
        break;
      }

      case 'FRIEND_ACCEPT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;

        const mePatch = {
          incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
          friends: [...new Set([...(me.friends || []), target.username])],
        };
        const targetPatch = {
          outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
          friends: [...new Set([...(target.friends || []), me.username])],
        };
        const [updatedMe, updatedTarget] = await Promise.all([
          db.updateUser(me.username, mePatch),
          db.updateUser(target.username, targetPatch),
        ]);
        await Promise.all([
          syncUserFriendState(me.username, updatedMe || { ...me, ...mePatch }),
          syncUserFriendState(target.username, updatedTarget || { ...target, ...targetPatch }),
        ]);
        sendToUsername(target.username, { type: 'FRIEND_NOTIFICATION', from: me.username, action: 'accepted' });
        db.addAuditLog('FRIEND_ACCEPT', me.username, target.username, 'Accepted friend request').catch(() => {});
        pushNotification({
          recipient: target.username,
          type: 'friend_accept',
          actor: me.username,
          actorName: me.name || me.username,
          message: `${me.name || me.username} accepted your friend request`,
        });
        if (canSendPrefEmail(target, 'friends')) {
          mailer.sendFriendAcceptedEmail(target.email, target.name, me.username, getAppBaseUrl())
            .catch((e) => console.error('Friend accepted email failed:', e.message));
        }
        break;
      }

      case 'FRIEND_REJECT': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;
        const mePatch = {
          incomingRequests: (me.incomingRequests || []).filter((u) => u !== target.username),
        };
        const targetPatch = {
          outgoingRequests: (target.outgoingRequests || []).filter((u) => u !== me.username),
        };
        const [updatedMe, updatedTarget] = await Promise.all([
          db.updateUser(me.username, mePatch),
          db.updateUser(target.username, targetPatch),
        ]);
        await Promise.all([
          syncUserFriendState(me.username, updatedMe || { ...me, ...mePatch }),
          syncUserFriendState(target.username, updatedTarget || { ...target, ...targetPatch }),
        ]);
        break;
      }

      case 'FRIEND_REMOVE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const [me, target] = await Promise.all([db.findUser(c.username), db.findUser(data.target)]);
        if (!me || !target) return;
        const mePatch = { friends: (me.friends || []).filter((u) => u !== target.username) };
        const targetPatch = { friends: (target.friends || []).filter((u) => u !== me.username) };
        const [updatedMe, updatedTarget] = await Promise.all([
          db.updateUser(me.username, mePatch),
          db.updateUser(target.username, targetPatch),
        ]);
        await Promise.all([
          syncUserFriendState(me.username, updatedMe || { ...me, ...mePatch }),
          syncUserFriendState(target.username, updatedTarget || { ...target, ...targetPatch }),
        ]);
        break;
      }

      // ─── Friends-Only Group WebRTC Calling (WhatsApp-style Mesh) ───
      case 'CALL_INVITE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        const target = String(data.target).trim();
        if (target === c.username) return;

        // Only require friendship between the INVITER and the TARGET
        // (does NOT require target to be friends with everyone already in the call)
        const [me, targetUser] = await Promise.all([db.findUser(c.username), db.findUser(target)]);
        if (
          !targetUser ||
          (me?.blockedUsers || []).includes(target) ||
          (targetUser.blockedUsers || []).includes(c.username)
        ) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: data.callId || null,
            fatal: !data.callId,
            message: 'You cannot call this user.',
          });
          return;
        }
        const isFriend = Boolean(me && (me.friends || []).includes(target));
        if (!isFriend) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: data.callId || null,
            fatal: !data.callId,
            message: 'You can only add friends to an audio or video call. Please add them as a friend first.',
          });
          return;
        }

        if (!isUserOnline(target)) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: data.callId || null,
            fatal: !data.callId,
            message: `${target} is currently offline.`,
          });
          return;
        }

        const targetBusyCallId = userActiveCall.get(target);
        if (targetBusyCallId && targetBusyCallId !== data.callId) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: data.callId || null,
            fatal: !data.callId,
            message: `${target} is currently busy on another call.`,
          });
          return;
        }

        let call = data.callId ? activeCalls.get(data.callId) : null;
        const isNewCall = !call;

        if (isNewCall) {
          const existingMine = userActiveCall.get(c.username);
          if (existingMine && activeCalls.has(existingMine)) {
            call = activeCalls.get(existingMine);
          } else {
            const callType = data.callType === 'video' ? 'video' : 'audio';
            const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            call = {
              id: callId,
              callType,
              host: c.username,
              createdAt: Date.now(),
              connectedAt: null,
              participants: new Set([c.username]),
              participantSockets: new Map([[c.username, ws]]),
              invited: new Map(),
              allInvited: new Set(),
              everJoined: new Set([c.username]),
              declinedSet: new Set(),
            };
            activeCalls.set(callId, call);
            userActiveCall.set(c.username, callId);
          }
        } else {
          if (!call.participants.has(c.username)) {
            sendTo(ws, {
              type: 'CALL_ERROR',
              callId: call.id,
              fatal: false,
              message: 'You are not in this call.',
            });
            return;
          }
        }

        if (call.participants.has(target)) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: call.id,
            fatal: false,
            message: `${target} is already in this call.`,
          });
          return;
        }

        if (call.participants.size + call.invited.size >= MAX_CALL_PARTICIPANTS) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: call.id,
            fatal: false,
            message: `Max ${MAX_CALL_PARTICIPANTS} participants allowed in one call.`,
          });
          return;
        }

        // Prevent duplicate ring
        if (call.invited.has(target)) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            callId: call.id,
            fatal: false,
            message: `${target} is already being rung.`,
          });
          return;
        }

        const timer = setTimeout(() => {
          const liveCall = activeCalls.get(call.id);
          if (!liveCall || !liveCall.invited.has(target)) return;
          liveCall.invited.delete(target);
          sendToUsername(target, { type: 'CALL_CANCELLED', callId: liveCall.id, reason: 'missed' });
          broadcastToCall(liveCall, {
            type: 'CALL_DECLINED',
            callId: liveCall.id,
            username: target,
            reason: 'no_answer',
            invited: [...liveCall.invited.keys()],
            participants: [...liveCall.participants],
          });
          if (liveCall.participants.size <= 1 && liveCall.invited.size === 0) {
            deleteCall(liveCall, 'no_answer');
          }
        }, CALL_RING_TIMEOUT_MS);

        call.invited.set(target, { by: c.username, at: Date.now(), timer });
        if (call.allInvited) call.allInvited.add(target);

        const participantProfiles = await getCallProfiles([
          ...call.participants,
          ...call.invited.keys(),
        ]);

        if (isNewCall) {
          sendTo(ws, {
            type: 'CALL_CREATED',
            callId: call.id,
            callType: call.callType,
            host: call.host,
            participants: [...call.participants],
            invited: [...call.invited.keys()],
            participantProfiles,
          });
        } else {
          broadcastToCall(call, {
            type: 'CALL_INVITED',
            callId: call.id,
            target,
            by: c.username,
            participants: [...call.participants],
            invited: [...call.invited.keys()],
            participantProfiles,
          });
        }

        sendToUsername(target, {
          type: 'CALL_INCOMING',
          callId: call.id,
          callType: call.callType,
          from: c.username,
          host: call.host,
          participants: [...call.participants],
          invited: [...call.invited.keys()],
          participantProfiles,
          isGroupAdd: call.participants.size > 1,
          room: data.room || c.room || null,
        });
        notifyUserPush(target, {
          title: `Incoming ${call.callType === 'video' ? 'video' : 'voice'} call`,
          body: `@${c.username} is calling you`,
          tag: `call-${call.id}`,
          url: '/',
        }).catch(() => {});
        break;
      }

      case 'CALL_JOIN': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.callId) return;
        const call = activeCalls.get(data.callId);
        if (!call) {
          sendTo(ws, { type: 'CALL_ERROR', callId: data.callId, fatal: true, message: 'This call has already ended.' });
          return;
        }
        if (!call.invited.has(c.username) && !call.participants.has(c.username)) {
          sendTo(ws, { type: 'CALL_ERROR', callId: data.callId, fatal: true, message: 'You are not invited to this call.' });
          return;
        }

        // If user was in another call, leave it first
        const prevCallId = userActiveCall.get(c.username);
        if (prevCallId && prevCallId !== call.id) {
          removeUserFromActiveCall(c.username, 'left');
        }

        // If another tab/device of this same user already answered this call, tell this tab quietly
        const existingOwnerWs = call.participantSockets?.get(c.username);
        if (call.participants.has(c.username) && existingOwnerWs && existingOwnerWs !== ws && existingOwnerWs.readyState === WebSocket.OPEN) {
          sendTo(ws, { type: 'CALL_CANCELLED', callId: call.id, reason: 'answered_elsewhere' });
          return;
        }

        clearCallInviteTimer(call, c.username);
        call.invited.delete(c.username);

        const existingParticipants = [...call.participants].filter((u) => u !== c.username);
        call.participants.add(c.username);
        if (!call.participantSockets) call.participantSockets = new Map();
        call.participantSockets.set(c.username, ws);
        if (call.everJoined) call.everJoined.add(c.username);
        if (!call.connectedAt && call.participants.size >= 2) call.connectedAt = Date.now();
        userActiveCall.set(c.username, call.id);

        const participantProfiles = await getCallProfiles([
          ...call.participants,
          ...call.invited.keys(),
        ]);

        // Send CALL_JOINED ONLY to the accepting tab/device so other tabs don't send conflicting offers!
        sendTo(ws, {
          type: 'CALL_JOINED',
          callId: call.id,
          callType: call.callType,
          host: call.host,
          existingParticipants,
          participants: [...call.participants],
          invited: [...call.invited.keys()],
          participantProfiles,
        });

        // Quietly dismiss the ringing banner on this user's other open tabs/devices
        sendToOtherUserSockets(c.username, ws, {
          type: 'CALL_CANCELLED',
          callId: call.id,
          reason: 'answered_elsewhere',
        });

        // Tell all existing participants that a new peer joined (they wait for CALL_OFFER)
        broadcastToCall(call, {
          type: 'CALL_PARTICIPANT_JOINED',
          callId: call.id,
          username: c.username,
          participants: [...call.participants],
          invited: [...call.invited.keys()],
          participantProfiles,
        }, c.username);
        break;
      }

      case 'CALL_DECLINE':
      case 'CALL_REJECT': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const call = data.callId ? activeCalls.get(data.callId) : null;
        if (call) {
          // Ignore stale/duplicate declines from tabs after user already joined or wasn't invited
          if (!call.invited.has(c.username) || call.participants.has(c.username)) {
            return;
          }
          clearCallInviteTimer(call, c.username);
          call.invited.delete(c.username);
          if (call.declinedSet) call.declinedSet.add(c.username);
          // Dismiss ringing banner on this user's other tabs too
          sendToOtherUserSockets(c.username, ws, {
            type: 'CALL_CANCELLED',
            callId: call.id,
            reason: 'declined_elsewhere',
          });
          broadcastToCall(call, {
            type: 'CALL_DECLINED',
            callId: call.id,
            username: c.username,
            reason: 'declined',
            invited: [...call.invited.keys()],
            participants: [...call.participants],
          });
          if (call.participants.size <= 1 && call.invited.size === 0) {
            deleteCall(call, 'declined');
          }
          return;
        }
        // Legacy fallback
        if (data.target && userSockets.has(data.target)) {
          sendToUsername(data.target, { ...data, from: c.username });
        }
        break;
      }

      case 'CALL_LEAVE':
      case 'CALL_END': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const callId = data.callId || userActiveCall.get(c.username);
        if (callId && activeCalls.has(callId)) {
          const call = activeCalls.get(callId);
          const ownerWs = call?.participantSockets?.get(c.username);
          // Do not let an idle/other tab kill the active call on the real device
          if (ownerWs && ownerWs !== ws && ownerWs.readyState === WebSocket.OPEN) {
            return;
          }
          removeUserFromActiveCall(c.username, 'left');
          return;
        }
        // Legacy fallback
        if (data.target && userSockets.has(data.target)) {
          sendToUsername(data.target, { ...data, from: c.username });
        } else if (c.room) {
          broadcastToRoom(c.room, { ...data, from: c.username }, ws);
        }
        break;
      }

      case 'CALL_MEDIA_STATE': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const callId = data.callId || userActiveCall.get(c.username);
        const call = callId ? activeCalls.get(callId) : null;
        if (!call || !call.participants.has(c.username)) return;
        broadcastToCall(call, {
          type: 'CALL_MEDIA_STATE',
          callId: call.id,
          username: c.username,
          muted: Boolean(data.muted),
          camOff: Boolean(data.camOff),
          screenSharing: Boolean(data.screenSharing),
        }, c.username);
        break;
      }

      case 'CALL_VIDEO_UPGRADE_REQUEST': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const callId = data.callId || userActiveCall.get(c.username);
        const call = callId ? activeCalls.get(callId) : null;
        if (!call || !call.participants.has(c.username)) return;
        if (call.callType === 'video') {
          sendTo(ws, { type: 'CALL_VIDEO_UPGRADE_ACCEPTED', callId: call.id, from: c.username, requester: c.username });
          return;
        }
        call.videoUpgradeFrom = c.username;
        call.videoUpgradeAt = Date.now();
        broadcastToCall(call, {
          type: 'CALL_VIDEO_UPGRADE_REQUEST',
          callId: call.id,
          from: c.username,
        }, c.username);
        break;
      }

      case 'CALL_VIDEO_UPGRADE_ACCEPT': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const callId = data.callId || userActiveCall.get(c.username);
        const call = callId ? activeCalls.get(callId) : null;
        if (!call || !call.participants.has(c.username)) return;
        const requester = data.target || call.videoUpgradeFrom || null;
        call.callType = 'video';
        call.videoUpgradeFrom = null;
        call.videoUpgradeAt = null;
        broadcastToCall(call, {
          type: 'CALL_VIDEO_UPGRADE_ACCEPTED',
          callId: call.id,
          from: c.username,
          requester,
        });
        break;
      }

      case 'CALL_VIDEO_UPGRADE_DECLINE': {
        const c = clients.get(ws);
        if (!c || !c.username) return;
        const callId = data.callId || userActiveCall.get(c.username);
        const call = callId ? activeCalls.get(callId) : null;
        if (!call || !call.participants.has(c.username)) return;
        const requester = data.target || call.videoUpgradeFrom || null;
        call.videoUpgradeFrom = null;
        call.videoUpgradeAt = null;
        const payload = {
          type: 'CALL_VIDEO_UPGRADE_DECLINED',
          callId: call.id,
          from: c.username,
        };
        if (requester && call.participants.has(requester)) {
          sendToCallMember(call, requester, payload);
        } else {
          broadcastToCall(call, payload, c.username);
        }
        break;
      }

      case 'CALL_OFFER': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        if (data.callId) {
          const call = activeCalls.get(data.callId);
          if (!call || !call.participants.has(c.username) || !call.participants.has(data.target)) {
            sendTo(ws, { type: 'CALL_ERROR', callId: data.callId, fatal: false, message: 'Peer is not in this call.' });
            return;
          }
          sendToCallMember(call, data.target, { ...data, from: c.username });
          return;
        }
        // Legacy 1-to-1 friendship guard
        const me = await db.findUser(c.username);
        const isFriend = Boolean(me && (me.friends || []).includes(data.target));
        if (!isFriend) {
          sendTo(ws, {
            type: 'CALL_ERROR',
            fatal: true,
            message: 'Audio/Video calls are only allowed after becoming friends! You can still chat normally.',
          });
          return;
        }
        const payload = { ...data, from: c.username };
        if (userSockets.has(data.target)) {
          sendToUsername(data.target, payload);
        } else if (c.room) {
          sendToUserInRoom(c.room, data.target, payload);
        }
        break;
      }

      case 'CALL_ANSWER':
      case 'ICE_CANDIDATE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.target) return;
        if (data.callId) {
          const call = activeCalls.get(data.callId);
          if (!call || !call.participants.has(c.username) || !call.participants.has(data.target)) return;
          sendToCallMember(call, data.target, { ...data, from: c.username });
          return;
        }
        const payload = { ...data, from: c.username };
        if (userSockets.has(data.target)) {
          sendToUsername(data.target, payload);
        } else if (c.room) {
          sendToUserInRoom(c.room, data.target, payload);
        }
        break;
      }

      // ── In-call Shared Whiteboard & Live Polls (relayed to all active call participants) ──
      case 'CALL_WHITEBOARD_DRAW':
      case 'CALL_WHITEBOARD_CLEAR':
      case 'CALL_POLL_CREATE':
      case 'CALL_POLL_VOTE':
      case 'CALL_POLL_CLOSE': {
        const c = clients.get(ws);
        if (!c || !c.username || !data.callId) return;
        const call = activeCalls.get(data.callId);
        if (!call || !call.participants.has(c.username)) return;
        const out = { ...data, from: c.username };
        for (const member of call.participants) {
          if (member === c.username && (data.type === 'CALL_WHITEBOARD_DRAW')) continue;
          sendToCallMember(call, member, out);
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

// Purge expired disappearing messages every 60 seconds and clean up R2/S3 blobs if used
setInterval(async () => {
  try {
    const { expiredRoom, expiredDm } = await db.purgeExpiredMessages();
    for (const m of expiredRoom) {
      if (m.fileObjectKey && objectStorage.isConfigured()) {
        objectStorage.deleteObject(m.fileObjectKey).catch(() => {});
      }
      broadcastToRoom(m.room, { type: 'MESSAGES_EXPIRED', scope: 'room', room: m.room, msgIds: [m.id] });
    }
    for (const m of expiredDm) {
      if (m.fileObjectKey && objectStorage.isConfigured()) {
        objectStorage.deleteObject(m.fileObjectKey).catch(() => {});
      }
      if (m.sender) sendToUsername(m.sender, { type: 'MESSAGES_EXPIRED', scope: 'dm', peer: m.recipient, msgIds: [m.id] });
      if (m.recipient) sendToUsername(m.recipient, { type: 'MESSAGES_EXPIRED', scope: 'dm', peer: m.sender, msgIds: [m.id] });
    }
  } catch {}
}, 60 * 1000);

// Prune in-memory timestamp Maps every 10 minutes to prevent unbounded growth
const MAP_TTL_MS = 60 * 60 * 1000;
const MAP_MAX_ENTRIES = 2000;
function pruneTimestampMap(map) {
  const cutoff = Date.now() - MAP_TTL_MS;
  for (const [key, ts] of map.entries()) {
    if (ts < cutoff) map.delete(key);
  }
  if (map.size > MAP_MAX_ENTRIES) {
    const excess = map.size - MAP_MAX_ENTRIES;
    let i = 0;
    for (const key of map.keys()) {
      map.delete(key);
      i += 1;
      if (i >= excess) break;
    }
  }
}
setInterval(() => {
  pruneTimestampMap(lastDmEmailAt);
  pruneTimestampMap(lastSessionTouchAt);
}, 10 * 60 * 1000);

// Keep Render from spinning down — ping every 14 minutes
const https = require('https');
const SELF_URL = process.env.RENDER_EXTERNAL_URL;
if (SELF_URL) {
  setInterval(() => {
    https.get(`${SELF_URL}/health`, () => {}).on('error', () => {});
  }, 14 * 60 * 1000);
}

const PORT = process.env.PORT || 3001;
db.initDb().then(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 KRCC Chat Server running on port ${PORT}`);
  });
});
