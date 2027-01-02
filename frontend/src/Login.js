import React, { useState, useEffect, useRef, useCallback } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { ensureKeyPair } from './crypto';
import { IcoLock } from './Icons';
import KrccLogo from './KrccLogo';
import LegalModal from './LegalModal';
import { useBranding } from './branding';
import { validatePassword, PasswordStrengthHint } from './passwordPolicy';
import './Login.css';

const PRESET_ROOMS = ['general', 'dev-talk', 'design', 'gaming', 'random'];
const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

export default function Login({ onLogin }) {
  const { branding } = useBranding();
  // mode: 'login' | 'register' | 'verify' | 'forgot' | 'reset'
  const [mode, setMode] = useState('login');

  // Shared / Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Register fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('Male');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Verify / Reset OTP or Reset Link Token fields
  const [pendingEmail, setPendingEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [twoFaState, setTwoFaState] = useState({ username: '', challengeToken: '', maskedEmail: '' });
  const [twoFaCode, setTwoFaCode] = useState('');

  // Room picker
  const [room, setRoom] = useState('general');
  const [customRoom, setCustomRoom] = useState('');
  const [useCustom, setUseCustom] = useState(false);

  // Status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [connected, setConnected] = useState(socket._connected);

  // Google Identity Services
  const [googleClientId, setGoogleClientId] = useState('');
  const [legalTab, setLegalTab] = useState(null);
  const googleBtnRef = useRef(null);
  const activeRoomRef = useRef('general');

  useEffect(() => {
    const syncHash = () => {
      const h = (window.location.hash || '').toLowerCase();
      if (h === '#privacy') setLegalTab('privacy');
      else if (h === '#terms') setLegalTab('terms');
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  useEffect(() => {
    const off1 = socket.on('_connected', () => setConnected(true));
    const off2 = socket.on('_disconnected', () => setConnected(false));
    return () => { off1(); off2(); };
  }, []);

  useEffect(() => {
    apiFetch('/api/auth/config')
      .then((res) => { if (res?.googleClientId) setGoogleClientId(res.googleClientId); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tok = params.get('resetToken');
    const mail = params.get('email');
    if (tok && mail) {
      setResetToken(tok);
      setPendingEmail(mail);
      setMode('reset');
      setInfo(`Verified reset link opened for ${mail}. Set your new password below.`);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const activeRoom = useCustom ? customRoom.trim() : room;
  activeRoomRef.current = activeRoom || 'general';

  const finishAuth = useCallback((data) => {
    onLogin({
      token: data.token,
      user: data.user,
      rooms: data.rooms || [],
      blockedWords: data.blockedWords || [],
      room: activeRoomRef.current || 'general',
      keyBundle: data._keyBundle || null,
    });
  }, [onLogin]);

  const handleGoogleCredential = useCallback(async (response) => {
    const credential = response?.credential;
    if (!credential) return;
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/google', {
        method: 'POST',
        body: { credential },
      });
      // For returning users with completed profiles, sync E2EE keys immediately
      // For 1st-time Google users, CompleteProfile will generate keys under their chosen username
      let userKeyBundle = null;
      if (!data.needsProfileCompletion && data.user?.username) {
        userKeyBundle = await ensureKeyPair(data.user.username, (data.user.email || '').split('@')[0]);
        if (userKeyBundle?.publicKeyJwk && data.token) {
          apiFetch('/api/auth/public-key', {
            method: 'POST',
            token: data.token,
            body: { publicKey: userKeyBundle.publicKeyJwk },
          }).catch(() => {});
        }
      }
      finishAuth({ ...data, _keyBundle: userKeyBundle });
    } catch (err) {
      setError(err.message || 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  }, [finishAuth]);

  useEffect(() => {
    if (!googleClientId || !(mode === 'login' || mode === 'register')) return;
    let tries = 0;
    const mountBtn = () => {
      if (window.google?.accounts?.id && googleBtnRef.current) {
        try {
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: handleGoogleCredential,
            auto_select: false,
          });
          googleBtnRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(googleBtnRef.current, {
            theme: 'filled_black',
            size: 'large',
            shape: 'pill',
            text: mode === 'register' ? 'signup_with' : 'continue_with',
            width: Math.min(340, Math.max(240, googleBtnRef.current.offsetWidth || 300)),
          });
        } catch {}
        return true;
      }
      return false;
    };
    if (mountBtn()) return;
    const timer = setInterval(() => {
      tries += 1;
      if (mountBtn() || tries > 20) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [googleClientId, mode, handleGoogleCredential]);

  const handleLogin = async () => {
    const id = identifier.trim();
    if (!id) return setError('Please enter your Gmail or username.');
    if (!password) return setError('Please enter your password.');
    if (!activeRoom) return setError('Please select or enter a room name.');

    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: id,
          password,
        },
      });
      if (data.requiresTwoFactor) {
        setTwoFaState({
          username: data.username || id,
          challengeToken: data.challengeToken || '',
          maskedEmail: data.maskedEmail || 'your email',
        });
        setTwoFaCode('');
        setMode('twofactor');
        setInfo(`2FA verification code sent to ${data.maskedEmail || 'your Gmail'}.`);
        return;
      }
      const canonicalUsername = data.user?.username || id.split('@')[0];
      const legacyAlias = id.includes('@') ? id.split('@')[0] : null;
      const userKeyBundle = await ensureKeyPair(canonicalUsername, legacyAlias);
      if (userKeyBundle?.publicKeyJwk && data.token) {
        apiFetch('/api/auth/public-key', {
          method: 'POST',
          token: data.token,
          body: { publicKey: userKeyBundle.publicKeyJwk },
        }).catch(() => {});
      }
      finishAuth({ ...data, _keyBundle: userKeyBundle });
    } catch (err) {
      if (err.message?.toLowerCase().includes('not verified')) {
        setPendingEmail(id.includes('@') ? id : '');
        setMode('verify');
        setInfo('Enter the 6-digit OTP sent to your Gmail, or click Resend OTP.');
      }
      setError(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFa = async () => {
    const clean = twoFaCode.trim();
    if (!clean) return setError('Enter the 6-digit email OTP or a backup recovery code.');
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login/verify-2fa', {
        method: 'POST',
        body: {
          username: twoFaState.username,
          challengeToken: twoFaState.challengeToken,
          code: clean,
        },
      });
      const canonicalUsername = data.user?.username || twoFaState.username;
      const userKeyBundle = await ensureKeyPair(canonicalUsername);
      if (userKeyBundle?.publicKeyJwk && data.token) {
        apiFetch('/api/auth/public-key', {
          method: 'POST',
          token: data.token,
          body: { publicKey: userKeyBundle.publicKeyJwk },
        }).catch(() => {});
      }
      finishAuth({ ...data, _keyBundle: userKeyBundle });
    } catch (err) {
      setError(err.message || '2FA verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendTwoFa = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login/resend-2fa', {
        method: 'POST',
        body: {
          username: twoFaState.username,
          challengeToken: twoFaState.challengeToken,
        },
      });
      setInfo(`New 2FA code sent to ${data.maskedEmail || twoFaState.maskedEmail}.`);
    } catch (err) {
      setError(err.message || 'Could not resend 2FA code.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    const cleanName = fullName.trim();
    const cleanUser = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) return setError('Please enter your full name.');
    if (cleanUser.length < 2) return setError('Username must be at least 2 characters.');
    if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(cleanEmail)) {
      return setError('Please enter a valid @gmail.com address.');
    }
    if (!dob) return setError('Please select your Date of Birth.');
    if (!gender) return setError('Please select your gender.');
    const pwErr = validatePassword(password, username);
    if (pwErr) return setError(pwErr);
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setError('');
    setInfo('');
    setLoading(true);
    try {
      const keyBundle = await ensureKeyPair(cleanUser);
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: {
          name: cleanName,
          username: cleanUser,
          email: cleanEmail,
          dob,
          gender,
          password,
          confirmPassword,
          publicKey: keyBundle?.publicKeyJwk || null,
        },
      });
      setPendingEmail(data.email || cleanEmail);
      setOtp('');
      setMode('verify');
      setInfo(data.message || `Verification OTP sent to ${cleanEmail}.`);
      if (data.emailSent === false) {
        setError(data.message);
      }
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const targetEmail = (pendingEmail || email || identifier).trim();
    if (!targetEmail) return setError('Please enter your Gmail address.');
    if (!otp.trim() || otp.trim().length !== 6) return setError('Enter the 6-digit OTP code.');

    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        body: {
          email: targetEmail,
          otp: otp.trim(),
        },
      });
      const canonicalUsername = data.user?.username || username.trim() || targetEmail.split('@')[0];
      const userKeyBundle = await ensureKeyPair(canonicalUsername, targetEmail.split('@')[0]);
      if (userKeyBundle?.publicKeyJwk && data.token) {
        apiFetch('/api/auth/public-key', {
          method: 'POST',
          token: data.token,
          body: { publicKey: userKeyBundle.publicKeyJwk },
        }).catch(() => {});
      }
      finishAuth({ ...data, _keyBundle: userKeyBundle });
    } catch (err) {
      setError(err.message || 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    const targetEmail = (pendingEmail || email || identifier).trim();
    if (!targetEmail) return setError('Enter your Gmail address first.');
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/resend-otp', {
        method: 'POST',
        body: { email: targetEmail },
      });
      setInfo(data.message || 'OTP resent!');
    } catch (err) {
      setError(err.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSend = async () => {
    const targetEmail = (pendingEmail || identifier).trim().toLowerCase();
    if (!targetEmail.includes('@')) return setError('Enter your registered Gmail address.');
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: targetEmail },
      });
      setPendingEmail(targetEmail);
      setOtp('');
      setMode('reset');
      setInfo(data.message || 'Reset OTP sent to your Gmail.');
    } catch (err) {
      setError(err.message || 'Could not send reset OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetToken && !otp.trim()) return setError('Enter the 6-digit OTP.');
    const resetPwErr = validatePassword(newPassword);
    if (resetPwErr) return setError(resetPwErr);
    if (newPassword !== confirmNewPassword) return setError('Passwords do not match.');

    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: {
          email: pendingEmail,
          ...(resetToken ? { resetToken } : { otp: otp.trim() }),
          newPassword,
          confirmPassword: confirmNewPassword,
        },
      });
      setResetToken('');
      setMode('login');
      setIdentifier(pendingEmail);
      setPassword('');
      setInfo(data.message || 'Password reset! You can now sign in.');
    } catch (err) {
      setError(err.message || 'Reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (e) => {
    if (e.key !== 'Enter') return;
    if (mode === 'login') handleLogin();
    if (mode === 'register') handleRegister();
    if (mode === 'verify') handleVerifyOtp();
    if (mode === 'forgot') handleForgotSend();
    if (mode === 'reset') handleResetPassword();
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
            <KrccLogo size={38} />
          </div>
          <span className="brand-name">{branding?.shortName || 'KRCC'}</span>
          <span className={`conn-pill ${connected ? 'on' : 'off'}`}>
            <span className="conn-dot" />
            {connected ? 'live' : 'connecting'}
          </span>
        </div>

        <h1 className="login-heading">
          {mode === 'login' && 'Welcome back'}
          {mode === 'twofactor' && 'Two-Factor Check'}
          {mode === 'register' && 'Create account'}
          {mode === 'verify' && 'Verify Gmail'}
          {mode === 'forgot' && 'Reset password'}
          {mode === 'reset' && 'Set new password'}
        </h1>
        <p className="login-sub">
          {mode === 'login' && 'Verified Gmail login for rooms, encrypted DMs, posts & calls.'}
          {mode === 'twofactor' && `Enter the 6-digit code sent to ${twoFaState.maskedEmail || 'your email'}, or a recovery backup code.`}
          {mode === 'register' && 'Sign up with Gmail — OTP verification required to enter.'}
          {mode === 'verify' && 'Enter the 6-digit OTP sent to your Gmail address.'}
          {mode === 'forgot' && 'Enter your Gmail address to receive a reset OTP.'}
          {mode === 'reset' && `Enter the OTP sent to ${pendingEmail}.`}
        </p>

        {(mode === 'login' || mode === 'register') && (
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => { setMode('login'); setError(''); setInfo(''); }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => { setMode('register'); setError(''); setInfo(''); }}
            >
              Create Account
            </button>
          </div>
        )}

        <div className="login-fields">
          {mode === 'twofactor' && (
            <div className="field-group">
              <label className="field-label">6-digit OTP or Backup Code</label>
              <input
                className="field-input"
                type="text"
                autoFocus
                placeholder="e.g. 123456 or ABCD-EFGH"
                value={twoFaCode}
                onChange={(e) => setTwoFaCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleVerifyTwoFa(); }}
                maxLength={16}
                style={{ letterSpacing: '0.14em', textAlign: 'center', fontWeight: 600 }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => { setMode('login'); setTwoFaCode(''); setError(''); setInfo(''); }}
                >
                  ← Back to Sign In
                </button>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={handleResendTwoFa}
                  disabled={loading}
                >
                  Resend Code
                </button>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <>
              <div className="field-group">
                <label className="field-label">Gmail or Username</label>
                <input
                  className="field-input"
                  type="text"
                  placeholder="yourname@gmail.com or username"
                  value={identifier}
                  onChange={(e) => { setIdentifier(e.target.value); setError(''); }}
                  onKeyDown={handleKey}
                  autoFocus
                />
              </div>

              <div className="field-group">
                <div className="label-row">
                  <label className="field-label">Password</label>
                  <button type="button" className="link-mini-btn" onClick={() => { setMode('forgot'); setPendingEmail(identifier.includes('@') ? identifier : ''); setError(''); setInfo(''); }}>
                    Forgot password?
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
                  />
                  <button type="button" className="pass-toggle" onClick={() => setShowPass((v) => !v)}>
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
                      onClick={() => { setRoom(r); setUseCustom(false); }}
                    >
                      #{r}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`room-chip custom-chip ${useCustom ? 'active' : ''}`}
                    onClick={() => setUseCustom(true)}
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
                    onChange={(e) => setCustomRoom(e.target.value)}
                    onKeyDown={handleKey}
                    maxLength={30}
                  />
                )}
              </div>
            </>
          )}

          {mode === 'register' && (
            <>
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label">Full Name</label>
                  <input
                    className="field-input"
                    type="text"
                    placeholder="Shivam Kumar"
                    value={fullName}
                    onChange={(e) => { setFullName(e.target.value); setError(''); }}
                    maxLength={50}
                    autoFocus
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Username</label>
                  <input
                    className="field-input"
                    type="text"
                    placeholder="shivam_173"
                    value={username}
                    onChange={(e) => { setUsername(e.target.value); setError(''); }}
                    maxLength={20}
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Gmail Address</label>
                <input
                  className="field-input"
                  type="email"
                  placeholder="yourname@gmail.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                />
              </div>

              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label">Date of Birth</label>
                  <input
                    className="field-input"
                    type="date"
                    value={dob}
                    onChange={(e) => { setDob(e.target.value); setError(''); }}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Gender</label>
                  <select
                    className="field-input"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                  >
                    {GENDERS.map((g) => (
                      <option key={g} value={g} style={{ background: '#111318', color: '#e8eaf0' }}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label">Password</label>
                  <input
                    className="field-input"
                    type={showPass ? 'text' : 'password'}
                    placeholder="Min 8 chars, strong"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Re-enter Password</label>
                  <input
                    className="field-input"
                    type={showPass ? 'text' : 'password'}
                    placeholder="Confirm"
                    value={confirmPassword}
                    onChange={(e) => { setConfirmPassword(e.target.value); setError(''); }}
                    onKeyDown={handleKey}
                  />
                </div>
              </div>
              <PasswordStrengthHint password={password} username={username} />

              <label className="chk-inline">
                <input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
                <span>Show passwords</span>
              </label>
            </>
          )}

          {mode === 'verify' && (
            <>
              <div className="field-group">
                <label className="field-label">Gmail Address</label>
                <input
                  className="field-input"
                  type="email"
                  placeholder="yourname@gmail.com"
                  value={pendingEmail}
                  onChange={(e) => setPendingEmail(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">6-Digit OTP Code</label>
                <input
                  className="field-input otp-input"
                  type="text"
                  maxLength={6}
                  placeholder="••••••"
                  value={otp}
                  onChange={(e) => { setOtp(e.target.value.replace(/\D/g, '')); setError(''); }}
                  onKeyDown={handleKey}
                  autoFocus
                />
              </div>
              <div className="label-row">
                <button type="button" className="link-mini-btn" onClick={handleResendOtp} disabled={loading}>
                  Resend OTP
                </button>
                <button type="button" className="link-mini-btn" onClick={() => { setMode('login'); setError(''); setInfo(''); }}>
                  ← Back to Sign In
                </button>
              </div>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <div className="field-group">
                <label className="field-label">Registered Gmail Address</label>
                <input
                  className="field-input"
                  type="email"
                  placeholder="yourname@gmail.com"
                  value={pendingEmail}
                  onChange={(e) => { setPendingEmail(e.target.value); setError(''); }}
                  onKeyDown={handleKey}
                  autoFocus
                />
              </div>
              <button type="button" className="link-mini-btn" onClick={() => { setMode('login'); setError(''); setInfo(''); }}>
                ← Back to Sign In
              </button>
            </>
          )}

          {mode === 'reset' && (
            <>
              {!resetToken && (
                <div className="field-group">
                  <label className="field-label">6-Digit Reset OTP</label>
                  <input
                    className="field-input otp-input"
                    type="text"
                    maxLength={6}
                    placeholder="••••••"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    autoFocus
                  />
                </div>
              )}
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label">New Password</label>
                  <input
                    className="field-input"
                    type="password"
                    placeholder="Min 8 chars, strong"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Re-enter Password</label>
                  <input
                    className="field-input"
                    type="password"
                    placeholder="Confirm"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    onKeyDown={handleKey}
                  />
                </div>
              </div>
              <PasswordStrengthHint password={newPassword} username={username} />
              <button type="button" className="link-mini-btn" onClick={() => { setMode('login'); setError(''); setInfo(''); }}>
                ← Back to Sign In
              </button>
            </>
          )}

          {info && <p className="field-info">{info}</p>}
          {error && <p className="field-error">{error}</p>}

          <button
            type="button"
            className={`join-btn ${loading ? 'loading' : ''}`}
            onClick={() => {
              if (mode === 'login') handleLogin();
              else if (mode === 'twofactor') handleVerifyTwoFa();
              else if (mode === 'register') handleRegister();
              else if (mode === 'verify') handleVerifyOtp();
              else if (mode === 'forgot') handleForgotSend();
              else if (mode === 'reset') handleResetPassword();
            }}
            disabled={loading}
          >
            {loading ? (
              <span className="btn-loader" />
            ) : (
              <span>
                {mode === 'login' && 'Sign In & Enter →'}
                {mode === 'twofactor' && 'Verify 2FA & Sign In →'}
                {mode === 'register' && 'Create Account & Send OTP →'}
                {mode === 'verify' && 'Verify Gmail & Sign In →'}
                {mode === 'forgot' && 'Send Reset OTP →'}
                {mode === 'reset' && 'Reset Password →'}
              </span>
            )}
          </button>

          {(mode === 'login' || mode === 'register') && (
            <>
              <div className="google-divider"><span>or</span></div>
              {googleClientId ? (
                <div ref={googleBtnRef} className="google-btn-wrap" />
              ) : (
                <button
                  type="button"
                  className="google-fallback-btn"
                  onClick={() => setError('Google Sign-In is currently unavailable. Please sign in with your Gmail and password.')}
                >
                  <svg width="17" height="17" viewBox="0 0 48 48">
                    <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
                    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                    <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C41.1 35.4 44 30.2 44 24c0-1.3-.1-2.6-.4-3.9z" />
                  </svg>
                  <span>{mode === 'register' ? 'Sign up with Google' : 'Continue with Google'}</span>
                </button>
              )}
            </>
          )}
        </div>

        <p className="login-note icon-chip" style={{ justifyContent: 'center' }}>
          <IcoLock size={12} /> Verified Gmail Login · <strong>Encrypted DMs</strong> · Friends-Only Calls
        </p>
        <div className="login-legal-links">
          <button type="button" onClick={() => setLegalTab('privacy')}>Privacy Policy</button>
          <span>·</span>
          <button type="button" onClick={() => setLegalTab('terms')}>Terms of Service</button>
        </div>
      </div>

      <LegalModal
        open={Boolean(legalTab)}
        initialTab={legalTab || 'privacy'}
        onClose={() => {
          setLegalTab(null);
          if (window.location.hash === '#privacy' || window.location.hash === '#terms') {
            window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
          }
        }}
      />
    </div>
  );
}
