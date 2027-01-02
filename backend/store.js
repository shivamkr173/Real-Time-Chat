const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const TOKEN_SECRET = process.env.TOKEN_SECRET || 'krcc-super-secret-signing-key-2026';

const DEFAULT_ROOMS = [
  { name: 'general', isPrivate: false, createdBy: 'system' },
  { name: 'dev-talk', isPrivate: false, createdBy: 'system' },
  { name: 'design', isPrivate: false, createdBy: 'system' },
  { name: 'gaming', isPrivate: false, createdBy: 'system' },
  { name: 'random', isPrivate: false, createdBy: 'system' },
];

const DEFAULT_BLOCKED_WORDS = ['badword', 'spamlink', 'scam'];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(otp) {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(String(otp)).digest('hex');
}

function verifyOtpHash(otp, expectedHash) {
  if (!otp || !expectedHash) return false;
  const actual = hashOtp(String(otp).trim());
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function createInitialDb() {
  return {
    users: {},
    rooms: [...DEFAULT_ROOMS],
    blockedWords: [...DEFAULT_BLOCKED_WORDS],
    dmHistory: {},
    roomHistory: {},
    posts: [],
    callLogs: [],
    notifications: [],
    auditLogs: [
      {
        id: `log-${Date.now()}`,
        action: 'SYSTEM_INIT',
        actor: 'system',
        target: 'database',
        details: 'Initialized KRCC store (no default admin auto-created)',
        timestamp: Date.now(),
      },
    ],
  };
}

let db = null;

function loadDb() {
  ensureDataDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      db = JSON.parse(raw);
      if (!db.users) db.users = {};
      if (!db.rooms) db.rooms = [...DEFAULT_ROOMS];
      if (!db.blockedWords) db.blockedWords = [...DEFAULT_BLOCKED_WORDS];
      if (!db.dmHistory) db.dmHistory = {};
      if (!db.roomHistory) db.roomHistory = {};
      if (!db.posts) db.posts = [];
      if (!db.callLogs) db.callLogs = [];
      if (!db.auditLogs) db.auditLogs = [];
    } catch {
      db = createInitialDb();
      saveDb();
    }
  } else {
    db = createInitialDb();
    saveDb();
  }
  return db;
}

function saveDb() {
  ensureDataDir();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function getDb() {
  if (!db) loadDb();
  return db;
}

function addAuditLog(action, actor, target, details) {
  const store = getDb();
  store.auditLogs.unshift({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    actor,
    target,
    details,
    timestamp: Date.now(),
  });
  if (store.auditLogs.length > 250) {
    store.auditLogs.length = 250;
  }
  saveDb();
}

function generateResetToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function parseUserAgent(ua = '') {
  const s = String(ua);
  let browser = 'Browser';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/OPR\//i.test(s) || /Opera/i.test(s)) browser = 'Opera';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s) && !/Chrome/i.test(s)) browser = 'Safari';
  else if (/node|curl/i.test(s)) browser = 'API Client';

  let os = 'Unknown OS';
  if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(s)) os = 'iOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  return `${browser} · ${os}`;
}

function extractIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req?.socket?.remoteAddress || 'unknown';
}

function sanitizeUser(user, { includeEmail = true } = {}) {
  if (!user) return null;
  const defaultPrefs = { security: true, friends: true, messages: true, profile: true };
  const defaultNotifPrefs = { friends: true, messages: true, posts: true, logins: true };
  return {
    username: user.username,
    name: user.name || user.username,
    ...(includeEmail ? { email: user.email || '' } : {}),
    dob: user.dob || '',
    gender: user.gender || 'Prefer not to say',
    emailVerified: user.emailVerified !== false,
    authProvider: user.authProvider || 'local',
    profileCompleted: user.profileCompleted !== false,
    role: user.role,
    banned: user.banned,
    bio: user.bio || '',
    statusText: user.statusText || 'Available',
    avatarUrl: user.avatarUrl || null,
    publicKey: user.publicKey || null,
    emailPrefs: { ...defaultPrefs, ...(user.emailPrefs || {}) },
    notifPrefs: { ...defaultNotifPrefs, ...(user.notifPrefs || {}) },
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    backupCodesRemaining: Array.isArray(user.twoFactorBackupHashes) ? user.twoFactorBackupHashes.length : 0,
    savedPosts: Array.isArray(user.savedPosts) ? user.savedPosts : [],
    isPrivateAccount: Boolean(user.isPrivateAccount || user.accountMode === 'private'),
    accountMode: ['public', 'personal', 'private'].includes(user.accountMode)
      ? user.accountMode
      : (user.isPrivateAccount ? 'private' : 'public'),
    closeFriends: Array.isArray(user.closeFriends) ? user.closeFriends : [],
    blockedUsers: Array.isArray(user.blockedUsers) ? user.blockedUsers : [],
    hiddenWords: Array.isArray(user.hiddenWords) ? user.hiddenWords : [],
    messagePrivacy: user.messagePrivacy === 'friends' ? 'friends' : 'everyone',
    friends: user.friends || [],
    incomingRequests: user.incomingRequests || [],
    outgoingRequests: user.outgoingRequests || [],
    createdAt: user.createdAt,
    lastSeen: user.lastSeen,
  };
}

function getDmKey(userA, userB) {
  return [userA, userB].sort((a, b) => a.localeCompare(b)).join('::');
}

function filterProfanity(text) {
  if (!text || typeof text !== 'string') return { text, filtered: false };
  const store = getDb();
  let result = text;
  let filtered = false;
  for (const word of store.blockedWords) {
    if (!word) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    if (regex.test(result)) {
      filtered = true;
      result = result.replace(regex, (m) => '*'.repeat(m.length));
    }
  }
  return { text: result, filtered };
}

const COMMON_WEAK_PASSWORDS = new Set([
  'qwerty', 'qwerty1', 'qwerty123', 'qwertyui', 'qwertyuiop',
  'password', 'password1', 'password123', 'passw0rd', 'pass1234',
  '123456', '1234567', '12345678', '123456789', '1234567890',
  'abc123', 'abc12345', 'abcdef12', 'letmein', 'welcome', 'welcome1',
  'admin', 'admin123', 'iloveyou', 'monkey', 'dragon', 'sunshine',
  'master', 'shadow', 'football', 'baseball', 'test1234', 'india123',
]);

function validatePassword(password, username = '') {
  const pw = String(password || '');
  if (!pw || pw.length < 8) return 'Password must be at least 8 characters long.';
  const lower = pw.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, '');
  if (COMMON_WEAK_PASSWORDS.has(lower) || COMMON_WEAK_PASSWORDS.has(compact)) {
    return 'This password is too common. Please choose a stronger password.';
  }
  const userLower = String(username || '').trim().toLowerCase();
  if (userLower.length >= 3 && lower.includes(userLower)) {
    return 'Password must not contain your username.';
  }
  if (!/[A-Z]/.test(pw)) return 'Password must include at least one uppercase letter (A–Z).';
  if (!/[a-z]/.test(pw)) return 'Password must include at least one lowercase letter (a–z).';
  if (!/[0-9]/.test(pw)) return 'Password must include at least one number (0–9).';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'Password must include at least one special character (e.g. !@#$%).';
  return null;
}

module.exports = {
  getDb,
  saveDb,
  hashPassword,
  verifyPassword,
  validatePassword,
  generateOtp,
  generateResetToken,
  hashOtp,
  verifyOtpHash,
  parseUserAgent,
  extractIp,
  signToken,
  verifyToken,
  addAuditLog,
  sanitizeUser,
  getDmKey,
  filterProfanity,
};
