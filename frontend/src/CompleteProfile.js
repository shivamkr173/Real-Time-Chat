import React, { useState } from 'react';
import { apiFetch } from './api';
import { ensureKeyPair } from './crypto';
import KrccLogo from './KrccLogo';
import { validatePassword, PasswordStrengthHint } from './passwordPolicy';
import './Login.css';

const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

export default function CompleteProfile({ token, user, room, onComplete, onLogout }) {
  const suggestedUser = (user?.username || '').startsWith('g_')
    ? (user?.email || '').split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 20)
    : (user?.username || '');

  const [fullName, setFullName] = useState(user?.name || '');
  const [username, setUsername] = useState(suggestedUser);
  const [dob, setDob] = useState(user?.dob || '');
  const [gender, setGender] = useState(GENDERS.includes(user?.gender) ? user.gender : 'Male');
  const [bio, setBio] = useState(user?.bio || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanUser = username.trim();
    if (cleanName.length < 2) return setError('Please enter your full name.');
    if (!/^[a-zA-Z0-9_.-]{2,24}$/.test(cleanUser)) {
      return setError('Username must be 2–24 characters (letters, numbers, _, ., -).');
    }
    if (!dob) return setError('Please select your Date of Birth.');
    if (!gender) return setError('Please select your gender.');
    if (password) {
      const pwErr = validatePassword(password, cleanUser);
      if (pwErr) return setError(pwErr);
      if (password !== confirmPassword) return setError('Passwords do not match.');
    }

    setError('');
    setSaving(true);
    try {
      const keyBundle = await ensureKeyPair(cleanUser, (user?.email || '').split('@')[0]);
      const data = await apiFetch('/api/auth/complete-profile', {
        method: 'POST',
        token,
        body: {
          name: cleanName,
          username: cleanUser,
          dob,
          gender,
          bio: bio.trim(),
          ...(password ? { password, confirmPassword } : {}),
          publicKey: keyBundle?.publicKeyJwk || null,
        },
      });
      onComplete({
        token: data.token,
        user: data.user,
        rooms: data.rooms || [],
        blockedWords: data.blockedWords || [],
        room: room || 'general',
        keyBundle,
      });
    } catch (err) {
      setError(err.message || 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="login-bg">
      <div className="login-grid" />
      <div className="login-glow g1" />
      <div className="login-glow g2" />

      <form className="login-card" onSubmit={handleSubmit}>
        <div className="login-top-row">
          <div className="login-brand">
            <div className="brand-icon">
              <KrccLogo size={38} />
            </div>
            <span className="brand-name">KRCC</span>
          </div>
          <span className="live-pill"><span className="live-dot" />GOOGLE VERIFIED</span>
        </div>

        <h1 className="login-title">Complete your profile</h1>
        <p className="login-sub">
          Welcome! Signed in as <strong>{user?.email}</strong>. Finish your profile first to unlock chats, posts &amp; calls.
        </p>

        <div className="login-fields">
          <div className="field-row-2">
            <div className="field-group">
              <label className="field-label">Full Name *</label>
              <input
                className="field-input"
                type="text"
                value={fullName}
                onChange={(e) => { setFullName(e.target.value); setError(''); }}
                placeholder="Your full name"
                maxLength={50}
                autoFocus
              />
            </div>
            <div className="field-group">
              <label className="field-label">Username *</label>
              <input
                className="field-input"
                type="text"
                value={username}
                onChange={(e) => { setUsername(e.target.value); setError(''); }}
                placeholder="unique_username"
                maxLength={24}
              />
            </div>
          </div>

          <div className="field-row-2">
            <div className="field-group">
              <label className="field-label">Date of Birth *</label>
              <input
                className="field-input"
                type="date"
                value={dob}
                onChange={(e) => { setDob(e.target.value); setError(''); }}
                max={new Date().toISOString().split('T')[0]}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Gender *</label>
              <select
                className="field-input"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
              >
                {GENDERS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Bio (optional)</label>
            <input
              className="field-input"
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a short bio..."
              maxLength={160}
            />
          </div>

          <div className="field-row-2">
            <div className="field-group">
              <label className="field-label">Set Password (optional)</label>
              <input
                className="field-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, strong"
              />
            </div>
            <div className="field-group">
              <label className="field-label">Confirm Password</label>
              <input
                className="field-input"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
          </div>
          {password && <PasswordStrengthHint password={password} username={username} />}
        </div>

        {error && <div className="field-error">{error}</div>}

        <button type="submit" className={`join-btn ${saving ? 'loading' : ''}`} disabled={saving}>
          {saving ? 'Saving profile...' : 'Save Profile & Enter Chat →'}
        </button>

        <button
          type="button"
          className="link-mini-btn"
          style={{ marginTop: 10, width: '100%', textAlign: 'center' }}
          onClick={onLogout}
        >
          Sign out &amp; use another account
        </button>
      </form>
    </div>
  );
}
