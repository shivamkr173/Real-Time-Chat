import React, { useState, useEffect, useCallback } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { ensureKeyPair, getCachedKeyPair, getAllLocalKeyBundles, saveSyncedKeyVault, keysMatch } from './crypto';
import Login from './Login';
import CompleteProfile from './CompleteProfile';
import ChatRoom from './ChatRoom';
import AdminPanel from './AdminPanel';
import KrccLogo from './KrccLogo';
import './App.css';

const SESSION_CACHE_KEY = 'krcc_session_cache';

function getStoredValue(key) {
  try {
    const fromLocal = localStorage.getItem(key);
    if (fromLocal !== null) return fromLocal;
    const fromSession = sessionStorage.getItem(key);
    if (fromSession !== null) {
      localStorage.setItem(key, fromSession);
      return fromSession;
    }
  } catch {}
  return null;
}

function setStoredValue(key, val) {
  try {
    localStorage.setItem(key, val);
    sessionStorage.setItem(key, val);
  } catch {}
}

function saveSessionCache({ user, rooms, blockedWords }) {
  try {
    setStoredValue(
      SESSION_CACHE_KEY,
      JSON.stringify({ user, rooms: rooms || [], blockedWords: blockedWords || [] })
    );
  } catch {}
}

function clearStoredSession() {
  try {
    localStorage.removeItem('krcc_token');
    localStorage.removeItem('krcc_room');
    localStorage.removeItem(SESSION_CACHE_KEY);
    sessionStorage.removeItem('krcc_token');
    sessionStorage.removeItem('krcc_room');
    sessionStorage.removeItem(SESSION_CACHE_KEY);
  } catch {}
}

