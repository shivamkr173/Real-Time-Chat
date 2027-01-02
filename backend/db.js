const mongoose = require('mongoose');
const store = require('./store');

let mongoConnected = false;

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, index: true },
  name: { type: String, default: '' },
  email: { type: String, default: '', index: true },
  dob: { type: String, default: '' },
  gender: { type: String, default: 'Prefer not to say' },
  emailVerified: { type: Boolean, default: false },
  authProvider: { type: String, default: 'local' },
  googleSub: { type: String, default: null, index: true },
  profileCompleted: { type: Boolean, default: true },
  verificationOtpHash: { type: String, default: null },
  verificationOtpExpiry: { type: Number, default: null },
  resetOtpHash: { type: String, default: null },
  resetOtpExpiry: { type: Number, default: null },
  resetTokenHash: { type: String, default: null },
  resetTokenExpiry: { type: Number, default: null },
  emailPrefs: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({ security: true, friends: true, messages: true, profile: true }),
  },
  notifPrefs: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({ friends: true, messages: true, posts: true, logins: true }),
  },
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorOtpHash: { type: String, default: null },
  twoFactorOtpExpiry: { type: Number, default: null },
  twoFactorOtpPurpose: { type: String, default: null },
  twoFactorBackupHashes: { type: [String], default: [] },
  twoFactorChallengeHash: { type: String, default: null },
  twoFactorChallengeExpiry: { type: Number, default: null },
  savedPosts: { type: [String], default: [] },
  isPrivateAccount: { type: Boolean, default: false },
  accountMode: { type: String, enum: ['public', 'personal', 'private'], default: 'public' },
  closeFriends: { type: [String], default: [] },
  blockedUsers: { type: [String], default: [] },
  hiddenWords: { type: [String], default: [] },
  messagePrivacy: { type: String, enum: ['everyone', 'friends'], default: 'everyone' },
  passwordHash: { type: String, required: true },
  salt: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  banned: { type: Boolean, default: false },
  bio: { type: String, default: '' },
  statusText: { type: String, default: 'Available' },
  avatarUrl: { type: String, default: null },
  publicKey: { type: mongoose.Schema.Types.Mixed, default: null },
  e2eeKeyVault: { type: mongoose.Schema.Types.Mixed, default: null },
  e2eeKeyHistory: { type: mongoose.Schema.Types.Mixed, default: () => [] },
  friends: { type: [String], default: [] },
  incomingRequests: { type: [String], default: [] },
  outgoingRequests: { type: [String], default: [] },
  searchHistory: { type: mongoose.Schema.Types.Mixed, default: () => [] },
  pushSubscriptions: { type: mongoose.Schema.Types.Mixed, default: () => [] },
  createdAt: { type: Number, default: () => Date.now() },
  lastSeen: { type: Number, default: () => Date.now() },
});

const sessionSchema = new mongoose.Schema({
  sid: { type: String, required: true, unique: true, index: true },
  username: { type: String, required: true, index: true },
  device: { type: String, default: 'Browser' },
  ip: { type: String, default: 'unknown' },
  createdAt: { type: Number, default: () => Date.now() },
  lastActiveAt: { type: Number, default: () => Date.now() },
  revoked: { type: Boolean, default: false, index: true },
});

const roomSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  isPrivate: { type: Boolean, default: false },
  isAnnouncement: { type: Boolean, default: false },
  disappearingSec: { type: Number, default: 0 },
  createdBy: { type: String, default: 'system' },
  joinCode: { type: String, default: null, index: true },
  approvedMembers: { type: [String], default: [] },
  pendingMembers: { type: mongoose.Schema.Types.Mixed, default: () => [] },
});

const roomMessageSchema = new mongoose.Schema({
  id: { type: String, required: true, index: true },
  room: { type: String, required: true, index: true },
  sender: { type: String, required: true },
  text: { type: String, default: '' },
  encrypted: { type: Boolean, default: false },
  ciphertext: { type: String, default: null },
  iv: { type: String, default: null },
  file: { type: String, default: null },
  fileObjectKey: { type: String, default: null },
  fileCiphertext: { type: String, default: null },
  fileIv: { type: String, default: null },
  fileName: { type: String, default: null },
  fileType: { type: String, default: null },
  fileSize: { type: Number, default: null },
  isVoice: { type: Boolean, default: false },
  viewOnce: { type: Boolean, default: false },
  viewedBy: { type: [String], default: [] },
  reactions: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  expiresAt: { type: Number, default: null, index: true },
  filtered: { type: Boolean, default: false },
  replyTo: { type: mongoose.Schema.Types.Mixed, default: null },
  forwarded: { type: Boolean, default: false },
  edited: { type: Boolean, default: false },
  editedAt: { type: Number, default: null },
  deletedForAll: { type: Boolean, default: false },
  deletedAt: { type: Number, default: null },
  deletedFor: { type: [String], default: [] },
  starredBy: { type: [String], default: [] },
  pinned: { type: Boolean, default: false },
  pinnedBy: { type: String, default: null },
  pinnedAt: { type: Number, default: null },
  readBy: { type: [String], default: [] },
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const dmMessageSchema = new mongoose.Schema({
  id: { type: String, required: true, index: true },
  dmKey: { type: String, required: true, index: true },
  sender: { type: String, required: true },
  recipient: { type: String, required: true },
  encrypted: { type: Boolean, default: true },
  ciphertext: { type: String, default: '' },
  iv: { type: String, default: '' },
  senderPubKey: { type: mongoose.Schema.Types.Mixed, default: null },
  recipientPubKey: { type: mongoose.Schema.Types.Mixed, default: null },
  fileObjectKey: { type: String, default: null },
  fileCiphertext: { type: String, default: null },
  fileIv: { type: String, default: null },
  fileName: { type: String, default: null },
  fileType: { type: String, default: null },
  fileSize: { type: Number, default: null },
  isVoice: { type: Boolean, default: false },
  viewOnce: { type: Boolean, default: false },
  viewedBy: { type: [String], default: [] },
  reactions: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  expiresAt: { type: Number, default: null, index: true },
  replyTo: { type: mongoose.Schema.Types.Mixed, default: null },
  forwarded: { type: Boolean, default: false },
  edited: { type: Boolean, default: false },
  editedAt: { type: Number, default: null },
  deletedForAll: { type: Boolean, default: false },
  deletedAt: { type: Number, default: null },
  deletedFor: { type: [String], default: [] },
  starredBy: { type: [String], default: [] },
  pinned: { type: Boolean, default: false },
  pinnedBy: { type: String, default: null },
  pinnedAt: { type: Number, default: null },
  readBy: { type: [String], default: [] },
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const callLogSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  callType: { type: String, enum: ['audio', 'video'], default: 'audio' },
  host: { type: String, required: true, index: true },
  allParticipants: { type: [String], default: [], index: true },
  joinedParticipants: { type: [String], default: [] },
  declinedBy: { type: [String], default: [] },
  status: { type: String, default: 'completed' }, // completed | missed | declined | no_answer
  startedAt: { type: Number, default: () => Date.now(), index: true },
  connectedAt: { type: Number, default: null },
  endedAt: { type: Number, default: () => Date.now() },
  durationSec: { type: Number, default: 0 },
  hiddenFor: { type: [String], default: [] },
});

const postSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  author: { type: String, required: true, index: true },
  authorName: { type: String, default: '' },
  text: { type: String, default: '' },
  image: { type: String, default: null },
  highlighted: { type: Boolean, default: false, index: true },
  archived: { type: Boolean, default: false, index: true },
  likes: { type: [String], default: [] },
  reactions: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  comments: { type: mongoose.Schema.Types.Mixed, default: () => [] },
  createdAt: { type: Number, default: () => Date.now(), index: true },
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

const notificationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  recipient: { type: String, required: true, index: true },
  type: { type: String, required: true }, // react | comment | friend_request | friend_accept | login | capsule
  actor: { type: String, default: '' },
  actorName: { type: String, default: '' },
  message: { type: String, default: '' },
  postId: { type: String, default: null },
  targetId: { type: String, default: null },
  reactionType: { type: String, default: null },
  read: { type: Boolean, default: false, index: true },
  createdAt: { type: Number, default: () => Date.now(), index: true },
});

const capsuleSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  mode: { type: String, enum: ['timelock', 'pact'], required: true },
  title: { type: String, default: 'Sealed Capsule' },
  prompt: { type: String, default: '' },
  creator: { type: String, required: true, index: true },
  recipient: { type: String, required: true, index: true },
  creatorMessage: { type: String, required: true },
  creatorSealHash: { type: String, required: true },
  creatorNonce: { type: String, default: '' },
  recipientMessage: { type: String, default: null },
  recipientSealHash: { type: String, default: null },
  recipientNonce: { type: String, default: null },
  recipientSubmittedAt: { type: Number, default: null },
  unlockAt: { type: Number, default: null, index: true },
  unlockedAt: { type: Number, default: null },
  createdAt: { type: Number, default: () => Date.now(), index: true },
});

const groupSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  createdBy: { type: String, required: true },
  members: { type: [String], default: [], index: true },
  avatarUrl: { type: String, default: null },
  createdAt: { type: Number, default: () => Date.now() },
  lastMessageAt: { type: Number, default: () => Date.now(), index: true },
});

const groupMessageSchema = new mongoose.Schema({
  id: { type: String, required: true, index: true },
  groupId: { type: String, required: true, index: true },
  sender: { type: String, required: true },
  text: { type: String, default: '' },
  file: { type: String, default: null },
  fileName: { type: String, default: null },
  fileType: { type: String, default: null },
  fileSize: { type: Number, default: null },
  isVoice: { type: Boolean, default: false },
  timestamp: { type: Number, default: () => Date.now(), index: true },
});

const reportSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  reporter: { type: String, required: true, index: true },
  targetType: { type: String, enum: ['user', 'message', 'post'], required: true },
  targetId: { type: String, required: true },
  targetUsername: { type: String, default: '' },
  reason: { type: String, required: true },
  details: { type: String, default: '' },
  snapshot: { type: String, default: '' },
  status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open', index: true },
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Number, default: null },
  createdAt: { type: Number, default: () => Date.now(), index: true },
});

const scheduledSessionSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  host: { type: String, required: true, index: true },
  guest: { type: String, default: null, index: true },
  isPublic: { type: Boolean, default: false },
  startsAt: { type: Number, required: true, index: true },
  durationMin: { type: Number, default: 30 },
  priceInr: { type: Number, default: 0 },
  currency: { type: String, default: 'INR' },
  joinCode: { type: String, required: true, unique: true, index: true },
  roomName: { type: String, default: null },
  status: { type: String, enum: ['scheduled', 'live', 'completed', 'cancelled'], default: 'scheduled', index: true },
  paymentRequired: { type: Boolean, default: false },
  paymentStatus: { type: String, enum: ['free', 'pending', 'paid'], default: 'free' },
  razorpayOrderId: { type: String, default: null },
  razorpayPaymentId: { type: String, default: null },
  paidBy: { type: String, default: null },
  paidAt: { type: Number, default: null },
  createdAt: { type: Number, default: () => Date.now() },
});

const UserModel = mongoose.model('User', userSchema);
const SessionModel = mongoose.model('Session', sessionSchema);
const RoomModel = mongoose.model('Room', roomSchema);
const RoomMessageModel = mongoose.model('RoomMessage', roomMessageSchema);
const DmMessageModel = mongoose.model('DmMessage', dmMessageSchema);
const CallLogModel = mongoose.model('CallLog', callLogSchema);
const PostModel = mongoose.model('Post', postSchema);
const SettingModel = mongoose.model('Setting', settingSchema);
const AuditLogModel = mongoose.model('AuditLog', auditLogSchema);
const NotificationModel = mongoose.model('Notification', notificationSchema);
const CapsuleModel = mongoose.model('Capsule', capsuleSchema);
const GroupModel = mongoose.model('Group', groupSchema);
const GroupMessageModel = mongoose.model('GroupMessage', groupMessageSchema);
const ReportModel = mongoose.model('Report', reportSchema);
const ScheduledSessionModel = mongoose.model('ScheduledSession', scheduledSessionSchema);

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
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 5,
      minPoolSize: 1,
    });
    mongoConnected = true;
    console.log('✅ Connected to MongoDB Atlas');

    // Admin role is strictly controlled from MongoDB Atlas (users collection -> role: "admin").
    // No default hardcoded admin account is auto-created.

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

async function findUserByEmail(email) {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return null;
  if (mongoConnected) {
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return UserModel.findOne({ email: new RegExp(`^${escaped}$`, 'i') }).lean();
  }
  const db = store.getDb();
  return Object.values(db.users).find((u) => (u.email || '').toLowerCase() === clean) || null;
}

