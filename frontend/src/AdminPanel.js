import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import {
  IcoShield,
  IcoRefresh,
  IcoUsers,
  IcoMessage,
  IcoLock,
  IcoStar,
  IcoBell,
  IcoLaptop,
  IcoCheck,
  IcoAlert,
  IcoFile,
  IcoSliders,
} from './Icons';
import { useBranding } from './branding';
import { validatePassword } from './passwordPolicy';
import './AdminPanel.css';

export default function AdminPanel({ token, currentUser, onBackToChat, onLogout }) {
  const { branding: liveBranding, setBranding: setLiveBranding } = useBranding();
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
  const [newRoomAnnouncement, setNewRoomAnnouncement] = useState(false);
  const [newWord, setNewWord] = useState('');

  // Add Member form (coaching/business provisioning)
  const [addUser, setAddUser] = useState({ username: '', name: '', email: '', password: '', role: 'user' });
  const [addingUser, setAddingUser] = useState(false);

  // White-label branding form
  const [brandForm, setBrandForm] = useState({
    appName: liveBranding?.appName || 'KRCC Chat',
    shortName: liveBranding?.shortName || 'KRCC',
    tagline: liveBranding?.tagline || 'Private Real-Time Messaging',
    logoUrl: liveBranding?.logoUrl || '',
    primaryColor: liveBranding?.primaryColor || '#2dd4bf',
    accentColor: liveBranding?.accentColor || '#14b8a6',
    supportEmail: liveBranding?.supportEmail || '',
  });
  const [savingBrand, setSavingBrand] = useState(false);

  useEffect(() => {
    if (liveBranding) {
      setBrandForm({
        appName: liveBranding.appName || 'KRCC Chat',
        shortName: liveBranding.shortName || 'KRCC',
        tagline: liveBranding.tagline || '',
        logoUrl: liveBranding.logoUrl || '',
        primaryColor: liveBranding.primaryColor || '#2dd4bf',
        accentColor: liveBranding.accentColor || '#14b8a6',
        supportEmail: liveBranding.supportEmail || '',
      });
    }
  }, [liveBranding]);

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
        body: { name: newRoomName.trim(), isPrivate: newRoomPrivate, isAnnouncement: newRoomAnnouncement },
      });
      setNewRoomName('');
      setNewRoomPrivate(false);
      setNewRoomAnnouncement(false);
      showToast('Room created');
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleAnnouncement = async (roomObj) => {
    try {
      await apiFetch(`/api/admin/rooms/${encodeURIComponent(roomObj.name)}/announcement`, {
        method: 'POST',
        token,
        body: { isAnnouncement: !roomObj.isAnnouncement },
      });
      showToast(`#${roomObj.name} ${!roomObj.isAnnouncement ? 'set to Announcement-only' : 'opened to all members'}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    const pwErr = validatePassword(addUser.password, addUser.username);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    setAddingUser(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        token,
        body: addUser,
      });
      setAddUser({ username: '', name: '', email: '', password: '', role: 'user' });
      showToast(`Added member @${res.user.username}`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingUser(false);
    }
  };

  const handleBrandLogoPick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 350000) {
      setError('Logo image must be smaller than 350 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setBrandForm((prev) => ({ ...prev, logoUrl: String(reader.result || '') }));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveBranding = async (e) => {
    e.preventDefault();
    setSavingBrand(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/branding', {
        method: 'PUT',
        token,
        body: brandForm,
      });
      if (res?.branding) setLiveBranding(res.branding);
      showToast('White-label branding updated live!');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingBrand(false);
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

  const handleReportStatus = async (reportId, status) => {
    try {
      await apiFetch(`/api/admin/reports/${encodeURIComponent(reportId)}/status`, {
        method: 'POST',
        token,
        body: { status },
      });
      showToast(`Report marked as ${status}`);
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
            <h1>KRCC Control Centre</h1>
          </div>
        </div>
        <div className="admin-header-right">
          <span className="admin-user-pill icon-chip"><IcoShield size={13} /> {currentUser.username}</span>
          <button className="admin-refresh-btn icon-chip" onClick={loadOverview}><IcoRefresh size={13} /> Refresh</button>
          <button className="admin-logout-btn" onClick={onLogout}>Logout</button>
        </div>
      </header>

      {toast && <div className="admin-toast">{toast}</div>}
      {error && <div className="admin-error">{error}</div>}

      <nav className="admin-tabs">
        {[
          ['overview', <><IcoSliders size={13} /> Overview</>],
          ['users', <><IcoUsers size={13} /> Users ({data?.users?.length || 0})</>],
          ['rooms', <><IcoMessage size={13} /> Rooms ({data?.rooms?.length || 0})</>],
          ['filter', <><IcoShield size={13} /> Content Filter ({data?.blockedWords?.length || 0})</>],
          ['reports', <><IcoAlert size={13} /> Reports ({data?.stats?.openReports ?? (data?.reports || []).filter((r) => r.status === 'open').length})</>],
          ['branding', <><IcoSliders size={13} /> Branding</>],
          ['logs', <><IcoFile size={13} /> Audit Logs</>],
        ].map(([key, label]) => (
          <button
            key={key}
            className={`admin-tab icon-chip ${tab === key ? 'active' : ''}`}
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
                    <span className="stat-sub icon-chip" style={{ color: '#6bcb77' }}><IcoCheck size={11} /> {data.stats.verifiedUsers ?? data.stats.totalUsers} verified</span>
                  </div>
                  <div className="stat-card green">
                    <span className="stat-label">Online Now</span>
                    <span className="stat-val">{data.stats.onlineUsers}</span>
                  </div>
                  <div className="stat-card cyan">
                    <span className="stat-label">Posts &amp; Highlights</span>
                    <span className="stat-val">{data.stats.totalPosts || 0}</span>
                    <span className="stat-sub icon-chip" style={{ color: '#ffd93d' }}><IcoStar size={11} filled /> {data.stats.highlightedPosts || 0} highlighted</span>
                  </div>
                  <div className="stat-card">
                    <span className="stat-label">Room Messages</span>
                    <span className="stat-val">{data.stats.totalRoomMessages}</span>
                  </div>
                  <div className="stat-card purple">
                    <span className="stat-label">Key-Synced Encrypted DMs</span>
                    <span className="stat-val">{data.stats.totalEncryptedDms}</span>
                    <span className="stat-sub icon-chip"><IcoLock size={11} /> Stored as ciphertext (vault-synced)</span>
                  </div>
                  <div className="stat-card red">
                    <span className="stat-label">Open Reports</span>
                    <span className="stat-val">{data.stats.openReports ?? 0}</span>
                    <span className="stat-sub icon-chip" style={{ color: data.emailConfigured ? '#6bcb77' : '#ffd93d' }}>
                      {data.emailConfigured ? <><IcoBell size={11} /> Mail Active</> : <><IcoAlert size={11} /> Mail Not Set</>}
                    </span>
                  </div>
                </div>

                <div className="admin-card">
                  <h2 className="icon-chip"><IcoBell size={16} /> Broadcast System Announcement</h2>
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
                <h2 className="icon-chip" style={{ marginBottom: 8 }}><IcoUsers size={16} /> Add Verified Member</h2>
                <form className="announce-form" onSubmit={handleAddMember} style={{ marginBottom: 18, flexWrap: 'wrap' }}>
                  <input className="admin-input" style={{ minWidth: 130 }} required placeholder="username" value={addUser.username} onChange={(e) => setAddUser((p) => ({ ...p, username: e.target.value }))} />
                  <input className="admin-input" style={{ minWidth: 130 }} placeholder="Full name" value={addUser.name} onChange={(e) => setAddUser((p) => ({ ...p, name: e.target.value }))} />
                  <input className="admin-input" style={{ minWidth: 180 }} type="email" required placeholder="member@email.com" value={addUser.email} onChange={(e) => setAddUser((p) => ({ ...p, email: e.target.value }))} />
                  <input className="admin-input" style={{ minWidth: 170 }} type="password" required minLength={8} placeholder="Strong password (8+ chars)" value={addUser.password} onChange={(e) => setAddUser((p) => ({ ...p, password: e.target.value }))} />
                  <select className="admin-input select-sm" value={addUser.role} onChange={(e) => setAddUser((p) => ({ ...p, role: e.target.value }))}>
                    <option value="user">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button type="submit" className="admin-primary-btn" disabled={addingUser}>{addingUser ? 'Adding…' : 'Add Member'}</button>
                </form>

                <div className="toolbar-row">
                  <input
                    className="admin-input"
                    type="text"
                    placeholder="Search users..."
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
                              <span className="icon-chip" style={{ color: '#6bcb77', fontSize: 12, fontWeight: 600 }}><IcoCheck size={12} /> Verified</span>
                            ) : (
                              <span style={{ color: '#ffd93d', fontSize: 12, fontWeight: 600 }}>Pending</span>
                            )}
                          </td>
                          <td>
                            <span className={`status-dot ${u.online ? 'on' : 'off'}`} />
                            {u.online ? 'Online' : 'Offline'}
                            <div className="muted-txt icon-chip" style={{ fontSize: 10 }}><IcoLaptop size={10} /> {u.sessionCount || 0} sessions</div>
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
                      <span className="icon-chip"><IcoLock size={13} /> Private Encrypted Room</span>
                    </label>
                    <label className="chk-label">
                      <input
                        type="checkbox"
                        checked={newRoomAnnouncement}
                        onChange={(e) => setNewRoomAnnouncement(e.target.checked)}
                      />
                      <span className="icon-chip"><IcoBell size={13} /> Announcement (Admins only)</span>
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
                            <td>
                              <span className="icon-chip" style={{ gap: 6, flexWrap: 'wrap' }}>
                                {r.isPrivate ? <><IcoLock size={12} /> Private E2EE</> : 'Public'}
                                {r.isAnnouncement && <span className="role-tag admin" style={{ fontSize: 10 }}>Announcement</span>}
                              </span>
                            </td>
                            <td>{r.activeMembers?.length || 0}</td>
                            <td>{r.messageCount}</td>
                            <td className="action-cells">
                              <button className="tbl-btn" onClick={() => handleToggleAnnouncement(r)}>
                                {r.isAnnouncement ? 'Allow Members' : 'Make Announcement'}
                              </button>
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
                <h2 className="icon-chip"><IcoShield size={16} /> Content &amp; Profanity Filter</h2>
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

            {tab === 'reports' && data && (
              <div className="admin-card">
                <div className="toolbar-row">
                  <h2 className="icon-chip"><IcoAlert size={16} /> User &amp; Content Reports</h2>
                  <span className="muted-txt" style={{ fontSize: 12 }}>
                    {(data.reports || []).filter((r) => r.status === 'open').length} open · {(data.reports || []).length} total
                  </span>
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Target</th>
                        <th>Reporter</th>
                        <th>Reason &amp; Details</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.reports || []).map((r) => (
                        <tr key={r.id}>
                          <td className="mono-sm">{new Date(r.createdAt).toLocaleString()}</td>
                          <td>
                            <span className="log-action">{r.targetType}</span>
                            <div className="muted-txt" style={{ fontSize: 11, marginTop: 2 }}>
                              {r.targetUsername ? `@${r.targetUsername}` : r.targetId}
                            </div>
                          </td>
                          <td>@{r.reporter}</td>
                          <td style={{ maxWidth: 320 }}>
                            <strong>{r.reason}</strong>
                            {r.details && <div className="muted-txt" style={{ fontSize: 12, marginTop: 2 }}>{r.details}</div>}
                            {r.snapshot && (
                              <div className="muted-txt" style={{ fontSize: 11, marginTop: 4, fontStyle: 'italic' }}>
                                “{r.snapshot}”
                              </div>
                            )}
                          </td>
                          <td>
                            <span className={`role-tag ${r.status === 'open' ? 'admin' : 'user'}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="action-cells">
                            {r.status === 'open' ? (
                              <>
                                <button
                                  type="button"
                                  className="tbl-btn green"
                                  onClick={() => handleReportStatus(r.id, 'resolved')}
                                >
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  className="tbl-btn"
                                  onClick={() => handleReportStatus(r.id, 'dismissed')}
                                >
                                  Dismiss
                                </button>
                              </>
                            ) : (
                              <span className="muted-txt" style={{ fontSize: 11 }}>
                                {r.reviewedBy ? `By @${r.reviewedBy}` : 'Reviewed'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {(data.reports || []).length === 0 && (
                        <tr>
                          <td colSpan={6} className="empty-cell">No reports submitted yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'branding' && (
              <div className="admin-card">
                <h2 className="icon-chip"><IcoSliders size={16} /> White-Label Branding</h2>
                <p className="card-desc">
                  Customise app name, logo, tagline, and brand colours live across all users and the sign-in screen.
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', marginBottom: 16 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, overflow: 'hidden', background: '#111827', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${brandForm.primaryColor}` }}>
                    {brandForm.logoUrl ? (
                      <img src={brandForm.logoUrl} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ color: brandForm.primaryColor, fontWeight: 800, fontSize: 16 }}>{(brandForm.shortName || 'K')[0]}</span>
                    )}
                  </div>
                  <div>
                    <strong style={{ color: brandForm.primaryColor, fontSize: 16 }}>{brandForm.appName || 'KRCC Chat'}</strong>
                    <div className="muted-txt" style={{ fontSize: 12 }}>{brandForm.tagline || 'Private Real-Time Messaging'}</div>
                  </div>
                </div>
                <form onSubmit={handleSaveBranding} style={{ display: 'grid', gap: 12, maxWidth: 620 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                      App name
                      <input className="admin-input" value={brandForm.appName} onChange={(e) => setBrandForm((p) => ({ ...p, appName: e.target.value }))} maxLength={48} required />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                      Short badge name
                      <input className="admin-input" value={brandForm.shortName} onChange={(e) => setBrandForm((p) => ({ ...p, shortName: e.target.value }))} maxLength={16} required />
                    </label>
                  </div>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                    Tagline
                    <input className="admin-input" value={brandForm.tagline} onChange={(e) => setBrandForm((p) => ({ ...p, tagline: e.target.value }))} maxLength={120} />
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                      Primary colour
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="color" value={brandForm.primaryColor} onChange={(e) => setBrandForm((p) => ({ ...p, primaryColor: e.target.value }))} style={{ width: 42, height: 34, border: 'none', background: 'none', cursor: 'pointer' }} />
                        <input className="admin-input flex-1" value={brandForm.primaryColor} onChange={(e) => setBrandForm((p) => ({ ...p, primaryColor: e.target.value }))} />
                      </div>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                      Accent colour
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input type="color" value={brandForm.accentColor} onChange={(e) => setBrandForm((p) => ({ ...p, accentColor: e.target.value }))} style={{ width: 42, height: 34, border: 'none', background: 'none', cursor: 'pointer' }} />
                        <input className="admin-input flex-1" value={brandForm.accentColor} onChange={(e) => setBrandForm((p) => ({ ...p, accentColor: e.target.value }))} />
                      </div>
                    </label>
                  </div>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#94a3b8' }}>
                    Custom Logo URL (or upload below, max 350 KB)
                    <input className="admin-input" placeholder="https://example.com/logo.png" value={brandForm.logoUrl} onChange={(e) => setBrandForm((p) => ({ ...p, logoUrl: e.target.value }))} />
                  </label>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label className="tbl-btn" style={{ cursor: 'pointer' }}>
                      Upload Logo Image
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleBrandLogoPick} />
                    </label>
                    {brandForm.logoUrl && (
                      <button type="button" className="tbl-btn danger" onClick={() => setBrandForm((p) => ({ ...p, logoUrl: '' }))}>
                        Reset Logo
                      </button>
                    )}
                    <button type="submit" className="admin-primary-btn" disabled={savingBrand}>
                      {savingBrand ? 'Saving…' : 'Save & Apply Live'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {tab === 'logs' && data && (
              <div className="admin-card">
                <div className="toolbar-row">
                  <h2 className="icon-chip"><IcoFile size={16} /> Security &amp; Audit Logs</h2>
                  <input
                    className="admin-input"
                    type="text"
                    placeholder="Filter logs..."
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
