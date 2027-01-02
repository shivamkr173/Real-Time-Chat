const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const store = require('../backend/store');

const DB_PATH = path.resolve(__dirname, '../backend/data/db.json');
const PORT = 5089;
const BASE_URL = `http://127.0.0.1:${PORT}`;

let hadDb = false;
let backupDb = null;
let serverProc = null;
let adminToken = '';
let userToken = '';
let createdJoinCode = '';

async function api(method, urlPath, body, token) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  hadDb = fs.existsSync(DB_PATH);
  backupDb = hadDb ? fs.readFileSync(DB_PATH) : null;

  const adminPw = store.hashPassword('Admin@999');
  const userPw = store.hashPassword('User@999');
  const seed = {
    users: {
      admin_ci: {
        username: 'admin_ci',
        name: 'Admin CI',
        email: 'adminci@gmail.com',
        passwordHash: adminPw.hash,
        salt: adminPw.salt,
        role: 'admin',
        emailVerified: true,
        profileCompleted: true,
        friends: ['bob_ci'],
        blocked: [],
        notifications: [],
      },
      bob_ci: {
        username: 'bob_ci',
        name: 'Bob CI',
        email: 'bobci@gmail.com',
        passwordHash: userPw.hash,
        salt: userPw.salt,
        role: 'user',
        emailVerified: true,
        profileCompleted: true,
        friends: ['admin_ci'],
        blocked: [],
        notifications: [],
      },
    },
    rooms: [{ name: 'general', isPrivate: false, createdBy: 'admin_ci', messages: [] }],
    dms: {},
    groups: [],
    posts: [],
    callLogs: [],
    scheduledSessions: [],
    reports: [],
    blockedWords: ['spamword'],
    branding: {},
  };

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2));

  serverProc = spawn(process.execPath, [path.resolve(__dirname, '../backend/server.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      KRCC_ATLAS_URI: '',
      KRCC_MONGODB_URI: '',
      MONGODB_URI: '',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      GOOGLE_CLIENT_ID: '',
      TOKEN_SECRET: 'ci_integration_test_secret_value',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let ready = false;
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`${BASE_URL}/api/auth/config`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(ready, true, 'Backend server failed to start on isolated JSON DB');

  const adminLogin = await api('POST', '/api/auth/login', { identifier: 'admin_ci', password: 'Admin@999' });
  assert.equal(adminLogin.status, 200);
  adminToken = adminLogin.data.token;

  const userLogin = await api('POST', '/api/auth/login', { identifier: 'bob_ci', password: 'User@999' });
  assert.equal(userLogin.status, 200);
  userToken = userLogin.data.token;
});

after(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 150));
  }
  if (hadDb) {
    fs.writeFileSync(DB_PATH, backupDb);
  } else if (fs.existsSync(DB_PATH)) {
    fs.unlinkSync(DB_PATH);
  }
});

