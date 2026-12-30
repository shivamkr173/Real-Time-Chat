import React, { useState, useRef } from 'react';
import { apiFetch } from './api';
import { PostComposer, PostCard } from './PostCard';
import {
  IcoStar,
  IcoUser,
  IcoLock,
  IcoLaptop,
  IcoBell,
  IcoShield,
  IcoLogOut,
  IcoKey,
  IcoRefresh,
  IcoCheck,
} from './Icons';

export default function ProfilePage({
  token,
  currentUser,
  friends = [],
  profileName,
  setProfileName,
  profileBio,
  setProfileBio,
  profileStatus,
  setProfileStatus,
  profileGender,
  setProfileGender,
  profileDob,
  setProfileDob,
  profileAvatar,
  handleAvatarChange,
  keyBundle,
  myPosts = [],
  setMyPosts,
  loadingMyPosts,
  curPass,
  setCurPass,
  newPass,
  setNewPass,
  confirmNewPass,
  setConfirmNewPass,
  passErr,
  setPassErr,
  passMsg,
  setPassMsg,
  savingPass,
  handleChangePassword,
  sessions = [],
  loadingSessions,
  loadSessions,
  handleRevokeSession,
  handleRevokeOtherSessions,
  emailPrefs,
  savingPrefs,
  handleSaveEmailPrefs,
  onOpenProfile,
  onOpenAdmin,
  onLogout,
  showToast,
}) {
  const [subTab, setSubTab] = useState('posts'); // 'posts' | 'account' | 'password' | 'sessions' | 'alerts'
  const [savingProfile, setSavingProfile] = useState(false);
  const avatarInputRef = useRef(null);
  const username = currentUser.username;

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PUT',
        token,
        body: {
          name: profileName,
          bio: profileBio,
          statusText: profileStatus,
          gender: profileGender,
          dob: profileDob,
          avatarUrl: profileAvatar,
        },
      });
      showToast('Profile saved & email alert sent');
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="slide-page profile-page">
      <div className="slide-page-inner">
        {/* Profile Header Card */}
        <div className="pp-hero">
          <div
            className="pp-avatar-wrap"
            onClick={() => avatarInputRef.current?.click()}
            title="Tap to change profile photo"
          >
            {profileAvatar ? (
              <img src={profileAvatar} alt={username} className="pp-avatar" />
            ) : (
              <span className="pp-avatar fallback">{(profileName || username)[0].toUpperCase()}</span>
            )}
            <input ref={avatarInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
          </div>

          <div className="pp-hero-right">
            <div className="pp-stats">
              <div className="pp-stat">
                <strong>{myPosts.length}</strong>
                <span>Posts</span>
              </div>
              <div className="pp-stat">
                <strong>{friends.length}</strong>
                <span>Friends</span>
              </div>
              <div className="pp-stat">
                <strong className="icon-chip" style={{ justifyContent: 'center', color: '#34d399' }}>
                  <IcoCheck size={14} strokeWidth={2.5} />
                </strong>
                <span>Verified</span>
              </div>
            </div>
            <div className="pp-quick-actions">
              <button type="button" className="btn-sm" onClick={() => setSubTab('account')}>
                Edit Profile
              </button>
              {currentUser.role === 'admin' && (
                <button type="button" className="btn-sm cyan icon-chip" onClick={onOpenAdmin}>
                  <IcoShield size={12} /> Admin
                </button>
              )}
              <button type="button" className="btn-sm danger-outline icon-chip" onClick={onLogout} title="Logout">
                <IcoLogOut size={12} /> Logout
              </button>
            </div>
          </div>
        </div>

        <div className="pp-identity">
          <div className="pp-name">
            {profileName || username} <span className="muted-txt">@{username}</span>
          </div>
          <div className="pp-status">{profileStatus || 'Available'} · {currentUser.email || ''}</div>
          {profileBio && <p className="pp-bio">{profileBio}</p>}
        </div>

        {/* Sub-navigation inside Profile */}
        <div className="user-panel-tabs five-tabs pp-tabs">
          <button className={`s-tab ${subTab === 'posts' ? 'active' : ''}`} onClick={() => setSubTab('posts')}>
            <IcoStar size={12} /> Posts
          </button>
          <button className={`s-tab ${subTab === 'account' ? 'active' : ''}`} onClick={() => setSubTab('account')}>
            <IcoUser size={12} /> Account
          </button>
          <button className={`s-tab ${subTab === 'password' ? 'active' : ''}`} onClick={() => { setSubTab('password'); setPassErr(''); setPassMsg(''); }}>
            <IcoLock size={12} /> Security
          </button>
          <button className={`s-tab ${subTab === 'sessions' ? 'active' : ''}`} onClick={() => { setSubTab('sessions'); loadSessions(); }}>
            <IcoLaptop size={12} /> Devices
          </button>
          <button className={`s-tab ${subTab === 'alerts' ? 'active' : ''}`} onClick={() => setSubTab('alerts')}>
            <IcoBell size={12} /> Alerts
          </button>
        </div>

        {subTab === 'posts' && (
          <div className="pp-tab-body">
            <PostComposer
              token={token}
              showToast={showToast}
              placeholder="Share a post or highlight on your profile…"
              onCreated={(post) => {
                if (!post) return;
                setMyPosts((prev) => [post, ...prev.filter((x) => x.id !== post.id)]);
              }}
            />
            {loadingMyPosts ? (
              <p className="modal-empty">Loading your posts…</p>
            ) : myPosts.length === 0 ? (
              <div className="ntf-empty" style={{ marginTop: 18 }}>
                <IcoStar size={26} />
                <p>No posts yet</p>
                <span>Share updates above — friends can react &amp; comment here.</span>
              </div>
            ) : (
              <div className="posts-list">
                {myPosts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    token={token}
                    currentUser={currentUser}
                    onOpenProfile={onOpenProfile}
                    showToast={showToast}
                    onUpdated={(updated) => setMyPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
                    onDeleted={(id) => setMyPosts((prev) => prev.filter((x) => x.id !== id))}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'account' && (
          <div className="pp-tab-body pp-card">
            <div className="e2ee-key-box" style={{ marginBottom: 12 }}>
              <span className="icon-chip"><IcoKey size={13} /> E2EE Identity Key:</span>
              <code>{keyBundle?.publicKeyJwk?.x ? `${keyBundle.publicKeyJwk.x.slice(0, 18)}...` : 'Active'}</code>
            </div>
            <form className="modal-form" onSubmit={handleSaveProfile}>
              <div className="field-row-2">
                <div>
                  <label className="field-label">Full Name</label>
                  <input className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileName} onChange={(e) => setProfileName(e.target.value)} maxLength={50} />
                </div>
                <div>
                  <label className="field-label">Status</label>
                  <input className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileStatus} onChange={(e) => setProfileStatus(e.target.value)} maxLength={40} />
                </div>
              </div>
              <div className="field-row-2">
                <div>
                  <label className="field-label">Date of Birth</label>
                  <input type="date" className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileDob} onChange={(e) => setProfileDob(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Gender</label>
                  <select className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileGender} onChange={(e) => setProfileGender(e.target.value)}>
                    {['Male', 'Female', 'Other', 'Prefer not to say'].map((g) => (
                      <option key={g} value={g} style={{ background: '#111318', color: '#e8eaf0' }}>{g}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="field-label">Bio</label>
                <textarea
                  className="modal-input"
                  style={{ marginBottom: 0, marginTop: 4, resize: 'vertical' }}
                  rows={3}
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  placeholder="Write your bio…"
                  maxLength={300}
                />
              </div>
              <button type="submit" className="btn-primary-full" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save Profile Changes'}
              </button>
            </form>
          </div>
        )}

        {subTab === 'password' && (
          <div className="pp-tab-body pp-card">
            <form className="modal-form" onSubmit={handleChangePassword}>
              <p style={{ fontSize: 12, color: '#949eb0' }}>
                Password change hone par aapke Gmail (<strong>{currentUser.email || ''}</strong>) par security alert + <strong>&quot;If not you, click here to reset&quot;</strong> link jayega aur baaki devices logout ho jayenge.
              </p>
              <label className="field-label">Current Password</label>
              <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="Current password" />
              <label className="field-label">New Password</label>
              <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Min 6 characters" />
              <label className="field-label">Re-enter New Password</label>
              <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={confirmNewPass} onChange={(e) => setConfirmNewPass(e.target.value)} placeholder="Confirm new password" />
              {passErr && <p className="field-error">{passErr}</p>}
              {passMsg && <p className="field-info">{passMsg}</p>}
              <button type="submit" className="btn-primary-full" disabled={savingPass}>
                {savingPass ? 'Updating…' : 'Update Password & Send Alert'}
              </button>
            </form>
          </div>
        )}

        {subTab === 'sessions' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: '#949eb0' }}>Active logged-in devices ({sessions.length})</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="f-chip icon-chip" onClick={loadSessions}>
                    <IcoRefresh size={12} /> Refresh
                  </button>
                  {sessions.length > 1 && (
                    <button type="button" className="btn-sm warn-btn" onClick={handleRevokeOtherSessions}>
                      Logout Others
                    </button>
                  )}
                </div>
              </div>
              {loadingSessions ? (
                <p className="modal-empty">Loading sessions…</p>
              ) : sessions.length === 0 ? (
                <p className="modal-empty">No tracked sessions found.</p>
              ) : (
                <div className="sessions-list">
                  {sessions.map((s) => (
                    <div key={s.sid} className={`session-row ${s.isCurrent ? 'current' : ''}`}>
                      <div className="session-meta">
                        <div className="session-device">
                          <IcoLaptop size={14} /> {s.device || 'Browser'}
                          {s.isCurrent && <span className="session-curr-badge">This Device</span>}
                        </div>
                        <div className="session-sub">
                          IP: {s.ip} · Active: {new Date(s.lastActiveAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="tbl-btn danger"
                        onClick={() => handleRevokeSession(s.sid)}
                      >
                        {s.isCurrent ? 'Logout' : 'Revoke'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === 'alerts' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              <p style={{ fontSize: 12, color: '#949eb0' }}>
                Gmail alerts sent to: <strong>{currentUser.email || '—'}</strong>
              </p>
              <label className="alert-pref-row">
                <input type="checkbox" checked disabled />
                <div>
                  <strong>Security &amp; Password Alerts</strong>
                  <span>Password change + reset link, account bans/role updates (always ON)</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input
                  type="checkbox"
                  checked={emailPrefs.friends !== false}
                  disabled={savingPrefs}
                  onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, friends: e.target.checked })}
                />
                <div>
                  <strong>Friend Requests &amp; Accepts</strong>
                  <span>Email jab koi friend request bheje ya accept kare</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input
                  type="checkbox"
                  checked={emailPrefs.messages !== false}
                  disabled={savingPrefs}
                  onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, messages: e.target.checked })}
                />
                <div>
                  <strong>Private Encrypted Messages (DMs)</strong>
                  <span>Max 1 email per 5 min per sender (message content kabhi email me nahi jaata)</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input
                  type="checkbox"
                  checked={emailPrefs.profile !== false}
                  disabled={savingPrefs}
                  onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, profile: e.target.checked })}
                />
                <div>
                  <strong>Profile Updates</strong>
                  <span>Email jab aapka naam, bio, status, DOB, gender, ya avatar change ho</span>
                </div>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
