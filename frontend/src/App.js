import React, { useState, useEffect, useCallback } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { ensureKeyPair, keysMatch } from './crypto';
import Login from './Login';
import CompleteProfile from './CompleteProfile';
import ChatRoom from './ChatRoom';
import AdminPanel from './AdminPanel';
import './App.css';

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
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [session, setSession] = useState(null); // { token, user, rooms, blockedWords, room, keyBundle }
  const [view, setView] = useState('chat'); // 'chat' | 'admin'
  const [booting, setBooting] = useState(true);

  const connectSocketSession = useCallback((token, room, publicKeyJwk) => {
    const payloads = [
      { type: 'AUTH', token, publicKey: publicKeyJwk || null },
      { type: 'JOIN', room: room || 'general' },
    ];
    socket.setRejoinPayloads(payloads);
    socket.send(payloads[0]);
    socket.send(payloads[1]);
  }, []);

  // Restore tab-scoped session on reload (supports independent accounts per tab!)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('resetToken')) {
      setBooting(false);
      return;
    }
    const savedToken = sessionStorage.getItem('krcc_token');
    const savedRoom = sessionStorage.getItem('krcc_room') || 'general';
    if (!savedToken) {
      setBooting(false);
      return;
    }

    (async () => {
      try {
        const data = await apiFetch('/api/auth/me', { token: savedToken });
        const keyBundle = await ensureKeyPair(data.user.username);
        if (keyBundle?.publicKeyJwk && !keysMatch(keyBundle.publicKeyJwk, data.user.publicKey)) {
          await apiFetch('/api/auth/public-key', {
            method: 'POST',
            token: savedToken,
            body: { publicKey: keyBundle.publicKeyJwk },
          }).catch(() => {});
        }
        // Only connect chat WebSocket AFTER profile is completed!
        if (data.user.profileCompleted !== false) {
          connectSocketSession(savedToken, savedRoom, keyBundle?.publicKeyJwk);
        }
        setSession({
          token: savedToken,
          user: data.user,
          rooms: data.rooms || [],
          blockedWords: data.blockedWords || [],
          room: savedRoom,
          keyBundle,
        });
      } catch {
        sessionStorage.removeItem('krcc_token');
        sessionStorage.removeItem('krcc_room');
      } finally {
        setBooting(false);
      }
    })();
  }, [connectSocketSession]);

  const handleLogout = useCallback(() => {
    const savedToken = sessionStorage.getItem('krcc_token');
    if (savedToken) {
      apiFetch('/api/auth/logout', { method: 'POST', token: savedToken }).catch(() => {});
    }
    socket.clearRejoinPayloads();
    socket.send({ type: 'LOGOUT' });
    sessionStorage.removeItem('krcc_token');
    sessionStorage.removeItem('krcc_room');
    setSession(null);
    setView('chat');
  }, []);

  useEffect(() => {
    const offForce = socket.on('FORCE_LOGOUT', (d) => {
      alert(d.reason || 'You have been logged out.');
      handleLogout();
    });
    const offRole = socket.on('ROLE_UPDATED', (d) => {
      setSession((prev) => (prev ? { ...prev, user: { ...prev.user, role: d.role } } : prev));
    });
    const offProfile = socket.on('PROFILE_INCOMPLETE', () => {
      setSession((prev) => (prev ? { ...prev, user: { ...prev.user, profileCompleted: false } } : prev));
    });
    return () => {
      offForce();
      offRole();
      offProfile();
    };
  }, [handleLogout]);

  const handleLogin = (authData) => {
    sessionStorage.setItem('krcc_token', authData.token);
    sessionStorage.setItem('krcc_room', authData.room);
    if (authData.user?.profileCompleted !== false) {
      connectSocketSession(authData.token, authData.room, authData.keyBundle?.publicKeyJwk);
    }
    setSession(authData);
    setView('chat');
  };

  const handleProfileCompleted = (authData) => {
    sessionStorage.setItem('krcc_token', authData.token);
    sessionStorage.setItem('krcc_room', authData.room);
    connectSocketSession(authData.token, authData.room, authData.keyBundle?.publicKeyJwk);
    setSession(authData);
    setView('chat');
  };

  const handleRoomChange = (newRoom) => {
    sessionStorage.setItem('krcc_room', newRoom);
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
      <div
        style={{
          minHeight: '100vh',
          background: '#0e1014',
          color: '#949eb0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13.5,
          fontFamily: "'Inter', 'Plus Jakarta Sans', system-ui, sans-serif",
        }}
      >
        Restoring encrypted session…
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

  return (
    <ErrorBoundary>
      <ChatRoom
        token={session.token}
        currentUser={session.user}
        initialRooms={session.rooms}
        initialBlockedWords={session.blockedWords}
        room={session.room}
        keyBundle={session.keyBundle}
        onSwitchRoom={handleRoomChange}
        onOpenAdmin={() => setView('admin')}
        onLogout={handleLogout}
      />
    </ErrorBoundary>
  );
}
