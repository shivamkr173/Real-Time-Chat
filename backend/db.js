const mongoose = require('mongoose');
const store = require('./store');

let mongoConnected = false;

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, index: true },
  passwordHash: { type: String, required: true },
  salt: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  banned: { type: Boolean, default: false },
  bio: { type: String, default: '' },
  statusText: { type: String, default: 'Available' },
  publicKey: { type: mongoose.Schema.Types.Mixed, default: null },
  friends: { type: [String], default: [] },
  incomingRequests: { type: [String], default: [] },
  outgoingRequests: { type: [String], default: [] },
  createdAt: { type: Number, default: () => Date.now() },
  lastSeen: { type: Number, default: () => Date.now() },
});

const roomSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  isPrivate: { type: Boolean, default: false },
  createdBy: { type: String, default: 'system' },
});

const roomMessageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  room: { type: String, required: true, index: true },
  sender: { type: String, required: true },
  text: { type: String, default: '' },
  encrypted: { type: Boolean, default: false },
  ciphertext: { type: String, default: null },
  iv: { type: String, default: null },
  file: { type: String, default: null },
  fileCiphertext: { type: String, default: null },
  fileIv: { type: String, default: null },
  fileName: { type: String, default: null },
  fileType: { type: String, default: null },
  fileSize: { type: Number, default: null },
  isVoice: { type: Boolean, default: false },
  filtered: { type: Boolean, default: false },
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const dmMessageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  dmKey: { type: String, required: true, index: true },
  sender: { type: String, required: true },
  recipient: { type: String, required: true },
  encrypted: { type: Boolean, default: true },
  ciphertext: { type: String, default: '' },
  iv: { type: String, default: '' },
  senderPubKey: { type: mongoose.Schema.Types.Mixed, default: null },
  recipientPubKey: { type: mongoose.Schema.Types.Mixed, default: null },
  fileCiphertext: { type: String, default: null },
  fileIv: { type: String, default: null },
  fileName: { type: String, default: null },
  fileType: { type: String, default: null },
  fileSize: { type: Number, default: null },
  isVoice: { type: Boolean, default: false },
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed },
});