describe('API Integration Tests (Isolated Local Store)', () => {
  it('enforces strong password rules on register and admin user provisioning', async () => {
    const regWeak = await api('POST', '/api/auth/register', {
      name: 'Weak User',
      username: 'weak_u',
      email: 'weakuser@gmail.com',
      dob: '2000-01-01',
      gender: 'Other',
      password: 'qwerty',
      confirmPassword: 'qwerty',
    });
    assert.equal(regWeak.status, 400);

    const adminWeak = await api('POST', '/api/admin/users', {
      username: 'adm_weak',
      name: 'Weak',
      email: 'admweak@gmail.com',
      password: 'password',
      role: 'user',
    }, adminToken);
    assert.equal(adminWeak.status, 400);

    const adminStrong = await api('POST', '/api/admin/users', {
      username: 'adm_strong',
      name: 'Strong Member',
      email: 'admstrong@gmail.com',
      password: 'Strong@2027',
      role: 'user',
    }, adminToken);
    assert.equal(adminStrong.status, 201);
  });

  it('enforces role-based access control on admin routes', async () => {
    const unauth = await api('GET', '/api/admin/overview');
    assert.equal(unauth.status, 401);

    const forbidden = await api('GET', '/api/admin/overview', undefined, userToken);
    assert.equal(forbidden.status, 403);

    const allowed = await api('GET', '/api/admin/overview', undefined, adminToken);
    assert.equal(allowed.status, 200);
    assert.ok(Array.isArray(allowed.data.users));
  });

  it('hides server env-var names from non-admin error responses', async () => {
    const paidUser = await api('POST', '/api/sessions', {
      title: 'Paid Session',
      startsAt: Date.now() + 3600_000,
      durationMin: 30,
      priceInr: 199,
    }, userToken);
    assert.equal(paidUser.status, 503);
    assert.doesNotMatch(paidUser.data.error || '', /RAZORPAY_KEY/i);

    const paidAdmin = await api('POST', '/api/sessions', {
      title: 'Paid Admin Session',
      startsAt: Date.now() + 3600_000,
      durationMin: 30,
      priceInr: 199,
    }, adminToken);
    assert.equal(paidAdmin.status, 503);
    assert.match(paidAdmin.data.error || '', /RAZORPAY_KEY_ID/i);

    const pushUser = await api('POST', '/api/push/test', {}, userToken);
    assert.equal(pushUser.status, 503);
    assert.doesNotMatch(pushUser.data.error || '', /VAPID_/i);

    const googleAuth = await api('POST', '/api/auth/google', { credential: 'invalid-token' });
    assert.equal(googleAuth.status, 503);
    assert.doesNotMatch(googleAuth.data.error || '', /GOOGLE_CLIENT_ID/i);
  });

  it('creates scheduled calls and persists session_invite notifications with message and targetId', async () => {
    const created = await api('POST', '/api/sessions', {
      title: 'CI Architecture Review',
      startsAt: Date.now() + 3600_000,
      durationMin: 45,
      guest: 'bob_ci',
      priceInr: 0,
    }, adminToken);
    assert.equal(created.status, 201);
    createdJoinCode = created.data.session.joinCode;
    assert.ok(createdJoinCode);

    const notifs = await api('GET', '/api/notifications', undefined, userToken);
    assert.equal(notifs.status, 200);
    const invite = (notifs.data.notifications || []).find((n) => n.type === 'session_invite');
    assert.ok(invite, 'Expected session_invite notification for guest');
    assert.ok(invite.message && invite.message.trim().length > 10);
    assert.equal(invite.targetId, createdJoinCode);
  });

  it('supports user reporting and admin report status updates', async () => {
    const report = await api('POST', '/api/reports', {
      targetType: 'user',
      targetId: 'admin_ci',
      reason: 'spam',
      details: 'Automated CI verification report',
    }, userToken);
    assert.equal(report.status, 201);
    const reportId = report.data.report.id;

    const resolved = await api('POST', `/api/admin/reports/${encodeURIComponent(reportId)}/status`, {
      status: 'resolved',
    }, adminToken);
    assert.equal(resolved.status, 200);
  });

  it('serves white-label branding publicly and restricts updates to admins', async () => {
    const deny = await api('PUT', '/api/admin/branding', { appName: 'Hack' }, userToken);
    assert.equal(deny.status, 403);

    const save = await api('PUT', '/api/admin/branding', { appName: 'KRCC Studio', primaryColor: '#2dd4bf' }, adminToken);
    assert.equal(save.status, 200);

    const pub = await api('GET', '/api/branding');
    assert.equal(pub.status, 200);
    assert.equal(pub.data.branding.appName, 'KRCC Studio');
  });

  it('manages active user sessions and supports remote revocation', async () => {
    const secondLogin = await api('POST', '/api/auth/login', { identifier: 'bob_ci', password: 'User@999' });
    assert.equal(secondLogin.status, 200);
    const secondToken = secondLogin.data.token;

    const list = await api('GET', '/api/auth/sessions', undefined, userToken);
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.data.sessions) && list.data.sessions.length >= 2);

    const other = list.data.sessions.find((s) => !s.isCurrent);
    assert.ok(other && other.sid, 'Expected a non-current device session');

    const revoked = await api('DELETE', `/api/auth/sessions/${encodeURIComponent(other.sid)}`, undefined, userToken);
    assert.equal(revoked.status, 200);

    const rejected = await api('GET', '/api/auth/me', undefined, secondToken);
    assert.equal(rejected.status, 401);

    const me = await api('GET', '/api/auth/me', undefined, userToken);
    assert.equal(me.status, 200);
    assert.equal(me.data.user.username, 'bob_ci');
  });
});