async function findUserByIdentifier(identifier) {
  const clean = (identifier || '').trim();
  if (!clean) return null;
  if (clean.includes('@')) {
    return (await findUserByEmail(clean)) || (await findUserCI(clean));
  }
  return (await findUserCI(clean)) || (await findUserByEmail(clean));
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

async function renameUser(oldUsername, newUsername, patch = {}) {
  if (oldUsername === newUsername) {
    return updateUser(oldUsername, patch);
  }
  if (mongoConnected) {
    const existing = await UserModel.findOne({ username: oldUsername }).lean();
    if (!existing) return null;
    await UserModel.updateOne({ username: oldUsername }, { $set: { ...patch, username: newUsername } });
    await SessionModel.updateMany({ username: oldUsername }, { $set: { username: newUsername } });
    return UserModel.findOne({ username: newUsername }).lean();
  }
  const db = store.getDb();
  const existing = db.users[oldUsername];
  if (!existing) return null;
  delete db.users[oldUsername];
  const updated = { ...existing, ...patch, username: newUsername };
  db.users[newUsername] = updated;
  for (const s of db.sessions || []) {
    if (s.username === oldUsername) s.username = newUsername;
  }
  store.saveDb();
  return updated;
}

const LIST_USERS_DEFAULT_PROJECTION = '-passwordHash -salt -emailOtpHash -resetTokenHash -twoFaOtpHash -twoFaBackupCodes -e2eeKeyVault -pushSubscriptions';

async function listUsers(projection = LIST_USERS_DEFAULT_PROJECTION) {
  if (mongoConnected) {
    return UserModel.find({}).select(projection).lean();
  }
  return Object.values(store.getDb().users);
}

async function findUsersByUsernames(usernames = [], projection = 'username name avatarUrl publicKey statusText bio') {
  const unique = [...new Set((usernames || []).filter(Boolean))];
  if (!unique.length) return [];
  if (mongoConnected) {
    return UserModel.find({ username: { $in: unique } }).select(projection).lean();
  }
  const usersMap = store.getDb().users || {};
  return unique.map((u) => usersMap[u]).filter(Boolean);
}

async function deleteUser(username) {
  if (mongoConnected) {
    await UserModel.deleteOne({ username });
    await PostModel.deleteMany({ author: username });
    await UserModel.updateMany(
      {},
      { $pull: { friends: username, incomingRequests: username, outgoingRequests: username } }
    );
    return;
  }
  const db = store.getDb();
  delete db.users[username];
  db.posts = (db.posts || []).filter((p) => p.author !== username);
  for (const u of Object.values(db.users)) {
    u.friends = (u.friends || []).filter((f) => f !== username);
    u.incomingRequests = (u.incomingRequests || []).filter((f) => f !== username);
    u.outgoingRequests = (u.outgoingRequests || []).filter((f) => f !== username);
  }
  store.saveDb();
}

// ─── Posts & Highlights ───
async function createPost(postObj) {
  if (mongoConnected) {
    const doc = await PostModel.create(postObj);
    return doc.toObject();
  }
  const db = store.getDb();
  if (!db.posts) db.posts = [];
  db.posts.unshift(postObj);
  store.saveDb();
  return postObj;
}

async function getPostById(id) {
  if (mongoConnected) {
    return PostModel.findOne({ id }).lean();
  }
  const db = store.getDb();
  return (db.posts || []).find((p) => p.id === id) || null;
}

async function listPosts({ author, authors, highlightedOnly, ids, archivedOnly = false, includeArchived = false, limit = 100, projection = null } = {}) {
  if (mongoConnected) {
    const query = {};
    if (author) query.author = author;
    if (Array.isArray(authors)) query.author = { $in: authors };
    if (Array.isArray(ids)) query.id = { $in: ids };
    if (highlightedOnly) query.highlighted = true;
    if (archivedOnly) query.archived = true;
    else if (!includeArchived) query.archived = { $ne: true };
    const q = PostModel.find(query).sort({ highlighted: -1, createdAt: -1 }).limit(limit);
    if (projection) q.select(projection);
    return q.lean();
  }
  let list = [...(store.getDb().posts || [])];
  if (author) list = list.filter((p) => p.author === author);
  if (Array.isArray(authors)) list = list.filter((p) => authors.includes(p.author));
  if (Array.isArray(ids)) list = list.filter((p) => ids.includes(p.id));
  if (highlightedOnly) list = list.filter((p) => p.highlighted);
  if (archivedOnly) list = list.filter((p) => Boolean(p.archived));
  else if (!includeArchived) list = list.filter((p) => !p.archived);
  list.sort((a, b) => (Number(b.highlighted) - Number(a.highlighted)) || (b.createdAt - a.createdAt));
  return list.slice(0, limit);
}

async function updatePost(id, patch) {
  if (mongoConnected) {
    return PostModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const post = (db.posts || []).find((p) => p.id === id);
  if (!post) return null;
  Object.assign(post, patch);
  store.saveDb();
  return post;
}

async function deletePost(id) {
  if (mongoConnected) {
    await PostModel.deleteOne({ id });
    return;
  }
  const db = store.getDb();
  db.posts = (db.posts || []).filter((p) => p.id !== id);
  store.saveDb();
}

async function listRooms() {
  if (mongoConnected) {
    return RoomModel.find({}).lean();
  }
  return store.getDb().rooms;
}

async function getRoom(name) {
  if (mongoConnected) {
    return RoomModel.findOne({ name }).lean();
  }
  return (store.getDb().rooms || []).find((r) => r.name === name) || null;
}

async function getRoomByJoinCode(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  if (mongoConnected) {
    return RoomModel.findOne({ isPrivate: true, joinCode: clean }).lean();
  }
  return (store.getDb().rooms || []).find((r) => r.isPrivate && String(r.joinCode || '').toUpperCase() === clean) || null;
}

async function updateRoom(name, patch) {
  if (mongoConnected) {
    return RoomModel.findOneAndUpdate({ name }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const room = (db.rooms || []).find((r) => r.name === name);
  if (!room) return null;
  Object.assign(room, patch);
  store.saveDb();
  return room;
}

async function ensureRoom(name, isPrivate = false, createdBy = 'system', joinCode = null) {
  if (mongoConnected) {
    const existing = await RoomModel.findOne({ name }).lean();
    if (!existing) {
      await RoomModel.create({
        name,
        isPrivate,
        createdBy,
        joinCode: isPrivate ? (joinCode || null) : null,
        approvedMembers: isPrivate && createdBy && createdBy !== 'system' ? [createdBy] : [],
        pendingMembers: [],
      });
    }
    return RoomModel.find({}).lean();
  }
  const db = store.getDb();
  if (!db.rooms.find((r) => r.name === name)) {
    db.rooms.push({
      name,
      isPrivate,
      createdBy,
      joinCode: isPrivate ? (joinCode || null) : null,
      approvedMembers: isPrivate && createdBy && createdBy !== 'system' ? [createdBy] : [],
      pendingMembers: [],
    });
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

async function getRoomHistory(room, limit = 150) {
  const now = Date.now();
  if (mongoConnected) {
    const docs = await RoomMessageModel.find({
      room,
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    }).sort({ timestamp: -1 }).limit(limit).lean();
    return docs.reverse();
  }
  const db = store.getDb();
  return (db.roomHistory[room] || []).filter((m) => !m.expiresAt || m.expiresAt > now).slice(-limit);
}

async function pushRoomMessage(msg) {
  if (mongoConnected) {
    await RoomMessageModel.create(msg);
    return;
  }
  const db = store.getDb();
  if (!db.roomHistory[msg.room]) db.roomHistory[msg.room] = [];
  db.roomHistory[msg.room].push(msg);
  if (db.roomHistory[msg.room].length > 500) {
    db.roomHistory[msg.room] = db.roomHistory[msg.room].slice(-500);
  }
  store.saveDb();
}

// Permanent friend DM history: never deleted on logout/login (high default limit + optional before cursor)
async function getDmHistory(userA, userB, limit = 500, before = null) {
  const dmKey = store.getDmKey(userA, userB);
  const safeLimit = Math.max(1, Math.min(Number(limit) || 500, 2000));
  const now = Date.now();
  if (mongoConnected) {
    const query = {
      dmKey,
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    };
    if (before && Number.isFinite(Number(before))) {
      query.timestamp = { $lt: Number(before) };
    }
    const docs = await DmMessageModel.find(query).sort({ timestamp: -1 }).limit(safeLimit).lean();
    return docs.reverse();
  }
  const db = store.getDb();
  let list = (db.dmHistory[dmKey] || []).filter((m) => !m.expiresAt || m.expiresAt > now);
  if (before && Number.isFinite(Number(before))) {
    list = list.filter((m) => m.timestamp < Number(before));
  }
  return list.slice(-safeLimit);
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
  // Keep up to 5000 messages in JSON fallback (unlimited in MongoDB Atlas)
  if (db.dmHistory[dmKey].length > 5000) {
    db.dmHistory[dmKey] = db.dmHistory[dmKey].slice(-5000);
  }
  store.saveDb();
}

// Returns DM conversation threads for a user, sorted newest message first
async function listDmThreadsForUser(username) {
  if (mongoConnected) {
    const docs = await DmMessageModel.aggregate([
      {
        $match: {
          $or: [{ sender: username }, { recipient: username }],
          deletedFor: { $ne: username },
        },
      },
      { $sort: { timestamp: -1 } },
      {
        $group: {
          _id: '$dmKey',
          lastMsg: { $first: '$$ROOT' },
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$recipient', username] },
                    { $not: [{ $in: [username, { $ifNull: ['$readBy', []] }] }] },
                    { $ne: ['$deletedForAll', true] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      { $sort: { 'lastMsg.timestamp': -1 } },
      { $limit: 100 },
    ]);
    return docs.map((d) => {
      const m = d.lastMsg || {};
      const peer = m.sender === username ? m.recipient : m.sender;
      return {
        peer,
        lastTimestamp: m.timestamp || 0,
        lastSender: m.sender || '',
        lastIsVoice: Boolean(m.isVoice),
        lastFileName: m.fileName || null,
        lastFileType: m.fileType || null,
        lastDeletedForAll: Boolean(m.deletedForAll),
        unreadCount: d.unreadCount || 0,
      };
    });
  }

  const db = store.getDb();
  const threads = [];
  for (const list of Object.values(db.dmHistory || {})) {
    if (!Array.isArray(list) || !list.length) continue;
    const mine = list.filter(
      (m) => (m.sender === username || m.recipient === username) && !(m.deletedFor || []).includes(username)
    );
    if (!mine.length) continue;
    const last = mine[mine.length - 1];
    const peer = last.sender === username ? last.recipient : last.sender;
    const unreadCount = mine.filter(
      (m) => m.recipient === username && !(m.readBy || []).includes(username) && !m.deletedForAll
    ).length;
    threads.push({
      peer,
      lastTimestamp: last.timestamp || 0,
      lastSender: last.sender || '',
      lastIsVoice: Boolean(last.isVoice),
      lastFileName: last.fileName || null,
      lastFileType: last.fileType || null,
      lastDeletedForAll: Boolean(last.deletedForAll),
      unreadCount,
    });
  }
  threads.sort((a, b) => b.lastTimestamp - a.lastTimestamp);
  return threads;
}

async function findMessageById(scope, key, msgId) {
  if (!msgId) return null;
  if (mongoConnected) {
    if (scope === 'dm') return DmMessageModel.findOne({ dmKey: key, id: msgId }).lean();
    return RoomMessageModel.findOne({ room: key, id: msgId }).lean();
  }
  const db = store.getDb();
  const list = scope === 'dm' ? (db.dmHistory[key] || []) : (db.roomHistory[key] || []);
  return list.find((m) => m.id === msgId) || null;
}

async function updateMessage(scope, key, msgId, patch) {
  if (mongoConnected) {
    const Model = scope === 'dm' ? DmMessageModel : RoomMessageModel;
    const filter = scope === 'dm' ? { dmKey: key, id: msgId } : { room: key, id: msgId };
    return Model.findOneAndUpdate(filter, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const list = scope === 'dm' ? (db.dmHistory[key] || []) : (db.roomHistory[key] || []);
  const idx = list.findIndex((m) => m.id === msgId);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], ...patch };
  store.saveDb();
  return list[idx];
}

async function updateMessageArrayField(scope, key, msgId, field, username, add = true) {
  if (mongoConnected) {
    const Model = scope === 'dm' ? DmMessageModel : RoomMessageModel;
    const filter = scope === 'dm' ? { dmKey: key, id: msgId } : { room: key, id: msgId };
    const op = add ? { $addToSet: { [field]: username } } : { $pull: { [field]: username } };
    return Model.findOneAndUpdate(filter, op, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const list = scope === 'dm' ? (db.dmHistory[key] || []) : (db.roomHistory[key] || []);
  const idx = list.findIndex((m) => m.id === msgId);
  if (idx === -1) return null;
  const cur = new Set(list[idx][field] || []);
  if (add) cur.add(username);
  else cur.delete(username);
  list[idx] = { ...list[idx], [field]: [...cur] };
  store.saveDb();
  return list[idx];
}

async function markDmMessagesRead(userA, userB, readerUsername) {
  const dmKey = store.getDmKey(userA, userB);
  if (mongoConnected) {
    await DmMessageModel.updateMany(
      { dmKey, recipient: readerUsername, readBy: { $ne: readerUsername } },
      { $addToSet: { readBy: readerUsername } }
    );
    return;
  }
  const db = store.getDb();
  const list = db.dmHistory[dmKey] || [];
  let changed = false;
  for (const m of list) {
    if (m.recipient === readerUsername) {
      const set = new Set(m.readBy || []);
      if (!set.has(readerUsername)) {
        set.add(readerUsername);
        m.readBy = [...set];
        changed = true;
      }
    }
  }
  if (changed) store.saveDb();
}

// ─── Separate Call History Storage (independent from friend chats!) ───
async function createCallLog(entry) {
  if (mongoConnected) {
    const doc = await CallLogModel.findOneAndUpdate(
      { id: entry.id },
      { $set: entry },
      { upsert: true, returnDocument: 'after' }
    ).lean();
    return doc;
  }
  const db = store.getDb();
  if (!db.callLogs) db.callLogs = [];
  const idx = db.callLogs.findIndex((c) => c.id === entry.id);
  if (idx >= 0) db.callLogs[idx] = entry;
  else db.callLogs.push(entry);
  if (db.callLogs.length > 500) db.callLogs = db.callLogs.slice(-500);
  store.saveDb();
  return entry;
}

async function listCallLogsForUser(username, limit = 100) {
  if (mongoConnected) {
    return CallLogModel.find({
      allParticipants: username,
      hiddenFor: { $ne: username },
    })
      .sort({ startedAt: -1 })
      .limit(limit)
      .lean();
  }
  const db = store.getDb();
  return (db.callLogs || [])
    .filter((c) => (c.allParticipants || []).includes(username) && !(c.hiddenFor || []).includes(username))
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .slice(0, limit);
}

async function deleteCallLogForUser(username, callId) {
  if (mongoConnected) {
    await CallLogModel.updateOne(
      { id: callId, allParticipants: username },
      { $addToSet: { hiddenFor: username } }
    );
    return;
  }
  const db = store.getDb();
  const c = (db.callLogs || []).find((x) => x.id === callId && (x.allParticipants || []).includes(username));
  if (c) {
    c.hiddenFor = [...new Set([...(c.hiddenFor || []), username])];
    store.saveDb();
  }
}

async function clearCallLogsForUser(username) {
  if (mongoConnected) {
    await CallLogModel.updateMany(
      { allParticipants: username, hiddenFor: { $ne: username } },
      { $addToSet: { hiddenFor: username } }
    );
    return;
  }
  const db = store.getDb();
  let changed = false;
  for (const c of db.callLogs || []) {
    if ((c.allParticipants || []).includes(username) && !(c.hiddenFor || []).includes(username)) {
      c.hiddenFor = [...(c.hiddenFor || []), username];
      changed = true;
    }
  }
  if (changed) store.saveDb();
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
    const [roomCount, dmCount, postCount, highlightedCount] = await Promise.all([
      RoomMessageModel.countDocuments(),
      DmMessageModel.countDocuments(),
      PostModel.countDocuments(),
      PostModel.countDocuments({ highlighted: true }),
    ]);
    return { totalRoomMessages: roomCount, totalEncryptedDms: dmCount, totalPosts: postCount, highlightedPosts: highlightedCount };
  }
  const db = store.getDb();
  const totalRoomMessages = Object.values(db.roomHistory).reduce((a, b) => a + b.length, 0);
  const totalEncryptedDms = Object.values(db.dmHistory).reduce((a, b) => a + b.length, 0);
  const totalPosts = (db.posts || []).length;
  const highlightedPosts = (db.posts || []).filter((p) => p.highlighted).length;
  return { totalRoomMessages, totalEncryptedDms, totalPosts, highlightedPosts };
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

// ─── Sessions Management ───
async function createSession({ sid, username, device, ip }) {
  const doc = {
    sid,
    username,
    device: device || 'Browser',
    ip: ip || 'unknown',
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
    revoked: false,
  };
  if (mongoConnected) {
    await SessionModel.create(doc);
    return doc;
  }
  const db = store.getDb();
  if (!db.sessions) db.sessions = [];
  db.sessions.unshift(doc);
  store.saveDb();
  return doc;
}

async function getSession(sid) {
  if (!sid) return null;
  if (mongoConnected) {
    return SessionModel.findOne({ sid }).lean();
  }
  const db = store.getDb();
  return (db.sessions || []).find((s) => s.sid === sid) || null;
}

async function listUserSessions(username) {
  if (mongoConnected) {
    return SessionModel.find({ username, revoked: false }).sort({ lastActiveAt: -1 }).lean();
  }
  const db = store.getDb();
  return (db.sessions || [])
    .filter((s) => s.username === username && !s.revoked)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

async function touchSession(sid) {
  if (!sid) return;
  const now = Date.now();
  if (mongoConnected) {
    await SessionModel.updateOne({ sid, revoked: false }, { $set: { lastActiveAt: now } });
    return;
  }
  const db = store.getDb();
  const s = (db.sessions || []).find((x) => x.sid === sid && !x.revoked);
  if (s) { s.lastActiveAt = now; store.saveDb(); }
}

async function revokeSession(sid, username) {
  if (mongoConnected) {
    const query = username ? { sid, username } : { sid };
    const res = await SessionModel.findOneAndUpdate(query, { $set: { revoked: true } }, { returnDocument: 'after' }).lean();
    return res;
  }
  const db = store.getDb();
  const s = (db.sessions || []).find((x) => x.sid === sid && (!username || x.username === username));
  if (s) { s.revoked = true; store.saveDb(); return s; }
  return null;
}

async function revokeOtherSessions(username, keepSid) {
  if (mongoConnected) {
    const others = await SessionModel.find({ username, revoked: false, sid: { $ne: keepSid } }).lean();
    await SessionModel.updateMany({ username, sid: { $ne: keepSid } }, { $set: { revoked: true } });
    return others.map((s) => s.sid);
  }
  const db = store.getDb();
  const revoked = [];
  for (const s of db.sessions || []) {
    if (s.username === username && !s.revoked && s.sid !== keepSid) {
      s.revoked = true;
      revoked.push(s.sid);
    }
  }
  store.saveDb();
  return revoked;
}

async function revokeAllUserSessions(username) {
  return revokeOtherSessions(username, '__none__');
}

async function getActiveSessionCountsMap() {
  if (mongoConnected) {
    const agg = await SessionModel.aggregate([
      { $match: { revoked: false } },
      { $group: { _id: '$username', count: { $sum: 1 } } },
    ]);
    const map = {};
    for (const row of agg) map[row._id] = row.count;
    return map;
  }
  const db = store.getDb();
  const map = {};
  for (const s of db.sessions || []) {
    if (!s.revoked) map[s.username] = (map[s.username] || 0) + 1;
  }
  return map;
}

// ─────────────────────────────────────────────
// Notifications (MongoDB + local JSON fallback)
// ─────────────────────────────────────────────
async function createNotification(data) {
  const notif = {
    id: data.id || `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    recipient: data.recipient,
    type: data.type,
    actor: data.actor || '',
    actorName: data.actorName || data.actor || '',
    message: String(data.message || '').slice(0, 240),
    postId: data.postId || null,
    targetId: data.targetId || null,
    reactionType: data.reactionType || null,
    read: false,
    createdAt: data.createdAt || Date.now(),
  };
  if (mongoConnected) {
    const doc = await NotificationModel.create(notif);
    return doc.toObject();
  }
  const db = store.getDb();
  if (!Array.isArray(db.notifications)) db.notifications = [];
  db.notifications.push(notif);
  // Keep local store lean (max 500 notifications overall)
  if (db.notifications.length > 500) {
    db.notifications = db.notifications.slice(-500);
  }
  store.saveDb();
  return notif;
}

async function listNotificationsForUser(username, limit = 60) {
  const lim = Math.min(Math.max(Number(limit) || 60, 1), 150);
  if (mongoConnected) {
    const docs = await NotificationModel.find({ recipient: username })
      .sort({ createdAt: -1 })
      .limit(lim)
      .lean();
    return docs;
  }
  const db = store.getDb();
  return (db.notifications || [])
    .filter((n) => n.recipient === username)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, lim);
}

async function countUnreadNotifications(username) {
  if (mongoConnected) {
    return NotificationModel.countDocuments({ recipient: username, read: false });
  }
  const db = store.getDb();
  return (db.notifications || []).filter((n) => n.recipient === username && !n.read).length;
}

async function markNotificationRead(username, id) {
  if (mongoConnected) {
    const doc = await NotificationModel.findOneAndUpdate(
      { id, recipient: username },
      { $set: { read: true } },
      { new: true }
    ).lean();
    return doc;
  }
  const db = store.getDb();
  const item = (db.notifications || []).find((n) => n.id === id && n.recipient === username);
  if (!item) return null;
  item.read = true;
  store.saveDb();
  return item;
}

async function markAllNotificationsRead(username) {
  if (mongoConnected) {
    await NotificationModel.updateMany(
      { recipient: username, read: false },
      { $set: { read: true } }
    );
    return true;
  }
  const db = store.getDb();
  let changed = false;
  for (const n of db.notifications || []) {
    if (n.recipient === username && !n.read) {
      n.read = true;
      changed = true;
    }
  }
  if (changed) store.saveDb();
  return true;
}

async function clearNotificationsForUser(username) {
  if (mongoConnected) {
    await NotificationModel.deleteMany({ recipient: username });
    return true;
  }
  const db = store.getDb();
  db.notifications = (db.notifications || []).filter((n) => n.recipient !== username);
  store.saveDb();
  return true;
}

// ─────────────────────────────────────────────
// KRCC Capsules (Time-Lock & 2-of-2 Mutual Reveal Pacts)
// ─────────────────────────────────────────────
async function createCapsule(capsuleObj) {
  if (mongoConnected) {
    const doc = await CapsuleModel.create(capsuleObj);
    return doc.toObject();
  }
  const db = store.getDb();
  if (!Array.isArray(db.capsules)) db.capsules = [];
  db.capsules.unshift(capsuleObj);
  store.saveDb();
  return capsuleObj;
}

async function getCapsuleById(id) {
  if (mongoConnected) {
    return CapsuleModel.findOne({ id }).lean();
  }
  const db = store.getDb();
  return (db.capsules || []).find((c) => c.id === id) || null;
}

async function listCapsulesForUser(username, limit = 80) {
  if (mongoConnected) {
    return CapsuleModel.find({
      $or: [{ creator: username }, { recipient: username }],
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }
  const db = store.getDb();
  return (db.capsules || [])
    .filter((c) => c.creator === username || c.recipient === username)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, limit);
}

async function updateCapsule(id, patch) {
  if (mongoConnected) {
    return CapsuleModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const cap = (db.capsules || []).find((c) => c.id === id);
  if (!cap) return null;
  Object.assign(cap, patch);
  store.saveDb();
  return cap;
}

async function deleteCapsule(id) {
  if (mongoConnected) {
    await CapsuleModel.deleteOne({ id });
    return true;
  }
  const db = store.getDb();
  db.capsules = (db.capsules || []).filter((c) => c.id !== id);
  store.saveDb();
  return true;
}

// ─────────────────────────────────────────────
// Normal Messages Group Chats
// ─────────────────────────────────────────────
async function createGroup(groupObj) {
  if (mongoConnected) {
    const doc = await GroupModel.create(groupObj);
    return doc.toObject();
  }
  const db = store.getDb();
  if (!Array.isArray(db.groups)) db.groups = [];
  db.groups.unshift(groupObj);
  store.saveDb();
  return groupObj;
}

async function getGroupById(id) {
  if (mongoConnected) {
    return GroupModel.findOne({ id }).lean();
  }
  const db = store.getDb();
  return (db.groups || []).find((g) => g.id === id) || null;
}

async function listGroupsForUser(username) {
  if (mongoConnected) {
    return GroupModel.find({ members: username }).sort({ lastMessageAt: -1 }).lean();
  }
  const db = store.getDb();
  return (db.groups || [])
    .filter((g) => Array.isArray(g.members) && g.members.includes(username))
    .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
}

async function updateGroup(id, patch) {
  if (mongoConnected) {
    return GroupModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  const g = (db.groups || []).find((x) => x.id === id);
  if (!g) return null;
  Object.assign(g, patch);
  store.saveDb();
  return g;
}

async function deleteGroup(id) {
  if (mongoConnected) {
    await GroupModel.deleteOne({ id });
    await GroupMessageModel.deleteMany({ groupId: id });
    return true;
  }
  const db = store.getDb();
  db.groups = (db.groups || []).filter((x) => x.id !== id);
  if (db.groupHistory) delete db.groupHistory[id];
  store.saveDb();
  return true;
}

async function pushGroupMessage(msg) {
  if (mongoConnected) {
    const doc = await GroupMessageModel.create(msg);
    await GroupModel.updateOne({ id: msg.groupId }, { $set: { lastMessageAt: msg.timestamp || Date.now() } });
    return doc.toObject();
  }
  const db = store.getDb();
  if (!db.groupHistory) db.groupHistory = {};
  if (!Array.isArray(db.groupHistory[msg.groupId])) db.groupHistory[msg.groupId] = [];
  db.groupHistory[msg.groupId].push(msg);
  const g = (db.groups || []).find((x) => x.id === msg.groupId);
  if (g) g.lastMessageAt = msg.timestamp || Date.now();
  store.saveDb();
  return msg;
}

async function getGroupMessages(groupId, limit = 120) {
  if (mongoConnected) {
    const docs = await GroupMessageModel.find({ groupId }).sort({ timestamp: -1 }).limit(limit).lean();
    return docs.reverse();
  }
  const db = store.getDb();
  return ((db.groupHistory && db.groupHistory[groupId]) || []).slice(-limit);
}

async function createReport(entry) {
  const doc = {
    id: entry.id || `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    reporter: entry.reporter,
    targetType: entry.targetType,
    targetId: String(entry.targetId || ''),
    targetUsername: String(entry.targetUsername || ''),
    reason: String(entry.reason || 'Other').slice(0, 80),
    details: String(entry.details || '').slice(0, 600),
    snapshot: String(entry.snapshot || '').slice(0, 400),
    status: 'open',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: Date.now(),
  };
  if (mongoConnected) {
    const created = await ReportModel.create(doc);
    return created.toObject ? created.toObject() : created;
  }
  const db = store.getDb();
  if (!Array.isArray(db.reports)) db.reports = [];
  db.reports.unshift(doc);
  if (db.reports.length > 500) db.reports = db.reports.slice(0, 500);
  store.saveDb();
  return doc;
}

async function listReports(limit = 150) {
  if (mongoConnected) {
    return ReportModel.find({}).sort({ createdAt: -1 }).limit(limit).lean();
  }
  const db = store.getDb();
  return (Array.isArray(db.reports) ? db.reports : []).slice(0, limit);
}

async function updateReportStatus(id, status, reviewedBy) {
  const cleanStatus = ['open', 'resolved', 'dismissed'].includes(status) ? status : 'resolved';
  const patch = {
    status: cleanStatus,
    reviewedBy: reviewedBy || null,
    reviewedAt: Date.now(),
  };
  if (mongoConnected) {
    return ReportModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  if (!Array.isArray(db.reports)) return null;
  const idx = db.reports.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  db.reports[idx] = { ...db.reports[idx], ...patch };
  store.saveDb();
  return db.reports[idx];
}

// ── White-Label Branding ──
const DEFAULT_BRANDING = {
  appName: 'KRCC Chat',
  shortName: 'KRCC',
  tagline: 'Private Real-Time Messaging',
  logoUrl: '',
  primaryColor: '#2dd4bf',
  accentColor: '#14b8a6',
  supportEmail: '',
  updatedAt: 0,
  updatedBy: null,
};

async function getBranding() {
  if (mongoConnected) {
    const doc = await SettingModel.findOne({ key: 'branding' }).lean();
    return { ...DEFAULT_BRANDING, ...(doc?.value || {}) };
  }
  const db = store.getDb();
  return { ...DEFAULT_BRANDING, ...(db.branding || {}) };
}

async function setBranding(patch = {}, updatedBy = null) {
  const cur = await getBranding();
  const safeHex = (v, fallback) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '').trim()) ? String(v).trim() : fallback);
  const next = {
    appName: String(patch.appName ?? cur.appName).trim().slice(0, 48) || DEFAULT_BRANDING.appName,
    shortName: String(patch.shortName ?? cur.shortName).trim().slice(0, 16) || DEFAULT_BRANDING.shortName,
    tagline: String(patch.tagline ?? cur.tagline).trim().slice(0, 120),
    logoUrl: String(patch.logoUrl ?? cur.logoUrl).trim().slice(0, 500000),
    primaryColor: safeHex(patch.primaryColor, cur.primaryColor || DEFAULT_BRANDING.primaryColor),
    accentColor: safeHex(patch.accentColor, cur.accentColor || DEFAULT_BRANDING.accentColor),
    supportEmail: String(patch.supportEmail ?? cur.supportEmail).trim().slice(0, 120),
    updatedAt: Date.now(),
    updatedBy: updatedBy || cur.updatedBy || null,
  };
  if (mongoConnected) {
    await SettingModel.findOneAndUpdate(
      { key: 'branding' },
      { $set: { key: 'branding', value: next } },
      { upsert: true }
    );
    return next;
  }
  const db = store.getDb();
  db.branding = next;
  store.saveDb();
  return next;
}

// ── Web Push Subscriptions ──
async function addPushSubscription(username, subscription) {
  if (!username || !subscription?.endpoint) return [];
  const clean = {
    endpoint: String(subscription.endpoint),
    expirationTime: subscription.expirationTime || null,
    keys: subscription.keys || {},
    createdAt: Date.now(),
  };
  const user = await findUser(username);
  if (!user) return [];
  const list = Array.isArray(user.pushSubscriptions) ? user.pushSubscriptions : [];
  const filtered = list.filter((s) => s && s.endpoint !== clean.endpoint);
  const next = [clean, ...filtered].slice(0, 10);
  await updateUser(username, { pushSubscriptions: next });
  return next;
}

async function removePushSubscription(username, endpoint) {
  const user = await findUser(username);
  if (!user) return [];
  const list = Array.isArray(user.pushSubscriptions) ? user.pushSubscriptions : [];
  const next = endpoint ? list.filter((s) => s && s.endpoint !== endpoint) : [];
  await updateUser(username, { pushSubscriptions: next });
  return next;
}

// ── Disappearing Message Timers (DM threads) ──
const ALLOWED_DISAPPEARING_SECS = [0, 60, 3600, 86400, 604800];

async function getDmDisappearingSec(userA, userB) {
  const dmKey = store.getDmKey(userA, userB);
  if (mongoConnected) {
    const doc = await SettingModel.findOne({ key: 'dm_disappearing_timers' }).lean();
    return Number(doc?.value?.[dmKey] || 0);
  }
  const db = store.getDb();
  return Number(db.dmDisappearingTimers?.[dmKey] || 0);
}

async function setDmDisappearingSec(userA, userB, seconds) {
  const dmKey = store.getDmKey(userA, userB);
  const sec = ALLOWED_DISAPPEARING_SECS.includes(Number(seconds)) ? Number(seconds) : 0;
  if (mongoConnected) {
    const doc = await SettingModel.findOne({ key: 'dm_disappearing_timers' }).lean();
    const map = { ...(doc?.value || {}) };
    if (sec > 0) map[dmKey] = sec;
    else delete map[dmKey];
    await SettingModel.findOneAndUpdate(
      { key: 'dm_disappearing_timers' },
      { $set: { key: 'dm_disappearing_timers', value: map } },
      { upsert: true }
    );
    return sec;
  }
  const db = store.getDb();
  if (!db.dmDisappearingTimers) db.dmDisappearingTimers = {};
  if (sec > 0) db.dmDisappearingTimers[dmKey] = sec;
  else delete db.dmDisappearingTimers[dmKey];
  store.saveDb();
  return sec;
}

// ── Message Emoji Reactions (toggle per user per emoji) ──
async function toggleMessageReaction(scope, key, msgId, username, emoji) {
  const cleanEmoji = String(emoji || '').trim().slice(0, 12);
  if (!cleanEmoji || !msgId || !username) return null;
  const msg = await findMessageById(scope, key, msgId);
  if (!msg) return null;
  const reactions = (msg.reactions && typeof msg.reactions === 'object') ? { ...msg.reactions } : {};
  const users = new Set(Array.isArray(reactions[cleanEmoji]) ? reactions[cleanEmoji] : []);
  if (users.has(username)) users.delete(username);
  else users.add(username);
  if (users.size > 0) reactions[cleanEmoji] = [...users];
  else delete reactions[cleanEmoji];
  return updateMessage(scope, key, msgId, { reactions });
}

// ── Purge Expired Disappearing Messages ──
async function purgeExpiredMessages() {
  const now = Date.now();
  const expiredRoom = [];
  const expiredDm = [];
  if (mongoConnected) {
    const rDocs = await RoomMessageModel.find({ expiresAt: { $ne: null, $lte: now } }, { id: 1, room: 1, fileObjectKey: 1 }).lean();
    if (rDocs.length > 0) {
      await RoomMessageModel.deleteMany({ id: { $in: rDocs.map((d) => d.id) } });
      expiredRoom.push(...rDocs);
    }
    const dDocs = await DmMessageModel.find({ expiresAt: { $ne: null, $lte: now } }, { id: 1, dmKey: 1, sender: 1, recipient: 1, fileObjectKey: 1 }).lean();
    if (dDocs.length > 0) {
      await DmMessageModel.deleteMany({ id: { $in: dDocs.map((d) => d.id) } });
      expiredDm.push(...dDocs);
    }
    return { expiredRoom, expiredDm };
  }
  const db = store.getDb();
  let changed = false;
  for (const [room, list] of Object.entries(db.roomHistory || {})) {
    const keep = [];
    for (const m of list) {
      if (m.expiresAt && m.expiresAt <= now) {
        expiredRoom.push({ id: m.id, room, fileObjectKey: m.fileObjectKey || null });
        changed = true;
      } else {
        keep.push(m);
      }
    }
    db.roomHistory[room] = keep;
  }
  for (const [dmKey, list] of Object.entries(db.dmHistory || {})) {
    const keep = [];
    for (const m of list) {
      if (m.expiresAt && m.expiresAt <= now) {
        expiredDm.push({ id: m.id, dmKey, sender: m.sender, recipient: m.recipient, fileObjectKey: m.fileObjectKey || null });
        changed = true;
      } else {
        keep.push(m);
      }
    }
    db.dmHistory[dmKey] = keep;
  }
  if (changed) store.saveDb();
  return { expiredRoom, expiredDm };
}

// ── Scheduled Calls & Paid 1:1 Sessions ──
async function createScheduledSession(data) {
  const doc = {
    id: data.id || `ses-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: String(data.title || 'Scheduled Call').slice(0, 100),
    description: String(data.description || '').slice(0, 500),
    host: data.host,
    guest: data.guest || null,
    isPublic: Boolean(data.isPublic),
    startsAt: Number(data.startsAt) || Date.now() + 3600000,
    durationMin: Math.max(5, Math.min(Number(data.durationMin) || 30, 480)),
    priceInr: Math.max(0, Number(data.priceInr) || 0),
    currency: 'INR',
    joinCode: String(data.joinCode || Math.random().toString(36).slice(2, 10).toUpperCase()),
    roomName: data.roomName || null,
    status: 'scheduled',
    paymentRequired: Number(data.priceInr) > 0,
    paymentStatus: Number(data.priceInr) > 0 ? 'pending' : 'free',
    razorpayOrderId: null,
    razorpayPaymentId: null,
    paidBy: null,
    paidAt: null,
    createdAt: Date.now(),
  };
  if (mongoConnected) {
    const created = await ScheduledSessionModel.create(doc);
    return created.toObject ? created.toObject() : created;
  }
  const db = store.getDb();
  if (!Array.isArray(db.scheduledSessions)) db.scheduledSessions = [];
  db.scheduledSessions.unshift(doc);
  store.saveDb();
  return doc;
}

async function getScheduledSession(id) {
  if (!id) return null;
  if (mongoConnected) return ScheduledSessionModel.findOne({ id }).lean();
  const db = store.getDb();
  return (db.scheduledSessions || []).find((s) => s.id === id) || null;
}

async function getScheduledSessionByCode(joinCode) {
  const code = String(joinCode || '').trim().toUpperCase();
  if (!code) return null;
  if (mongoConnected) return ScheduledSessionModel.findOne({ joinCode: code }).lean();
  const db = store.getDb();
  return (db.scheduledSessions || []).find((s) => String(s.joinCode).toUpperCase() === code) || null;
}

async function listScheduledSessionsForUser(username, isAdmin = false) {
  if (mongoConnected) {
    const query = isAdmin
      ? {}
      : { $or: [{ host: username }, { guest: username }, { isPublic: true }, { paidBy: username }] };
    return ScheduledSessionModel.find(query).sort({ startsAt: 1 }).limit(120).lean();
  }
  const db = store.getDb();
  const all = Array.isArray(db.scheduledSessions) ? db.scheduledSessions : [];
  const list = isAdmin
    ? all
    : all.filter((s) => s.host === username || s.guest === username || s.isPublic || s.paidBy === username);
  return [...list].sort((a, b) => a.startsAt - b.startsAt).slice(0, 120);
}

async function updateScheduledSession(id, patch) {
  if (mongoConnected) {
    return ScheduledSessionModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean();
  }
  const db = store.getDb();
  if (!Array.isArray(db.scheduledSessions)) return null;
  const idx = db.scheduledSessions.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  db.scheduledSessions[idx] = { ...db.scheduledSessions[idx], ...patch };
  store.saveDb();
  return db.scheduledSessions[idx];
}

async function deleteScheduledSession(id) {
  if (mongoConnected) {
    await ScheduledSessionModel.deleteOne({ id });
    return true;
  }
  const db = store.getDb();
  if (!Array.isArray(db.scheduledSessions)) return false;
  db.scheduledSessions = db.scheduledSessions.filter((s) => s.id !== id);
  store.saveDb();
  return true;
}

module.exports = {
  initDb,
  isMongoConnected,
  findUserCI,
  findUserByEmail,
  findUserByIdentifier,
  findUser,
  createUser,
  updateUser,
  renameUser,
  listUsers,
  findUsersByUsernames,
  deleteUser,
  createPost,
  getPostById,
  listPosts,
  updatePost,
  deletePost,
  listRooms,
  ensureRoom,
  deleteRoom,
  getRoomHistory,
  pushRoomMessage,
  getDmHistory,
  pushDmMessage,
  listDmThreadsForUser,
  findMessageById,
  updateMessage,
  updateMessageArrayField,
  markDmMessagesRead,
  createCallLog,
  listCallLogsForUser,
  deleteCallLogForUser,
  clearCallLogsForUser,
  getBlockedWords,
  setBlockedWords,
  filterProfanityAsync,
  addAuditLog,
  getAuditLogs,
  getMessageCounts,
  getRoomMessageCountsMap,
  createSession,
  getSession,
  listUserSessions,
  touchSession,
  revokeSession,
  revokeOtherSessions,
  revokeAllUserSessions,
  getActiveSessionCountsMap,
  createNotification,
  listNotificationsForUser,
  countUnreadNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  clearNotificationsForUser,
  createCapsule,
  getCapsuleById,
  listCapsulesForUser,
  updateCapsule,
  deleteCapsule,
  getRoom,
  getRoomByJoinCode,
  updateRoom,
  createGroup,
  getGroupById,
  listGroupsForUser,
  updateGroup,
  deleteGroup,
  pushGroupMessage,
  getGroupMessages,
  createReport,
  listReports,
  updateReportStatus,
  DEFAULT_BRANDING,
  getBranding,
  setBranding,
  addPushSubscription,
  removePushSubscription,
  ALLOWED_DISAPPEARING_SECS,
  getDmDisappearingSec,
  setDmDisappearingSec,
  toggleMessageReaction,
  purgeExpiredMessages,
  createScheduledSession,
  getScheduledSession,
  getScheduledSessionByCode,
  listScheduledSessionsForUser,
  updateScheduledSession,
  deleteScheduledSession,
};
