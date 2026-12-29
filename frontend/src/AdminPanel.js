import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import './AdminPanel.css';

export default function AdminPanel({ token, currentUser, onBackToChat, onLogout }) {
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState('all'); // all | online | admin | banned
  const [logFilter, setLogFilter] = useState('');

  // Forms
  const [announceText, setAnnounceText] = useState('');
  const [announceRoom, setAnnounceRoom] = useState('ALL');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPrivate, setNewRoomPrivate] = useState(false);
  const [newWord, setNewWord] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const loadOverview = useCallback(async () => {
    try {
      setError('');
      const res = await apiFetch('/api/admin/overview', { token });
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleBanToggle = async (u) => {
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(u.username)}/ban`, {
        method: 'POST',
        token,
        body: { banned: !u.banned },
      });
      showToast(`${u.username} ${!u.banned ? 'banned' : 'unbanned'}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRoleToggle = async (u) => {
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(u.username)}/role`, {
        method: 'POST',
        token,
        body: { role: nextRole },
      });
      showToast(`${u.username} is now ${nextRole}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleKick = async (username) => {
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(username)}/kick`, {
        method: 'POST',
        token,
      });
      showToast(`Kicked ${username} from active room`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (username) => {
    if (!window.confirm(`Delete user "${username}" permanently?`)) return;
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(username)}`, {
        method: 'DELETE',
        token,
      });
      showToast(`Deleted user ${username}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      await apiFetch('/api/admin/rooms', {
        method: 'POST',
        token,
        body: { name: newRoomName.trim(), isPrivate: newRoomPrivate },
      });
      setNewRoomName('');
      setNewRoomPrivate(false);
      showToast('Room created');
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteRoom = async (roomName) => {
    if (!window.confirm(`Delete room #${roomName}?`)) return;
    try {
      await apiFetch(`/api/admin/rooms/${encodeURIComponent(roomName)}`, {
        method: 'DELETE',
        token,
      });
      showToast(`Deleted #${roomName}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAnnounce = async (e) => {
    e.preventDefault();
    if (!announceText.trim()) return;
    try {
      await apiFetch('/api/admin/announce', {
        method: 'POST',
        token,
        body: { text: announceText.trim(), room: announceRoom },
      });
      setAnnounceText('');
      showToast('Announcement broadcasted!');
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddWord = async (e) => {
    e.preventDefault();
    const w = newWord.trim().toLowerCase();
    if (!w || !data) return;
    const updated = [...new Set([...data.blockedWords, w])];
    try {
      await apiFetch('/api/admin/blocked-words', {
        method: 'POST',
        token,
        body: { words: updated },
      });
      setNewWord('');
      showToast(`Added "${w}" to filter`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemoveWord = async (word) => {
    if (!data) return;
    const updated = data.blockedWords.filter((w) => w !== word);
    try {
      await apiFetch('/api/admin/blocked-words', {
        method: 'POST',
        token,
        body: { words: updated },
      });
      showToast(`Removed "${word}" from filter`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const filteredUsers = (data?.users || []).filter((u) => {
    if (userSearch && !u.username.toLowerCase().includes(userSearch.toLowerCase())) return false;
    if (userFilter === 'online' && !u.online) return false;
    if (userFilter === 'admin' && u.role !== 'admin') return false;
    if (userFilter === 'banned' && !u.banned) return false;
    return true;
  });

  const filteredLogs = (data?.auditLogs || []).filter((l) => {
    if (!logFilter) return true;
    const q = logFilter.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actor.toLowerCase().includes(q) ||
      l.target.toLowerCase().includes(q) ||
      l.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="admin-page">
      <header className="admin-header">
        <div className="admin-header-left">
          <button className="admin-back-btn" onClick={onBackToChat}>
            ← Back to Chat
          </button>
          <div className="admin-title-wrap">
            <span className="admin-badge">ADMIN PANEL</span>
            <h1>KRCC Control Center</h1>
          </div>
        </div>
        <div className="admin-header-right">
          <span className="admin-user-pill">🛡️ {currentUser.username}</span>
          <button className="admin-refresh-btn" onClick={loadOverview}>↻ Refresh</button>
          <button className="admin-logout-btn" onClick={onLogout}>Logout</button>
        </div>
      </header>

      {toast && <div className="admin-toast">{toast}</div>}
      {error && <div className="admin-error">{error}</div>}

      <nav className="admin-tabs">
        {[
          ['overview', '📊 Overview'],
          ['users', `👥 Users (${data?.users?.length || 0})`],
          ['rooms', `💬 Rooms (${data?.rooms?.length || 0})`],
          ['filter', `🛡️ Content Filter (${data?.blockedWords?.length || 0})`],
          ['logs', '📜 Audit Logs'],
        ].map(([key, label]) => (
          <button
            key={key}
            className={`admin-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="admin-main">
        {loading && !data ? (
          <div className="admin-loading">Loading Admin Dashboard...</div>
        ) : (
          <>
            {tab === 'overview' && data && (
              <div className="admin-section">
                <div className="stats-grid">
                  <div className="stat-card">
                    <span className="stat-label">Total Users</span>
                    <span className="stat-val">{data.stats.totalUsers}</span>
                    <span className="stat-sub" style={{ color: '#6bcb77' }}>✓ {data.stats.verifiedUsers ?? data.stats.totalUsers} verified</span>
                  </div>
                  <div className="stat-card green">
                    <span className="stat-label">Online Now</span>
                    <span className="stat-val">{data.stats.onlineUsers}</span>
                  </div>
                  <div className="stat-card cyan">
                    <span className="stat-label">Posts &amp; Highlights</span>
                    <span className="stat-val">{data.stats.totalPosts || 0}</span>
                    <span className="stat-sub" style={{ color: '#ffd93d' }}>⭐ {data.stats.highlightedPosts || 0} highlighted</span>
                  </div>
                  <div className="stat-card">
                    <span className="stat-label">Room Messages</span>
                    <span className="stat-val">{data.stats.totalRoomMessages}</span>
                  </div>
                  <div className="stat-card purple">
                    <span className="stat-label">Encrypted DMs (E2EE)</span>
                    <span className="stat-val">{data.stats.totalEncryptedDms}</span>
                    <span className="stat-sub">🔒 Ciphertext only — unreadable</span>
                  </div>
                  <div className="stat-card red">
                    <span className="stat-label">System Status</span>
                    <span className="stat-val" style={{ fontSize: 16 }}>{data.database || 'Active'}</span>
                    <span className="stat-sub" style={{ color: data.emailConfigured ? '#6bcb77' : '#ffd93d' }}>
                      {data.emailConfigured ? '📧 Gmail SMTP Active' : '⚠️ SMTP Not Set'}
                    </span>
                  </div>
                </div>

                <div className="admin-card">
                  <h2>📢 Broadcast System Announcement</h2>
                  <p className="card-desc">Send an instant announcement to all rooms or a specific room.</p>
                  <form className="announce-form" onSubmit={handleAnnounce}>
                    <select
                      className="admin-input select-sm"
                      value={announceRoom}
                      onChange={(e) => setAnnounceRoom(e.target.value)}
                    >
                      <option value="ALL">All Rooms</option>
                      {data.rooms.map((r) => (
                        <option key={r.name} value={r.name}>#{r.name}</option>
                      ))}
                    </select>
                    <input
                      className="admin-input flex-1"
                      type="text"
                      placeholder="Type announcement message..."
                      value={announceText}
                      onChange={(e) => setAnnounceText(e.target.value)}
                    />
                    <button type="submit" className="admin-primary-btn">Send Broadcast</button>
                  </form>
                </div>
              </div>
            )}

            {tab === 'users' && data && (
              <div className="admin-card">
                <div className="toolbar-row">
                  <input
                    className="admin-input"
                    type="text"
                    placeholder="🔍 Search users..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                  <div className="filter-pills">
                    {['all', 'online', 'admin', 'banned'].map((f) => (
                      <button
                        key={f}
                        className={`filter-pill ${userFilter === f ? 'active' : ''}`}
                        onClick={() => setUserFilter(f)}
                      >
                        {f.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>User &amp; Gmail</th>
                        <th>Verified</th>
                        <th>Status</th>
                        <th>Role</th>
                        <th>Gender / DOB</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => (
                        <tr key={u.username}>
                          <td>
                            <strong>{u.name || u.username}</strong> <span className="muted-txt">@{u.username}</span>
                            {u.banned && <span className="tag-banned">BANNED</span>}
                            <div className="muted-txt" style={{ fontSize: 11 }}>{u.email || '—'}</div>
                          </td>
                          <td>
                            {u.emailVerified !== false ? (
                              <span style={{ color: '#6bcb77', fontSize: 12, fontWeight: 600 }}>✓ Verified</span>
                            ) : (
                              <span style={{ color: '#ffd93d', fontSize: 12, fontWeight: 600 }}>⏳ Pending</span>
                            )}
                          </td>
                          <td>
                            <span className={`status-dot ${u.online ? 'on' : 'off'}`} />
                            {u.online ? 'Online' : 'Offline'}
                            <div className="muted-txt" style={{ fontSize: 10 }}>🖥️ {u.sessionCount || 0} sessions</div>
                          </td>
                          <td>
                            <span className={`role-tag ${u.role}`}>{u.role}</span>
                          </td>
                          <td className="muted-txt">
                            {u.gender || '—'}<br />{u.dob || '—'}
                          </td>
                          <td className="action-cells">
                            {u.username !== currentUser.username ? (
                              <>
                                <button
                                  className={`tbl-btn ${u.emailVerified === false ? 'green' : ''}`}
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/api/admin/users/${encodeURIComponent(u.username)}/verify`, {
                                        method: 'POST',
                                        token,
                                        body: { verified: u.emailVerified === false },
                                      });
                                      showToast(`${u.username} verification updated`);
                                      loadOverview();
                                    } catch (err) {
                                      setError(err.message);
                                    }
                                  }}
                                >
                                  {u.emailVerified === false ? 'Verify' : 'Unverify'}
                                </button>
                                <button
                                  className="tbl-btn"
                                  onClick={async () => {
                                    try {
                                      const r = await apiFetch(`/api/admin/users/${encodeURIComponent(u.username)}/revoke-sessions`, {
                                        method: 'POST',
                                        token,
                                      });
                                      showToast(`Revoked ${r.revokedCount || 0} sessions for ${u.username}`);
                                      loadOverview();
                                    } catch (err) {
                                      setError(err.message);
                                    }
                                  }}
                                >
                                  Logout Sessions
                                </button>
                                <button
                                  className="tbl-btn"
                                  onClick={() => handleRoleToggle(u)}
                                >
                                  {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                                </button>
                                <button
                                  className={`tbl-btn ${u.banned ? 'green' : 'warn'}`}
                                  onClick={() => handleBanToggle(u)}
                                >
                                  {u.banned ? 'Unban' : 'Ban'}
                                </button>
                                {u.online && (
                                  <button className="tbl-btn" onClick={() => handleKick(u.username)}>
                                    Kick
                                  </button>
                                )}
                                <button
                                  className="tbl-btn danger"
                                  onClick={() => handleDeleteUser(u.username)}
                                >
                                  Delete
                                </button>
                              </>
                            ) : (
                              <span className="muted-txt">(You)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredUsers.length === 0 && (
                        <tr>
                          <td colSpan={6} className="empty-cell">No users match this filter.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'rooms' && data && (
              <div className="admin-section">
                <div className="admin-card">
                  <h2>Create New Room</h2>
                  <form className="announce-form" onSubmit={handleCreateRoom}>
                    <input
                      className="admin-input flex-1"
                      type="text"
                      placeholder="Room name (e.g. announcements, vip-lounge)"
                      value={newRoomName}
                      onChange={(e) => setNewRoomName(e.target.value)}
                    />
                    <label className="chk-label">
                      <input
                        type="checkbox"
                        checked={newRoomPrivate}
                        onChange={(e) => setNewRoomPrivate(e.target.checked)}
                      />
                      🔒 Private Encrypted Room
                    </label>
                    <button type="submit" className="admin-primary-btn">Create Room</button>
                  </form>
                </div>

                <div className="admin-card">
                  <h2>All Rooms</h2>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Room</th>
                          <th>Type</th>
                          <th>Active Members</th>
                          <th>Stored Messages</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rooms.map((r) => (
                          <tr key={r.name}>
                            <td><strong>#{r.name}</strong></td>
                            <td>{r.isPrivate ? '🔒 Private E2EE' : '🌐 Public'}</td>
                            <td>{r.activeMembers?.length || 0}</td>
                            <td>{r.messageCount}</td>
                            <td>
                              {r.name !== 'general' ? (
                                <button className="tbl-btn danger" onClick={() => handleDeleteRoom(r.name)}>
                                  Delete
                                </button>
                              ) : (
                                <span className="muted-txt">Default</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'filter' && data && (
              <div className="admin-card">
                <h2>🛡️ Content &amp; Profanity Filter</h2>
                <p className="card-desc">
                  Words added here are automatically masked with <code>***</code> in public rooms and logged.
                </p>
                <form className="announce-form" onSubmit={handleAddWord}>
                  <input
                    className="admin-input flex-1"
                    type="text"
                    placeholder="Add blocked word..."
                    value={newWord}
                    onChange={(e) => setNewWord(e.target.value)}
                  />
                  <button type="submit" className="admin-primary-btn">Add Word</button>
                </form>

                <div className="word-chips">
                  {data.blockedWords.map((w) => (
                    <span key={w} className="word-chip">
                      {w}
                      <button onClick={() => handleRemoveWord(w)} title="Remove">×</button>
                    </span>
                  ))}
                  {data.blockedWords.length === 0 && (
                    <p className="muted-txt">No blocked words configured.</p>
                  )}
                </div>
              </div>
            )}

            {tab === 'logs' && data && (
              <div className="admin-card">
                <div className="toolbar-row">
                  <h2>📜 Security &amp; Audit Logs</h2>
                  <input
                    className="admin-input"
                    type="text"
                    placeholder="🔍 Filter logs..."
                    value={logFilter}
                    onChange={(e) => setLogFilter(e.target.value)}
                  />
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Action</th>
                        <th>Actor</th>
                        <th>Target</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="mono-sm">{new Date(l.timestamp).toLocaleString()}</td>
                          <td><span className="log-action">{l.action}</span></td>
                          <td>{l.actor}</td>
                          <td>{l.target}</td>
                          <td>{l.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
