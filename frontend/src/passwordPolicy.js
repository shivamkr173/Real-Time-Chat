// Shared client-side strong password validation & strength indicator
import React from 'react';

const COMMON_WEAK_PASSWORDS = new Set([
  'qwerty', 'qwerty1', 'qwerty123', 'qwertyui', 'qwertyuiop',
  'password', 'password1', 'password123', 'passw0rd', 'pass1234',
  '123456', '1234567', '12345678', '123456789', '1234567890',
  'abc123', 'abc12345', 'abcdef12', 'letmein', 'welcome', 'welcome1',
  'admin', 'admin123', 'iloveyou', 'monkey', 'dragon', 'sunshine',
  'master', 'shadow', 'football', 'baseball', 'test1234', 'india123',
]);

export function checkPasswordRules(password = '', username = '') {
  const pw = String(password || '');
  const lower = pw.toLowerCase();
  const userLower = String(username || '').trim().toLowerCase();
  const rules = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
    notCommon: Boolean(pw) && !COMMON_WEAK_PASSWORDS.has(lower) && !COMMON_WEAK_PASSWORDS.has(lower.replace(/[^a-z0-9]/g, '')),
    notUsername: !userLower || userLower.length < 3 || !lower.includes(userLower),
  };
  const passedCount = [rules.length, rules.upper, rules.lower, rules.number, rules.special].filter(Boolean).length;
  return { rules, passedCount, valid: Object.values(rules).every(Boolean) };
}

export function validatePassword(password = '', username = '') {
  const pw = String(password || '');
  if (!pw || pw.length < 8) return 'Password must be at least 8 characters long.';
  const { rules } = checkPasswordRules(pw, username);
  if (!rules.notCommon) return 'This password is too common. Please choose a stronger password.';
  if (!rules.notUsername) return 'Password must not contain your username.';
  if (!rules.upper) return 'Include at least one uppercase letter (A–Z).';
  if (!rules.lower) return 'Include at least one lowercase letter (a–z).';
  if (!rules.number) return 'Include at least one number (0–9).';
  if (!rules.special) return 'Include at least one special character (e.g. !@#$%).';
  return null;
}

export function PasswordStrengthHint({ password, username = '' }) {
  if (!password) return null;
  const { rules, passedCount } = checkPasswordRules(password, username);
  const label = !rules.notCommon
    ? 'Too common'
    : passedCount <= 2
      ? 'Weak'
      : passedCount <= 4
        ? 'Fair'
        : 'Strong';
  const color = !rules.notCommon || passedCount <= 2
    ? '#f87171'
    : passedCount <= 4
      ? '#fbbf24'
      : '#34d399';
  const items = [
    [rules.length, '8+ chars'],
    [rules.upper, 'A–Z'],
    [rules.lower, 'a–z'],
    [rules.number, '0–9'],
    [rules.special, '!@#$'],
    [rules.notCommon, 'Unique'],
  ];
  return (
    <div className="pw-meter" style={{ marginTop: 6 }}>
      <div className="pw-meter-bar">
        <div className="pw-meter-fill" style={{ width: `${!rules.notCommon ? 18 : (passedCount / 5) * 100}%`, background: color }} />
      </div>
      <div className="pw-meter-row">
        <span className="pw-meter-lbl" style={{ color }}>{label}</span>
        <div className="pw-meter-chips">
          {items.map(([ok, txt]) => (
            <span key={txt} className={`pw-chip ${ok ? 'ok' : ''}`}>{ok ? '✓' : '·'} {txt}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
