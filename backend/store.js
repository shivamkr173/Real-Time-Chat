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

function createAdminUser() {
  const adminCreds = hashPassword('admin123');
  return {
    username: 'admin',
    name: 'KRCC Administrator',
    email: 'admin@krcc.app',
    dob: '2000-01-01',
    gender: 'Prefer not to say',
    emailVerified: true,
    passwordHash: adminCreds.hash,
    salt: adminCreds.salt,
    role: 'admin',
    banned: false,
    bio: 'Official KRCC Chat Administrator',
    statusText: 'Online',
    avatarUrl: null,
    publicKey: null,
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    createdAt: Date.now(),
    lastSeen: Date.now(),
  };
}

function createInitialDb() {
  return {
    users: {
      admin: createAdminUser(),
    },
    rooms: [...DEFAULT_ROOMS],
    blockedWords: [...DEFAULT_BLOCKED_WORDS],
    dmHistory: {},
    roomHistory: {},
    posts: [],
    auditLogs: [
      {
        id: `log-${Date.now()}`,
        action: 'SYSTEM_INIT',
        actor: 'system',
        target: 'database',
        details: 'Initialized KRCC store with default admin account',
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
      if (!db.auditLogs) db.auditLogs = [];
      if (!db.users.admin) {
        db.users.admin = createAdminUser();
      } else if (db.users.admin.emailVerified === undefined) {
        db.users.admin.emailVerified = true;
      }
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

function sanitizeUser(user, { includeEmail = true } = {}) {
  if (!user) return null;
  return {
    username: user.username,
    name: user.name || user.username,
    ...(includeEmail ? { email: user.email || '' } : {}),
    dob: user.dob || '',
    gender: user.gender || 'Prefer not to say',
    emailVerified: user.emailVerified !== false,
    role: user.role,
    banned: user.banned,
    bio: user.bio || '',
    statusText: user.statusText || 'Available',
    avatarUrl: user.avatarUrl || null,
    publicKey: user.publicKey || null,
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

module.exports = {
  getDb,
  saveDb,
  hashPassword,
  verifyPassword,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  signToken,
  verifyToken,
  addAuditLog,
  sanitizeUser,
  getDmKey,
  filterProfanity,
};