const auditLogSchema = new mongoose.Schema({
  id: { type: String, required: true },
  action: String,
  actor: String,
  target: String,
  details: String,
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const UserModel = mongoose.model('User', userSchema);
const RoomModel = mongoose.model('Room', roomSchema);
const RoomMessageModel = mongoose.model('RoomMessage', roomMessageSchema);
const DmMessageModel = mongoose.model('DmMessage', dmMessageSchema);
const SettingModel = mongoose.model('Setting', settingSchema);
const AuditLogModel = mongoose.model('AuditLog', auditLogSchema);

function normalizeMongoUri(raw) {
  const m = (raw || '').trim().match(/^(mongodb(?:\+srv)?:\/\/)([^:]+):(.*)@([^@\/]+)(\/.*)?$/);
  if (!m) return (raw || '').trim();
  const [, proto, user, pass, host, rest = ''] = m;
  let decodedUser = user;
  let decodedPass = pass;
  try { decodedUser = decodeURIComponent(user); } catch {}
  try { decodedPass = decodeURIComponent(pass); } catch {}
  return `${proto}${encodeURIComponent(decodedUser)}:${encodeURIComponent(decodedPass)}@${host}${rest}`;
}

async function initDb() {
  const rawUri = process.env.KRCC_ATLAS_URI || process.env.KRCC_MONGODB_URI || process.env.MONGODB_URI;
  if (!rawUri) {
    console.log('ℹ️  MONGODB_URI not set — using local JSON store fallback.');
    store.getDb();
    return false;
  }
  const uri = normalizeMongoUri(rawUri);

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    mongoConnected = true;
    console.log('✅ Connected to MongoDB Atlas');

    // Seed default admin if missing
    const adminExists = await UserModel.findOne({ username: 'admin' }).lean();
    if (!adminExists) {
      const { salt, hash } = store.hashPassword('admin123');
      await UserModel.create({
        username: 'admin',
        passwordHash: hash,
        salt,
        role: 'admin',
        banned: false,
        bio: 'KRCC Administrator',
        statusText: 'Online',
      });
    }

    // Seed default rooms
    const roomCount = await RoomModel.countDocuments();
    if (roomCount === 0) {
      await RoomModel.insertMany([
        { name: 'general', isPrivate: false, createdBy: 'system' },
        { name: 'dev-talk', isPrivate: false, createdBy: 'system' },
        { name: 'design', isPrivate: false, createdBy: 'system' },
        { name: 'gaming', isPrivate: false, createdBy: 'system' },
        { name: 'random', isPrivate: false, createdBy: 'system' },
      ]);
    }

    // Seed default blockedWords
    const bw = await SettingModel.findOne({ key: 'blockedWords' }).lean();
    if (!bw) {
      await SettingModel.create({ key: 'blockedWords', value: ['badword', 'spamlink', 'scam'] });
    }
    return true;
  } catch (err) {
    console.error('❌ MongoDB Atlas connection failed, using local fallback:', err.message);
    mongoConnected = false;
    store.getDb();
    return false;
  }
}

function isMongoConnected() {
  return mongoConnected;
}

async function findUserCI(username) {
  const clean = (username || '').trim();
  if (!clean) return null;
  if (mongoConnected) {
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return UserModel.findOne({ username: new RegExp(`^${escaped}$`, 'i') }).lean();
  }
  const db = store.getDb();
  const key = Object.keys(db.users).find((u) => u.toLowerCase() === clean.toLowerCase());
  return key ? db.users[key] : null;
}

async function findUser(username) {
  if (!username) return null;
  if (mongoConnected) {
    return UserModel.findOne({ username }).lean();
  }
  return store.getDb().users[username] || null;
}

async function createUser(userObj) {
  if (mongoConnected) {
    const doc = await UserModel.create(userObj);
    return doc.toObject();
  }
  const db = store.getDb();
  db.users[userObj.username] = userObj;
  store.saveDb();
  return userObj;
}

async function updateUser(username, patch) {
  if (mongoConnected) {
    return UserModel.findOneAndUpdate({ username }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  if (!db.users[username]) return null;
  Object.assign(db.users[username], patch);
  store.saveDb();
  return db.users[username];
}

async function listUsers() {
  if (mongoConnected) {
    return UserModel.find({}).lean();
  }
  return Object.values(store.getDb().users);
}

async function deleteUser(username) {
  if (mongoConnected) {
    await UserModel.deleteOne({ username });
    await UserModel.updateMany(
      {},
      { $pull: { friends: username, incomingRequests: username, outgoingRequests: username } }
    );
    return;
  }
  const db = store.getDb();
  delete db.users[username];
  for (const u of Object.values(db.users)) {
    u.friends = (u.friends || []).filter((f) => f !== username);
    u.incomingRequests = (u.incomingRequests || []).filter((f) => f !== username);
    u.outgoingRequests = (u.outgoingRequests || []).filter((f) => f !== username);
  }
  store.saveDb();
}

async function listRooms() {
  if (mongoConnected) {
    return RoomModel.find({}).lean();
  }
  return store.getDb().rooms;
}

async function ensureRoom(name, isPrivate = false, createdBy = 'system') {
  if (mongoConnected) {
    const existing = await RoomModel.findOne({ name }).lean();
    if (!existing) {
      await RoomModel.create({ name, isPrivate, createdBy });
    }
    return RoomModel.find({}).lean();
  }
  const db = store.getDb();
  if (!db.rooms.find((r) => r.name === name)) {
    db.rooms.push({ name, isPrivate, createdBy });
    store.saveDb();
  }
  return db.rooms;
}

async function deleteRoom(name) {
  if (mongoConnected) {
    await RoomModel.deleteOne({ name });
    await RoomMessageModel.deleteMany({ room: name });
    return RoomModel.find({}).lean();
  }
  const db = store.getDb();
  db.rooms = db.rooms.filter((r) => r.name !== name);
  delete db.roomHistory[name];
  store.saveDb();
  return db.rooms;
}

async function getRoomHistory(room, limit = 60) {
  if (mongoConnected) {
    const docs = await RoomMessageModel.find({ room }).sort({ timestamp: -1 }).limit(limit).lean();
    return docs.reverse();
  }
  const db = store.getDb();
  return (db.roomHistory[room] || []).slice(-limit);
}

async function pushRoomMessage(msg) {
  if (mongoConnected) {
    await RoomMessageModel.create(msg);
    return;
  }
  const db = store.getDb();
  if (!db.roomHistory[msg.room]) db.roomHistory[msg.room] = [];
  db.roomHistory[msg.room].push(msg);
  if (db.roomHistory[msg.room].length > 100) {
    db.roomHistory[msg.room] = db.roomHistory[msg.room].slice(-100);
  }
  store.saveDb();
}

async function getDmHistory(userA, userB, limit = 100) {
  const dmKey = store.getDmKey(userA, userB);
  if (mongoConnected) {
    const docs = await DmMessageModel.find({ dmKey }).sort({ timestamp: -1 }).limit(limit).lean();
    return docs.reverse();
  }
  const db = store.getDb();
  return (db.dmHistory[dmKey] || []).slice(-limit);
}

async function pushDmMessage(msg) {
  const dmKey = store.getDmKey(msg.sender, msg.recipient);
  if (mongoConnected) {
    await DmMessageModel.create({ ...msg, dmKey });
    return;
  }
  const db = store.getDb();
  if (!db.dmHistory[dmKey]) db.dmHistory[dmKey] = [];
  db.dmHistory[dmKey].push(msg);
  if (db.dmHistory[dmKey].length > 150) {
    db.dmHistory[dmKey] = db.dmHistory[dmKey].slice(-150);
  }
  store.saveDb();
}

async function getBlockedWords() {
  if (mongoConnected) {
    const doc = await SettingModel.findOne({ key: 'blockedWords' }).lean();
    return doc?.value || [];
  }
  return store.getDb().blockedWords || [];
}

async function setBlockedWords(words) {
  if (mongoConnected) {
    await SettingModel.findOneAndUpdate(
      { key: 'blockedWords' },
      { $set: { value: words } },
      { upsert: true }
    );
    return words;
  }
  const db = store.getDb();
  db.blockedWords = words;
  store.saveDb();
  return words;
}

async function filterProfanityAsync(text) {
  if (!text || typeof text !== 'string') return { text, filtered: false };
  const words = await getBlockedWords();
  let result = text;
  let filtered = false;
  for (const word of words) {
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

async function addAuditLog(action, actor, target, details) {
  const entry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    actor,
    target,
    details,
    timestamp: Date.now(),
  };
  if (mongoConnected) {
    await AuditLogModel.create(entry);
    return;
  }
  store.addAuditLog(action, actor, target, details);
}

async function getAuditLogs(limit = 100) {
  if (mongoConnected) {
    return AuditLogModel.find({}).sort({ timestamp: -1 }).limit(limit).lean();
  }
  return (store.getDb().auditLogs || []).slice(0, limit);
}

async function getMessageCounts() {
  if (mongoConnected) {
    const [roomCount, dmCount] = await Promise.all([
      RoomMessageModel.countDocuments(),
      DmMessageModel.countDocuments(),
    ]);
    return { totalRoomMessages: roomCount, totalEncryptedDms: dmCount };
  }
  const db = store.getDb();
  const totalRoomMessages = Object.values(db.roomHistory).reduce((a, b) => a + b.length, 0);
  const totalEncryptedDms = Object.values(db.dmHistory).reduce((a, b) => a + b.length, 0);
  return { totalRoomMessages, totalEncryptedDms };
}

async function getRoomMessageCountsMap() {
  if (mongoConnected) {
    const agg = await RoomMessageModel.aggregate([{ $group: { _id: '$room', count: { $sum: 1 } } }]);
    const map = {};
    for (const row of agg) map[row._id] = row.count;
    return map;
  }
  const db = store.getDb();
  const map = {};
  for (const [k, v] of Object.entries(db.roomHistory)) map[k] = v.length;
  return map;
}

module.exports = {
  initDb,
  isMongoConnected,
  findUserCI,
  findUser,
  createUser,
  updateUser,
  listUsers,
  deleteUser,
  listRooms,
  ensureRoom,
  deleteRoom,
  getRoomHistory,
  pushRoomMessage,
  getDmHistory,
  pushDmMessage,
  getBlockedWords,
  setBlockedWords,
  filterProfanityAsync,
  addAuditLog,
  getAuditLogs,
  getMessageCounts,
  getRoomMessageCountsMap,
};