function readCachedSession() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('resetToken')) return null;
    const savedToken = getStoredValue('krcc_token');
    if (!savedToken) return null;
    const raw = getStoredValue(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.user?.username) return null;
    const savedRoom = getStoredValue('krcc_room') || 'general';
    const keyBundle = getCachedKeyPair(parsed.user.username);
    return {
      token: savedToken,
      user: parsed.user,
      rooms: parsed.rooms || [],
      blockedWords: parsed.blockedWords || [],
      room: savedRoom,
      keyBundle,
    };
  } catch {
    return null;
  }
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#0e1014',
            color: '#f1f3f6',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            textAlign: 'center',
            fontFamily: "'Inter', 'Plus Jakarta Sans', system-ui, sans-serif",
            gap: 14,
          }}
        >
          <h2 style={{ margin: 0, fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 700 }}>Something went wrong</h2>
          <p style={{ color: '#949eb0', maxWidth: 420, margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
            {String(this.state.error?.message || this.state.error)}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              onClick={() => this.setState({ error: null })}
              style={{
                background: 'rgba(255,255,255,0.08)',
                color: '#f1f3f6',
                border: '1px solid rgba(255,255,255,0.16)',
                padding: '10px 20px',
                borderRadius: 11,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: "'Plus Jakarta Sans', sans-serif",
              }}
            >
              Try Again
            </button>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: 'linear-gradient(135deg, #2dd4bf 0%, #14b8a6 100%)',
                color: '#06211e',
                border: 'none',
                padding: '10px 22px',
                borderRadius: 11,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: "'Plus Jakarta Sans', sans-serif",
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [initialBoot] = useState(() => {
    const cached = readCachedSession();
    const params = new URLSearchParams(window.location.search);
    const hasToken = !params.get('resetToken') && Boolean(getStoredValue('krcc_token'));
    return { cached, booting: Boolean(hasToken && !cached) };
  });
  const [session, setSession] = useState(initialBoot.cached); // { token, user, rooms, blockedWords, room, keyBundle }
  const [view, setView] = useState('chat'); // 'chat' | 'admin'
  const [booting, setBooting] = useState(initialBoot.booting);
  const [initialJoinCode, setInitialJoinCode] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.get('join') ? p.get('join').trim().toUpperCase() : null;
    } catch {
      return null;
    }
  });

  const handleClearJoinCode = useCallback(() => {
    setInitialJoinCode(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('join')) {
        url.searchParams.delete('join');
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      }
    } catch {}
  }, []);

  const connectSocketSession = useCallback((token, room, publicKeyJwk) => {
    const payloads = [
      { type: 'AUTH', token, publicKey: publicKeyJwk || null },
      { type: 'JOIN', room: room || 'general' },
    ];
    socket.setRejoinPayloads(payloads);
    socket.send(payloads[0]);
    socket.send(payloads[1]);
  }, []);

  const syncKeyVault = useCallback(async (token, username, fallbackBundle) => {
    try {
      const localBundles = getAllLocalKeyBundles();
      const res = await apiFetch('/api/auth/e2ee-key-vault', {
        method: 'POST',
        token,
        body: { primaryBundle: fallbackBundle || null, localBundles },
      });
      if (res?.primaryBundle) {
        saveSyncedKeyVault(username, res.primaryBundle, res.historyBundles || []);
        try { window.dispatchEvent(new CustomEvent('krcc:keys-synced')); } catch {}
        return res.primaryBundle;
      }
    } catch {}
    return fallbackBundle;
  }, []);

  // Restore persistent browser login instantly from localStorage & verify silently in background
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('resetToken')) {
      setBooting(false);
      return undefined;
    }
    const savedToken = getStoredValue('krcc_token');
    const savedRoom = getStoredValue('krcc_room') || 'general';
    if (!savedToken) {
      setBooting(false);
      return undefined;
    }

    let cancelled = false;
    let connectedEarly = false;
    const cached = initialBoot.cached;
    if (cached && cached.user.profileCompleted !== false && cached.keyBundle?.publicKeyJwk) {
      connectSocketSession(savedToken, savedRoom, cached.keyBundle.publicKeyJwk);
      connectedEarly = true;
    }

    (async () => {
      try {
        const data = await apiFetch('/api/auth/me', { token: savedToken });
        const localBundle = await ensureKeyPair(data.user.username);
        const keyBundle = await syncKeyVault(savedToken, data.user.username, localBundle);
        if (keyBundle?.publicKeyJwk && !keysMatch(keyBundle.publicKeyJwk, data.user.publicKey)) {
          await apiFetch('/api/auth/public-key', {
            method: 'POST',
            token: savedToken,
            body: { publicKey: keyBundle.publicKeyJwk },
          }).catch(() => {});
        }
        if (cancelled) return;
        const freshSession = {
          token: savedToken,
          user: data.user,
          rooms: data.rooms || [],
          blockedWords: data.blockedWords || [],
          room: savedRoom,
          keyBundle,
        };
        saveSessionCache(freshSession);
        // Only connect chat WebSocket AFTER profile is completed; avoid duplicate AUTH if connected early with same key
        if (data.user.profileCompleted !== false) {
          const sameKey = connectedEarly && keysMatch(cached?.keyBundle?.publicKeyJwk, keyBundle?.publicKeyJwk);
          if (!sameKey) {
            connectSocketSession(savedToken, savedRoom, keyBundle?.publicKeyJwk);
          }
        } else if (connectedEarly) {
          socket.clearRejoinPayloads();
          socket.send({ type: 'LOGOUT' });
        }
        setSession(freshSession);
      } catch (err) {
        if (cancelled) return;
        if (err?.status === 401 || err?.status === 403 || !cached) {
          clearStoredSession();
          socket.clearRejoinPayloads();
          if (connectedEarly) socket.send({ type: 'LOGOUT' });
          setSession(null);
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connectSocketSession, initialBoot.cached, syncKeyVault]);

  const handleLogout = useCallback(() => {
    const savedToken = getStoredValue('krcc_token');
    if (savedToken) {
      apiFetch('/api/auth/logout', { method: 'POST', token: savedToken }).catch(() => {});
    }
    socket.clearRejoinPayloads();
    socket.send({ type: 'LOGOUT' });
    clearStoredSession();
    setSession(null);
    setView('chat');
  }, []);

  useEffect(() => {
    const offForce = socket.on('FORCE_LOGOUT', (d) => {
      alert(d.reason || 'You have been logged out.');
      handleLogout();
    });
    const offRole = socket.on('ROLE_UPDATED', (d) => {
      setSession((prev) => {
        if (!prev) return prev;
        const next = { ...prev, user: { ...prev.user, role: d.role } };
        saveSessionCache(next);
        return next;
      });
    });
    const offProfile = socket.on('PROFILE_INCOMPLETE', () => {
      setSession((prev) => {
        if (!prev) return prev;
        const next = { ...prev, user: { ...prev.user, profileCompleted: false } };
        saveSessionCache(next);
        return next;
      });
    });
    return () => {
      offForce();
      offRole();
      offProfile();
    };
  }, [handleLogout]);

  const applyVaultOnAuth = async (authData) => {
    if (!authData?.token || !authData?.user?.username) return;
    const synced = await syncKeyVault(authData.token, authData.user.username, authData.keyBundle);
    if (synced && !keysMatch(synced.publicKeyJwk, authData.keyBundle?.publicKeyJwk)) {
      const updated = { ...authData, keyBundle: synced };
      saveSessionCache(updated);
      setSession((prev) => (prev?.token === authData.token ? updated : prev));
      if (authData.user?.profileCompleted !== false) {
        connectSocketSession(authData.token, authData.room, synced.publicKeyJwk);
      }
    }
  };

  const handleLogin = (authData) => {
    setStoredValue('krcc_token', authData.token);
    setStoredValue('krcc_room', authData.room);
    saveSessionCache(authData);
    if (authData.user?.profileCompleted !== false) {
      connectSocketSession(authData.token, authData.room, authData.keyBundle?.publicKeyJwk);
    }
    setSession(authData);
    setView('chat');
    applyVaultOnAuth(authData);
  };

  const handleProfileCompleted = (authData) => {
    setStoredValue('krcc_token', authData.token);
    setStoredValue('krcc_room', authData.room);
    saveSessionCache(authData);
    connectSocketSession(authData.token, authData.room, authData.keyBundle?.publicKeyJwk);
    setSession(authData);
    setView('chat');
    applyVaultOnAuth(authData);
  };

  const handleRoomChange = (newRoom) => {
    setStoredValue('krcc_room', newRoom);
    setSession((prev) => {
      if (!prev) return prev;
      socket.setRejoinPayloads([
        { type: 'AUTH', token: prev.token, publicKey: prev.keyBundle?.publicKeyJwk || null },
        { type: 'JOIN', room: newRoom },
      ]);
      socket.send({ type: 'JOIN', room: newRoom });
      return { ...prev, room: newRoom };
    });
  };

  if (booting) {
    return (
      <div className="krcc-boot-loader" aria-label="Loading">
        <div className="krcc-boot-mark">
          <div className="krcc-boot-ring" />
          <div className="krcc-boot-icon">
            <KrccLogo size={48} />
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <ErrorBoundary>
        <Login onLogin={handleLogin} />
      </ErrorBoundary>
    );
  }

  // Mandatory gate for 1st-time Google sign-up users: must complete profile before anything else!
  if (session.user.profileCompleted === false) {
    return (
      <ErrorBoundary>
        <CompleteProfile
          token={session.token}
          user={session.user}
          room={session.room}
          onComplete={handleProfileCompleted}
          onLogout={handleLogout}
        />
      </ErrorBoundary>
    );
  }

  if (view === 'admin' && session.user.role === 'admin') {
    return (
      <ErrorBoundary>
        <AdminPanel
          token={session.token}
          currentUser={session.user}
          onBackToChat={() => setView('chat')}
          onLogout={handleLogout}
        />
      </ErrorBoundary>
    );
  }

  const handleUserUpdate = (nextUser) => {
    if (!nextUser) return;
    setSession((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, user: { ...prev.user, ...nextUser } };
      saveSessionCache(merged);
      return merged;
    });
  };

  return (
    <ErrorBoundary>
      <ChatRoom
        token={session.token}
        currentUser={session.user}
        initialRooms={session.rooms}
        initialBlockedWords={session.blockedWords}
        room={session.room}
        keyBundle={session.keyBundle}
        initialJoinCode={initialJoinCode}
        onClearJoinCode={handleClearJoinCode}
        onUserUpdate={handleUserUpdate}
        onSwitchRoom={handleRoomChange}
        onOpenAdmin={() => setView('admin')}
        onLogout={handleLogout}
      />
    </ErrorBoundary>
  );
}
