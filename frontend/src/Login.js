import React, { useState, useEffect } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { ensureKeyPair } from './crypto';
import './Login.css';

const PRESET_ROOMS = ['general', 'dev-talk', 'design', 'gaming', 'random'];

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [room, setRoom] = useState('general');
  const [customRoom, setCustomRoom] = useState('');
  const [useCustom, setUseCustom] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(socket._connected);

  useEffect(() => {
    const off1 = socket.on('_connected', () => setConnected(true));
    const off2 = socket.on('_disconnected', () => setConnected(false));
    return () => { off1(); off2(); };
  }, []);

  const activeRoom = useCustom ? customRoom.trim() : room;

  const handleSubmit = async () => {
    const name = username.trim();
    if (!name) return setError('Please enter a username.');
    if (name.length < 2) return setError('Username must be at least 2 characters.');
    if (!password || password.length < 4) return setError('Password must be at least 4 characters.');
    if (!activeRoom) return setError('Please select or enter a room name.');

    setError('');
    setLoading(true);
    try {
      const keyBundle = await ensureKeyPair(name);
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await apiFetch(endpoint, {
        method: 'POST',
        body: {
          username: name,
          password,
          publicKey: keyBundle?.publicKeyJwk || null,
        },
      });

      onLogin({
        token: data.token,
        user: data.user,
        rooms: data.rooms || [],
        blockedWords: data.blockedWords || [],
        room: activeRoom,
        keyBundle,
      });
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (e) => {
    if (e.key === 'Enter') handleSubmit();
  };

  const fillAdminDemo = () => {
    setMode('login');
    setUsername('admin');
    setPassword('admin123');
    setError('');
  };

  return (
    <div className="login-page">
      <div className="orb orb-1" />
      <div className="orb orb-2" />
      <div className="orb orb-3" />
      <div className="grid-overlay" />

      <div className="login-card">
        <div className="login-brand">
          <div className="brand-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="brand-name">KRCC</span>
          <span className={`conn-pill ${connected ? 'on' : 'off'}`}>
            <span className="conn-dot" />
            {connected ? 'live' : 'connecting'}
          </span>
        </div>

        <h1 className="login-heading">
          {mode === 'login' ? <>Welcome<br />back</> : <>Create<br />account</>}
        </h1>
        <p className="login-sub">
          {mode === 'login'
            ? 'Sign in for E2EE private chats, friends & rooms.'
            : 'Register to get your ECDH encryption keys.'}
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => { setMode('login'); setError(''); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => { setMode('register'); setError(''); }}
          >
            Create Account
          </button>
        </div>

        <div className="login-fields">
          <div className="field-group">
            <label className="field-label">Username</label>
            <input
              className="field-input"
              type="text"
              placeholder="e.g. Shivam"
              value={username}
              onChange={(e) => { setUsername(e.target.value); setError(''); }}
              onKeyDown={handleKey}
              maxLength={20}
              autoFocus
            />
          </div>

          <div className="field-group">
            <div className="label-row">
              <label className="field-label">Password</label>
              <button
                type="button"
                className="demo-admin-btn"
                onClick={fillAdminDemo}
                title="Fill default admin credentials (admin / admin123)"
              >
                Demo Admin
              </button>
            </div>
            <div className="pass-wrap">
              <input
                className="field-input pass-input"
                type={showPass ? 'text' : 'password'}
                placeholder="Enter password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                onKeyDown={handleKey}
                maxLength={64}
              />
              <button
                type="button"
                className="pass-toggle"
                onClick={() => setShowPass((v) => !v)}
              >
                {showPass ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Starting Room</label>
            <div className="room-chips">
              {PRESET_ROOMS.map((r) => (
                <button
                  type="button"
                  key={r}
                  className={`room-chip ${!useCustom && room === r ? 'active' : ''}`}
                  onClick={() => { setRoom(r); setUseCustom(false); setError(''); }}
                >
                  #{r}
                </button>
              ))}
              <button
                type="button"
                className={`room-chip custom-chip ${useCustom ? 'active' : ''}`}
                onClick={() => { setUseCustom(true); setError(''); }}
              >
                + custom
              </button>
            </div>
            {useCustom && (
              <input
                className="field-input mt-8"
                type="text"
                placeholder="room name..."
                value={customRoom}
                onChange={(e) => { setCustomRoom(e.target.value); setError(''); }}
                onKeyDown={handleKey}
                maxLength={30}
              />
            )}
          </div>

          {error && <p className="field-error">{error}</p>}

          <button
            type="button"
            className={`join-btn ${loading ? 'loading' : ''} ${!username.trim() || !password ? 'disabled' : ''}`}
            onClick={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <span className="btn-loader" />
            ) : (
              <>
                <span>{mode === 'login' ? 'Sign In & Enter' : 'Register & Enter'}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </>
            )}
          </button>
        </div>

        <p className="login-note">
          🔒 Private chats &amp; DMs are <strong>End-to-End Encrypted</strong> (ECDH + AES-GCM)
        </p>
      </div>
    </div>
  );
}
