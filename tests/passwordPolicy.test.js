const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const store = require('../backend/store');

describe('Password Policy (store.validatePassword)', () => {
  it('rejects empty and short passwords', () => {
    assert.match(store.validatePassword(''), /at least 8 characters/i);
    assert.match(store.validatePassword('Ab1!'), /at least 8 characters/i);
    assert.match(store.validatePassword('qwerty'), /at least 8 characters/i);
    assert.match(store.validatePassword('123456'), /at least 8 characters/i);
  });

  it('rejects common weak passwords even when 8+ characters', () => {
    assert.match(store.validatePassword('password'), /too common/i);
    assert.match(store.validatePassword('password123'), /too common/i);
    assert.match(store.validatePassword('qwertyuiop'), /too common/i);
    assert.match(store.validatePassword('12345678'), /too common/i);
  });

  it('rejects passwords containing the username (case-insensitive)', () => {
    assert.match(store.validatePassword('Shivam@2027', 'shivam'), /not contain your username/i);
    assert.match(store.validatePassword('xAlice_1!9', 'alice_1'), /not contain your username/i);
  });

  it('requires uppercase, lowercase, digit, and special character', () => {
    assert.match(store.validatePassword('alllowercase1!'), /uppercase/i);
    assert.match(store.validatePassword('ALLUPPERCASE1!'), /lowercase/i);
    assert.match(store.validatePassword('NoDigitsHere!'), /number/i);
    assert.match(store.validatePassword('NoSpecial123'), /special character/i);
  });

  it('accepts strong compliant passwords', () => {
    assert.equal(store.validatePassword('Strong@2027', 'shivam'), null);
    assert.equal(store.validatePassword('Krcc#9876Safe', 'alex'), null);
  });
});

describe('Crypto & Security Helpers (backend/store.js)', () => {
  it('hashes and verifies passwords with timing-safe scrypt', () => {
    const { salt, hash } = store.hashPassword('Strong@2027');
    assert.ok(salt && hash && hash.length === 128);
    assert.equal(store.verifyPassword('Strong@2027', salt, hash), true);
    assert.equal(store.verifyPassword('Wrong@2027', salt, hash), false);
  });

  it('generates, HMAC-hashes, and verifies 6-digit OTP codes', () => {
    const otp = store.generateOtp();
    assert.match(otp, /^\d{6}$/);
    const digest = store.hashOtp(otp);
    assert.equal(store.verifyOtpHash(otp, digest), true);
    assert.equal(store.verifyOtpHash('000000', digest), otp === '000000');
  });

  it('signs and verifies JWT tokens', () => {
    const token = store.signToken({ username: 'alice', role: 'user', sid: 'sess-1' });
    const decoded = store.verifyToken(token);
    assert.equal(decoded.username, 'alice');
    assert.equal(decoded.role, 'user');
    assert.equal(decoded.sid, 'sess-1');
    assert.equal(store.verifyToken(`${token}tampered`), null);
  });

  it('produces deterministic DM keys regardless of participant order', () => {
    assert.equal(store.getDmKey('alice', 'bob'), store.getDmKey('bob', 'alice'));
  });

  it('masks blocked words cleanly without modifying unrelated text', () => {
    const db = store.getDb();
    const prev = db.blockedWords;
    db.blockedWords = ['badword'];
    try {
      const res = store.filterProfanity('hello badword world');
      assert.equal(res.filtered, true);
      assert.equal(res.text, 'hello ******* world');
      const clean = store.filterProfanity('hello friends');
      assert.equal(clean.filtered, false);
      assert.equal(clean.text, 'hello friends');
    } finally {
      db.blockedWords = prev;
    }
  });
});
