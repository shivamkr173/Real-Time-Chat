import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from './api';
import { PostCard } from './PostCard';
import {
  IcoArrowLeft,
  IcoChevronRight,
  IcoBookmark,
  IcoArchive,
  IcoActivity,
  IcoBell,
  IcoLock,
  IcoStar,
  IcoBan,
  IcoMessage,
  IcoType,
  IcoUser,
  IcoShield,
  IcoKeyRound,
  IcoLaptop,
  IcoLogOut,
  IcoKey,
  IcoRefresh,
  IcoCopy,
  IcoPlus,
  IcoX,
  IcoCheck,
  IcoFile,
  IcoDownload,
} from './Icons';
import {
  subscribeWebPush,
  unsubscribeWebPush,
  getCurrentPushSubscription,
  promptInstallApp,
  canPromptInstall,
  onInstallAvailability,
  isIosDevice,
  isStandalonePwa,
} from './pwa';
import { PasswordStrengthHint } from './passwordPolicy';

export default function SettingsView({
  initialSection = 'menu',
  onBackToProfile,
  token,
  currentUser,
  onUserUpdate,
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
  onOpenLegal,
  onLogout,
  showToast,
}) {
  const [section, setSection] = useState(initialSection);
  const avatarRef = useRef(null);

  // Sync user prefs locally for snappy toggles
  const isPrivate = Boolean(currentUser?.isPrivateAccount || currentUser?.accountMode === 'private');
  const accountMode = ['public', 'personal', 'private'].includes(currentUser?.accountMode)
    ? currentUser.accountMode
    : (isPrivate ? 'private' : 'public');
  const closeFriends = Array.isArray(currentUser?.closeFriends) ? currentUser.closeFriends : [];
  const blockedUsers = Array.isArray(currentUser?.blockedUsers) ? currentUser.blockedUsers : [];
  const hiddenWords = Array.isArray(currentUser?.hiddenWords) ? currentUser.hiddenWords : [];
  const messagePrivacy = currentUser?.messagePrivacy === 'friends' ? 'friends' : 'everyone';
  const notifPrefs = currentUser?.notifPrefs || { friends: true, messages: true, posts: true, logins: true };
  const twoFactorEnabled = Boolean(currentUser?.twoFactorEnabled);
  const backupCodesRemaining = Number(currentUser?.backupCodesRemaining || 0);

  // Sub-view data states
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedPosts, setSavedPosts] = useState([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [archivedPosts, setArchivedPosts] = useState([]);
  const [loadingArchived, setLoadingArchived] = useState(false);
  const [activity, setActivity] = useState(null);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [wordDraft, setWordDraft] = useState('');
  const [savingSetting, setSavingSetting] = useState(false);
  const [installReady, setInstallReady] = useState(() => canPromptInstall());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushServerEnabled, setPushServerEnabled] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');

  useEffect(() => onInstallAvailability(setInstallReady), []);

  useEffect(() => {
    getCurrentPushSubscription().then((s) => setPushSubscribed(Boolean(s)));
    apiFetch('/api/push/config')
      .then((res) => setPushServerEnabled(Boolean(res?.enabled)))
      .catch(() => setPushServerEnabled(false));
  }, []);

  const handleTogglePush = async () => {
    setPushBusy(true);
    setPushError('');
    try {
      if (pushSubscribed) {
        await unsubscribeWebPush(token);
        setPushSubscribed(false);
        showToast?.('Push notifications disabled on this device');
      } else {
        await subscribeWebPush(token);
        setPushSubscribed(true);
        showToast?.('Push notifications enabled!');
      }
    } catch (err) {
      setPushError(err.message || 'Could not update push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    setPushError('');
    try {
      await apiFetch('/api/push/test', { method: 'POST', token });
      showToast?.('Test push notification sent!');
    } catch (err) {
      setPushError(err.message || 'Could not send test push.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleInstallPwa = async () => {
    const res = await promptInstallApp();
    if (res?.outcome === 'accepted') showToast?.('App installed!');
  };

  // 2FA management states
  const [tfaStep, setTfaStep] = useState('idle'); // 'idle' | 'enable-otp' | 'disable' | 'regen'
  const [tfaOtp, setTfaOtp] = useState('');
  const [tfaPass, setTfaPass] = useState('');
  const [tfaMaskedEmail, setTfaMaskedEmail] = useState('');
  const [tfaBackupCodes, setTfaBackupCodes] = useState([]);
  const [tfaBusy, setTfaBusy] = useState(false);
  const [tfaErr, setTfaErr] = useState('');
  const [tfaMsg, setTfaMsg] = useState('');

  const loadSaved = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await apiFetch('/api/posts?filter=saved', { token });
      setSavedPosts(res.posts || []);
    } catch {
      setSavedPosts([]);
    } finally {
      setLoadingSaved(false);
    }
  }, [token]);

  const loadArchived = useCallback(async () => {
    setLoadingArchived(true);
    try {
      const res = await apiFetch('/api/posts?filter=archived', { token });
      setArchivedPosts(res.posts || []);
    } catch {
      setArchivedPosts([]);
    } finally {
      setLoadingArchived(false);
    }
  }, [token]);

  const loadActivity = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const res = await apiFetch('/api/account/activity', { token });
      setActivity(res.activity || null);
    } catch {
      setActivity(null);
    } finally {
      setLoadingActivity(false);
    }
  }, [token]);

  useEffect(() => {
    if (section === 'saved') loadSaved();
    else if (section === 'archive') loadArchived();
    else if (section === 'activity') loadActivity();
    else if (section === 'sessions') loadSessions();
  }, [section, loadSaved, loadArchived, loadActivity, loadSessions]);

  const updateSettings = async (patch, toastMsg = 'Setting updated') => {
    setSavingSetting(true);
    try {
      const res = await apiFetch('/api/auth/settings', { method: 'PUT', token, body: patch });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      if (toastMsg && showToast) showToast(toastMsg);
    } catch (err) {
      if (showToast) showToast(err.message || 'Could not update setting');
    } finally {
      setSavingSetting(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch('/api/auth/profile', {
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
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      if (showToast) showToast('Personal info updated');
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleCloseFriend = async (username) => {
    try {
      const res = await apiFetch(`/api/auth/close-friends/${encodeURIComponent(username)}`, {
        method: 'POST',
        token,
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      if (showToast) showToast(res.added ? `@${username} added to Close Friends` : `@${username} removed from Close Friends`);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  const toggleUnblock = async (username) => {
    try {
      const res = await apiFetch(`/api/auth/block/${encodeURIComponent(username)}`, {
        method: 'POST',
        token,
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      if (showToast) showToast(res.blocked ? `Blocked @${username}` : `Unblocked @${username}`);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  const handleAddHiddenWord = (e) => {
    e.preventDefault();
    const clean = wordDraft.trim().toLowerCase();
    if (!clean) return;
    if (hiddenWords.includes(clean)) {
      setWordDraft('');
      return;
    }
    setWordDraft('');
    updateSettings({ hiddenWords: [...hiddenWords, clean] }, `Added "${clean}" to hidden words`);
  };

  const handleRemoveHiddenWord = (w) => {
    updateSettings({ hiddenWords: hiddenWords.filter((x) => x !== w) }, `Removed "${w}"`);
  };

  // 2FA actions
  const requestEnable2FA = async () => {
    setTfaErr('');
    setTfaMsg('');
    setTfaBusy(true);
    try {
      const res = await apiFetch('/api/auth/2fa/request-enable', { method: 'POST', token });
      setTfaMaskedEmail(res.maskedEmail || currentUser.email || 'your email');
      setTfaOtp('');
      setTfaStep('enable-otp');
      setTfaMsg(`6-digit code sent to ${res.maskedEmail || 'your email'}.`);
    } catch (err) {
      setTfaErr(err.message);
    } finally {
      setTfaBusy(false);
    }
  };

  const confirmEnable2FA = async (e) => {
    e.preventDefault();
    setTfaErr('');
    setTfaMsg('');
    setTfaBusy(true);
    try {
      const res = await apiFetch('/api/auth/2fa/confirm-enable', {
        method: 'POST',
        token,
        body: { code: tfaOtp.trim() },
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      setTfaBackupCodes(res.backupCodes || []);
      setTfaStep('idle');
      setTfaOtp('');
      setTfaMsg('2FA is now turned ON! Save your backup recovery codes below.');
      if (showToast) showToast('2FA enabled');
    } catch (err) {
      setTfaErr(err.message);
    } finally {
      setTfaBusy(false);
    }
  };

  const requestDisable2FA = async () => {
    setTfaErr('');
    setTfaMsg('');
    setTfaBusy(true);
    try {
      const res = await apiFetch('/api/auth/2fa/request-disable', { method: 'POST', token });
      setTfaMaskedEmail(res.maskedEmail || currentUser.email || 'your email');
      setTfaMsg(`Code sent to ${res.maskedEmail || 'your email'}. You can also enter your password.`);
    } catch (err) {
      setTfaErr(err.message);
    } finally {
      setTfaBusy(false);
    }
  };

  const confirmDisable2FA = async (e) => {
    e.preventDefault();
    setTfaErr('');
    setTfaMsg('');
    setTfaBusy(true);
    try {
      const res = await apiFetch('/api/auth/2fa/disable', {
        method: 'POST',
        token,
        body: { password: tfaPass || undefined, code: tfaOtp.trim() || undefined },
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      setTfaBackupCodes([]);
      setTfaStep('idle');
      setTfaPass('');
      setTfaOtp('');
      setTfaMsg('2FA has been turned OFF.');
      if (showToast) showToast('2FA disabled');
    } catch (err) {
      setTfaErr(err.message);
    } finally {
      setTfaBusy(false);
    }
  };

  const handleRegenCodes = async (e) => {
    e.preventDefault();
    setTfaErr('');
    setTfaMsg('');
    setTfaBusy(true);
    try {
      const res = await apiFetch('/api/auth/2fa/regenerate-codes', {
        method: 'POST',
        token,
        body: { password: tfaPass },
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      setTfaBackupCodes(res.backupCodes || []);
      setTfaPass('');
      setTfaStep('idle');
      setTfaMsg('Generated 8 new backup codes. Old codes no longer work.');
      if (showToast) showToast('New backup codes ready');
    } catch (err) {
      setTfaErr(err.message);
    } finally {
      setTfaBusy(false);
    }
  };

  const copyBackupCodes = () => {
    if (!tfaBackupCodes.length) return;
    navigator.clipboard?.writeText(tfaBackupCodes.join('\n')).catch(() => {});
    if (showToast) showToast('Backup codes copied');
  };

  const SECTION_TITLES = {
    menu: 'Settings and activity',
    saved: 'Saved',
    archive: 'Archive',
    activity: 'Your activity',
    notifications: 'Notifications',
    privacy: 'Account privacy',
    closeFriends: 'Close Friends',
    blocked: 'Blocked',
    messagePrivacy: 'Messages & call privacy',
    hiddenWords: 'Hidden Words',
    personal: 'Personal info',
    twoFactor: 'Two-factor authentication',
    password: 'Password & security',
    sessions: 'Active sessions',
    emailAlerts: 'Email alerts',
  };

  const handleBack = () => {
    if (section === 'menu') {
      onBackToProfile();
    } else {
      setSection('menu');
      setTfaErr('');
      setTfaMsg('');
      setTfaStep('idle');
    }
  };

  const SettingsRow = ({ icon: Icon, label, value, danger = false, onClick, badge }) => (
    <button type="button" className={`ig-set-row ${danger ? 'danger' : ''}`} onClick={onClick}>
      <span className="ig-set-ico"><Icon size={18} /></span>
      <span className="ig-set-label">{label}</span>
      {badge && <span className={`ig-set-badge ${badge === 'ON' ? 'on' : ''}`}>{badge}</span>}
      {value !== undefined && value !== '' && <span className="ig-set-val">{value}</span>}
      <IcoChevronRight size={16} className="ig-set-chev" />
    </button>
  );

  return (
    <div className="slide-page settings-page">
      <div className="slide-page-inner">
        <div className="ig-set-topbar">
          <button type="button" className="ig-set-back" onClick={handleBack} aria-label="Back">
            <IcoArrowLeft size={20} />
          </button>
          <h2 className="ig-set-title">{SECTION_TITLES[section] || 'Settings'}</h2>
        </div>

        {section === 'menu' && (
          <div className="ig-set-menu">
            <div className="ig-set-group">
              <div className="ig-set-group-title">How you use KRCC</div>
              <SettingsRow icon={IcoBookmark} label="Saved" value={currentUser?.savedPosts?.length || 0} onClick={() => setSection('saved')} />
              <SettingsRow icon={IcoArchive} label="Archive" onClick={() => setSection('archive')} />
              <SettingsRow icon={IcoActivity} label="Your activity" onClick={() => setSection('activity')} />
              <SettingsRow icon={IcoBell} label="Notifications" onClick={() => setSection('notifications')} />
            </div>

            <div className="ig-set-group">
              <div className="ig-set-group-title">Who can see your content</div>
              <SettingsRow
                icon={IcoLock}
                label="Account privacy"
                value={accountMode.charAt(0).toUpperCase() + accountMode.slice(1)}
                onClick={() => setSection('privacy')}
              />
              <SettingsRow icon={IcoStar} label="Close Friends" value={closeFriends.length} onClick={() => setSection('closeFriends')} />
              <SettingsRow icon={IcoBan} label="Blocked" value={blockedUsers.length} onClick={() => setSection('blocked')} />
            </div>

            <div className="ig-set-group">
              <div className="ig-set-group-title">How others can interact with you</div>
              <SettingsRow
                icon={IcoMessage}
                label="Messages & calls"
                value={messagePrivacy === 'friends' ? 'Friends' : 'Everyone'}
                onClick={() => setSection('messagePrivacy')}
              />
              <SettingsRow icon={IcoType} label="Hidden Words" value={hiddenWords.length || ''} onClick={() => setSection('hiddenWords')} />
            </div>

            <div className="ig-set-group">
              <div className="ig-set-group-title">Account &amp; security</div>
              <SettingsRow icon={IcoUser} label="Personal info" onClick={() => setSection('personal')} />
              <SettingsRow
                icon={IcoShield}
                label="Two-factor auth (2FA)"
                badge={twoFactorEnabled ? 'ON' : 'OFF'}
                onClick={() => setSection('twoFactor')}
              />
              <SettingsRow icon={IcoKeyRound} label="Password & security" onClick={() => { setPassErr(''); setPassMsg(''); setSection('password'); }} />
              <SettingsRow icon={IcoLaptop} label="Active sessions" value={sessions.length || ''} onClick={() => setSection('sessions')} />
              <SettingsRow icon={IcoBell} label="Email alerts" onClick={() => setSection('emailAlerts')} />
              <SettingsRow
                icon={IcoDownload}
                label="App & push notifications"
                badge={pushSubscribed ? 'ON' : (installReady ? 'INSTALL' : '')}
                onClick={() => setSection('appPush')}
              />
              {currentUser?.role === 'admin' && (
                <SettingsRow icon={IcoShield} label="Admin Control Centre" onClick={onOpenAdmin} />
              )}
              {onOpenLegal && (
                <>
                  <SettingsRow icon={IcoShield} label="Privacy Policy" onClick={() => onOpenLegal('privacy')} />
                  <SettingsRow icon={IcoFile} label="Terms of Service" onClick={() => onOpenLegal('terms')} />
                </>
              )}
              <SettingsRow icon={IcoLogOut} label="Log out" danger onClick={onLogout} />
            </div>
          </div>
        )}

        {section === 'saved' && (
          <div className="pp-tab-body">
            {loadingSaved ? (
              <p className="modal-empty">Loading saved posts…</p>
            ) : savedPosts.length === 0 ? (
              <div className="ntf-empty">
                <IcoBookmark size={28} />
                <p>No saved posts yet</p>
                <span>Tap the bookmark icon on any post to keep it here.</span>
              </div>
            ) : (
              <div className="posts-list">
                {savedPosts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    token={token}
                    currentUser={currentUser}
                    onUserUpdate={onUserUpdate}
                    onOpenProfile={onOpenProfile}
                    showToast={showToast}
                    onUpdated={(u) => {
                      if (u.savedByMe === false) setSavedPosts((prev) => prev.filter((x) => x.id !== u.id));
                      else setSavedPosts((prev) => prev.map((x) => (x.id === u.id ? u : x)));
                    }}
                    onDeleted={(id) => setSavedPosts((prev) => prev.filter((x) => x.id !== id))}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'archive' && (
          <div className="pp-tab-body">
            {loadingArchived ? (
              <p className="modal-empty">Loading archive…</p>
            ) : archivedPosts.length === 0 ? (
              <div className="ntf-empty">
                <IcoArchive size={28} />
                <p>Archive is empty</p>
                <span>Posts you archive are hidden from others and safely stored here.</span>
              </div>
            ) : (
              <div className="posts-list">
                {archivedPosts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    token={token}
                    currentUser={currentUser}
                    onUserUpdate={onUserUpdate}
                    onOpenProfile={onOpenProfile}
                    showToast={showToast}
                    onUpdated={(u) => {
                      if (!u.archived) setArchivedPosts((prev) => prev.filter((x) => x.id !== u.id));
                      else setArchivedPosts((prev) => prev.map((x) => (x.id === u.id ? u : x)));
                    }}
                    onDeleted={(id) => setArchivedPosts((prev) => prev.filter((x) => x.id !== id))}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'activity' && (
          <div className="pp-tab-body pp-card">
            {loadingActivity || !activity ? (
              <p className="modal-empty">Loading activity summary…</p>
            ) : (
              <div className="ig-activity-grid">
                <div className="ig-act-card"><strong>{activity.totalPosts}</strong><span>Active posts</span></div>
                <div className="ig-act-card"><strong>{activity.highlightedPosts}</strong><span>Highlights</span></div>
                <div className="ig-act-card"><strong>{activity.savedPosts}</strong><span>Saved</span></div>
                <div className="ig-act-card"><strong>{activity.archivedPosts}</strong><span>Archived</span></div>
                <div className="ig-act-card"><strong>{activity.friendsCount}</strong><span>Friends</span></div>
                <div className="ig-act-card"><strong>{activity.closeFriendsCount}</strong><span>Close Friends</span></div>
                <div className="ig-act-card"><strong>{activity.reactionsGiven}</strong><span>Reactions given</span></div>
                <div className="ig-act-card"><strong>{activity.commentsGiven}</strong><span>Comments</span></div>
                <div className="ig-act-card wide">
                  <strong>{activity.twoFactorEnabled ? 'Protected (2FA ON)' : 'Standard (2FA OFF)'}</strong>
                  <span>
                    Member since {activity.joinedAt ? new Date(activity.joinedAt).toLocaleDateString() : '—'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {section === 'notifications' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              {[
                { key: 'friends', title: 'Friend requests & accepts', desc: 'Get notified when someone adds or accepts you' },
                { key: 'posts', title: 'Likes, reactions & comments', desc: 'Alerts when friends interact with your posts' },
                { key: 'logins', title: 'Security & login alerts', desc: 'Notify on new sign-ins and 2FA changes' },
                { key: 'messages', title: 'Messages', desc: 'In-app message notification preferences' },
              ].map((item) => (
                <label key={item.key} className="alert-pref-row">
                  <input
                    type="checkbox"
                    checked={notifPrefs[item.key] !== false}
                    disabled={savingSetting}
                    onChange={(e) =>
                      updateSettings({ notifPrefs: { ...notifPrefs, [item.key]: e.target.checked } }, 'Notification preference saved')
                    }
                  />
                  <div>
                    <strong>{item.title}</strong>
                    <span>{item.desc}</span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {section === 'privacy' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              {[
                {
                  val: 'public',
                  title: 'Public account',
                  desc: 'Anyone on KRCC can view your profile, posts, highlights, and friends list.',
                },
                {
                  val: 'personal',
                  title: 'Personal account',
                  desc: 'Shows a Personal badge on your profile — friends see full activity, discoverable to everyone.',
                },
                {
                  val: 'private',
                  title: 'Private account',
                  desc: 'Only accepted Friends can see your posts, highlights, and friends list (Instagram-style lock).',
                },
              ].map((opt) => (
                <label key={opt.val} className="alert-pref-row">
                  <input
                    type="radio"
                    name="accountMode"
                    checked={accountMode === opt.val}
                    disabled={savingSetting}
                    onChange={() =>
                      updateSettings(
                        { accountMode: opt.val },
                        `Account switched to ${opt.title}`
                      )
                    }
                  />
                  <div>
                    <strong>{opt.title}</strong>
                    <span>{opt.desc}</span>
                  </div>
                </label>
              ))}
              <p className="ig-hint-txt">
                Current mode: <strong style={{ textTransform: 'capitalize' }}>{accountMode}</strong>
              </p>
            </div>
          </div>
        )}

        {section === 'closeFriends' && (
          <div className="pp-tab-body pp-card">
            <p className="ig-hint-txt" style={{ marginBottom: 12 }}>
              Mark trusted friends as Close Friends ({closeFriends.length}).
            </p>
            {friends.length === 0 ? (
              <p className="modal-empty">Add friends first to build your Close Friends list.</p>
            ) : (
              <div className="ig-people-list">
                {friends.map((f) => {
                  const isCf = closeFriends.includes(f.username);
                  return (
                    <div key={f.username} className="ig-people-row">
                      <div className="ig-people-meta">
                        <div className="post-avatar">
                          {f.avatarUrl ? <img src={f.avatarUrl} alt={f.username} /> : (f.name || f.username)[0].toUpperCase()}
                        </div>
                        <div>
                          <div className="ig-people-name">{f.name || f.username}</div>
                          <div className="ig-people-sub">@{f.username}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn-sm ${isCf ? 'cyan' : ''}`}
                        onClick={() => toggleCloseFriend(f.username)}
                      >
                        {isCf ? 'Close Friend' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {section === 'blocked' && (
          <div className="pp-tab-body pp-card">
            <p className="ig-hint-txt" style={{ marginBottom: 12 }}>
              Blocked users cannot send friend requests or appear in your feed.
            </p>
            {blockedUsers.length === 0 ? (
              <div className="ntf-empty">
                <IcoBan size={26} />
                <p>No blocked accounts</p>
                <span>You can block a user from their profile modal anytime.</span>
              </div>
            ) : (
              <div className="ig-people-list">
                {blockedUsers.map((uname) => (
                  <div key={uname} className="ig-people-row">
                    <div className="ig-people-meta">
                      <div className="post-avatar">{uname[0].toUpperCase()}</div>
                      <div>
                        <div className="ig-people-name">@{uname}</div>
                        <div className="ig-people-sub">Blocked</div>
                      </div>
                    </div>
                    <button type="button" className="btn-sm" onClick={() => toggleUnblock(uname)}>
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'messagePrivacy' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              {[
                { val: 'everyone', title: 'Everyone on KRCC', desc: 'Any verified user can find and reach you' },
                { val: 'friends', title: 'Friends only', desc: 'Only accepted friends can message or call you' },
              ].map((opt) => (
                <label key={opt.val} className="alert-pref-row">
                  <input
                    type="radio"
                    name="msgPrivacy"
                    checked={messagePrivacy === opt.val}
                    disabled={savingSetting}
                    onChange={() => updateSettings({ messagePrivacy: opt.val }, 'Message privacy updated')}
                  />
                  <div>
                    <strong>{opt.title}</strong>
                    <span>{opt.desc}</span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {section === 'hiddenWords' && (
          <div className="pp-tab-body pp-card">
            <p className="ig-hint-txt" style={{ marginBottom: 10 }}>
              Feed posts containing any of these words are automatically hidden for you.
            </p>
            <form onSubmit={handleAddHiddenWord} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <input
                className="modal-input"
                style={{ marginBottom: 0, flex: 1 }}
                placeholder="Add word or phrase (e.g. spam)"
                value={wordDraft}
                onChange={(e) => setWordDraft(e.target.value)}
                maxLength={40}
              />
              <button type="submit" className="btn-sm cyan icon-chip" disabled={savingSetting || !wordDraft.trim()}>
                <IcoPlus size={13} /> Add
              </button>
            </form>
            {hiddenWords.length === 0 ? (
              <p className="modal-empty">No hidden words configured.</p>
            ) : (
              <div className="ig-word-chips">
                {hiddenWords.map((w) => (
                  <span key={w} className="ig-word-chip">
                    {w}
                    <button type="button" onClick={() => handleRemoveHiddenWord(w)} aria-label={`Remove ${w}`}>
                      <IcoX size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'personal' && (
          <div className="pp-tab-body pp-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
              <div
                className="pp-avatar-wrap"
                style={{ width: 64, height: 64 }}
                onClick={() => avatarRef.current?.click()}
                title="Change photo"
              >
                {profileAvatar ? (
                  <img src={profileAvatar} alt={currentUser.username} className="pp-avatar" />
                ) : (
                  <span className="pp-avatar fallback">{(profileName || currentUser.username)[0].toUpperCase()}</span>
                )}
                <input ref={avatarRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{profileName || currentUser.username}</div>
                <div style={{ fontSize: 12, color: '#949eb0' }}>{currentUser.email || '—'}</div>
                <button type="button" className="text-link-btn" style={{ marginTop: 4 }} onClick={() => avatarRef.current?.click()}>
                  Change profile photo
                </button>
              </div>
            </div>

            <div className="e2ee-key-box" style={{ marginBottom: 12 }}>
              <span className="icon-chip"><IcoKey size={13} /> DM Identity Key (vault-synced):</span>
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
                  placeholder="Write a short bio…"
                  maxLength={300}
                />
              </div>
              <button type="submit" className="btn-primary-full" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save Personal Info'}
              </button>
            </form>
          </div>
        )}

        {section === 'twoFactor' && (
          <div className="pp-tab-body pp-card">
            <div className="ig-2fa-status-box">
              <div className={`ig-2fa-icon ${twoFactorEnabled ? 'on' : ''}`}>
                <IcoShield size={20} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  Two-Factor Authentication (2FA)
                </div>
                <div style={{ fontSize: 12.5, color: '#949eb0' }}>
                  {twoFactorEnabled
                    ? `Enabled via email OTP · ${backupCodesRemaining} backup codes remaining`
                    : 'Protect your login with a 6-digit email OTP + 8 recovery backup codes.'}
                </div>
              </div>
              <span className={`ig-set-badge ${twoFactorEnabled ? 'on' : ''}`}>
                {twoFactorEnabled ? 'ON' : 'OFF'}
              </span>
            </div>

            {tfaErr && <p className="field-error" style={{ marginTop: 10 }}>{tfaErr}</p>}
            {tfaMsg && <p className="field-info" style={{ marginTop: 10 }}>{tfaMsg}</p>}

            {!twoFactorEnabled && tfaStep === 'idle' && (
              <button type="button" className="btn-primary-full" style={{ marginTop: 14 }} disabled={tfaBusy} onClick={requestEnable2FA}>
                {tfaBusy ? 'Sending OTP…' : 'Turn on 2FA (Send Email OTP)'}
              </button>
            )}

            {tfaStep === 'enable-otp' && (
              <form className="modal-form" style={{ marginTop: 14 }} onSubmit={confirmEnable2FA}>
                <label className="field-label">Enter 6-digit code sent to {tfaMaskedEmail}</label>
                <input
                  className="modal-input"
                  style={{ marginBottom: 0, textAlign: 'center', letterSpacing: '0.2em', fontWeight: 700 }}
                  placeholder="123456"
                  value={tfaOtp}
                  onChange={(e) => setTfaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  maxLength={6}
                  autoFocus
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn-sm" onClick={() => setTfaStep('idle')}>Cancel</button>
                  <button type="submit" className="btn-primary-full" style={{ flex: 1 }} disabled={tfaBusy || tfaOtp.length !== 6}>
                    {tfaBusy ? 'Verifying…' : 'Verify & Enable 2FA'}
                  </button>
                </div>
              </form>
            )}

            {twoFactorEnabled && tfaStep === 'idle' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <button type="button" className="btn-sm cyan" onClick={() => { setTfaStep('regen'); setTfaErr(''); setTfaMsg(''); }}>
                  Regenerate Backup Codes
                </button>
                <button type="button" className="btn-sm danger-outline" onClick={() => { setTfaStep('disable'); setTfaErr(''); setTfaMsg(''); }}>
                  Turn Off 2FA
                </button>
              </div>
            )}

            {tfaStep === 'disable' && (
              <form className="modal-form" style={{ marginTop: 14 }} onSubmit={confirmDisable2FA}>
                <label className="field-label">Confirm with Password</label>
                <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={tfaPass} onChange={(e) => setTfaPass(e.target.value)} placeholder="Current password" />
                <div style={{ textAlign: 'center', fontSize: 11, color: '#677185' }}>OR use email OTP / backup code</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="modal-input" style={{ marginBottom: 0, flex: 1 }} value={tfaOtp} onChange={(e) => setTfaOtp(e.target.value)} placeholder="6-digit OTP or backup code" />
                  <button type="button" className="btn-sm" disabled={tfaBusy} onClick={requestDisable2FA}>Send OTP</button>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn-sm" onClick={() => { setTfaStep('idle'); setTfaPass(''); setTfaOtp(''); }}>Cancel</button>
                  <button type="submit" className="btn-primary-full" style={{ flex: 1 }} disabled={tfaBusy || (!tfaPass && !tfaOtp.trim())}>
                    {tfaBusy ? 'Disabling…' : 'Confirm Disable 2FA'}
                  </button>
                </div>
              </form>
            )}

            {tfaStep === 'regen' && (
              <form className="modal-form" style={{ marginTop: 14 }} onSubmit={handleRegenCodes}>
                {currentUser?.authProvider !== 'google' && (
                  <>
                    <label className="field-label">Current Password</label>
                    <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={tfaPass} onChange={(e) => setTfaPass(e.target.value)} placeholder="Enter password to regenerate codes" />
                  </>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn-sm" onClick={() => { setTfaStep('idle'); setTfaPass(''); }}>Cancel</button>
                  <button type="submit" className="btn-primary-full" style={{ flex: 1 }} disabled={tfaBusy}>
                    {tfaBusy ? 'Generating…' : 'Generate 8 Fresh Codes'}
                  </button>
                </div>
              </form>
            )}

            {tfaBackupCodes.length > 0 && (
              <div className="ig-backup-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }} className="icon-chip">
                    <IcoCheck size={14} /> Recovery Backup Codes
                  </strong>
                  <button type="button" className="f-chip icon-chip" onClick={copyBackupCodes}>
                    <IcoCopy size={12} /> Copy all
                  </button>
                </div>
                <p style={{ fontSize: 11.5, color: '#949eb0', marginBottom: 10 }}>
                  Save these somewhere safe! Each code works once if you lose access to your email.
                </p>
                <div className="ig-backup-grid">
                  {tfaBackupCodes.map((c) => (
                    <code key={c}>{c}</code>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {section === 'password' && (
          <div className="pp-tab-body pp-card">
            <form className="modal-form" onSubmit={handleChangePassword}>
              <p style={{ fontSize: 12, color: '#949eb0' }}>
                When you change your password, a security alert with a reset link will be sent to your email (<strong>{currentUser.email || ''}</strong>), and all other devices will be signed out.
              </p>
              <label className="field-label">Current Password</label>
              <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="Current password" />
              <label className="field-label">New Password</label>
              <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="8+ chars, A–Z, a–z, 0–9, !@#" />
              <PasswordStrengthHint password={newPass} username={currentUser?.username} />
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

        {section === 'sessions' && (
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
                      <button type="button" className="tbl-btn danger" onClick={() => handleRevokeSession(s.sid)}>
                        {s.isCurrent ? 'Logout' : 'Revoke'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {section === 'emailAlerts' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form">
              <p style={{ fontSize: 12, color: '#949eb0' }}>
                Gmail alerts sent to: <strong>{currentUser.email || '—'}</strong>
              </p>
              <label className="alert-pref-row">
                <input type="checkbox" checked disabled />
                <div>
                  <strong>Security &amp; Password Alerts</strong>
                  <span>Password change + reset link, 2FA &amp; role updates (always ON)</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input type="checkbox" checked={emailPrefs.friends !== false} disabled={savingPrefs} onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, friends: e.target.checked })} />
                <div>
                  <strong>Friend Requests &amp; Accepts</strong>
                  <span>Email when someone sends or accepts a friend request</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input type="checkbox" checked={emailPrefs.messages !== false} disabled={savingPrefs} onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, messages: e.target.checked })} />
                <div>
                  <strong>Private Encrypted Messages (DMs)</strong>
                  <span>Max 1 email per 5 min per sender (content is never emailed)</span>
                </div>
              </label>
              <label className="alert-pref-row">
                <input type="checkbox" checked={emailPrefs.profile !== false} disabled={savingPrefs} onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, profile: e.target.checked })} />
                <div>
                  <strong>Profile Updates</strong>
                  <span>Email when name, bio, DOB, gender, or avatar changes</span>
                </div>
              </label>
            </div>
          </div>
        )}
        {section === 'appPush' && (
          <div className="pp-tab-body pp-card">
            <div className="modal-form" style={{ gap: 14 }}>
              <div>
                <h4 style={{ margin: '0 0 6px', fontSize: 15 }}>Web Push Notifications</h4>
                <p style={{ fontSize: 12.5, color: '#949eb0', margin: 0, lineHeight: 1.5 }}>
                  Receive alerts for new direct messages, incoming calls, and scheduled call invites even when the tab is closed.
                </p>
              </div>
              {isIosDevice() && !isStandalonePwa() && (
                <div className="e2ee-key-box" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <strong style={{ fontSize: 12.5 }}>iPhone / iPad Instructions</strong>
                  <span style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.45 }}>
                    Apple requires Web Apps to be installed before Push works. Tap <strong>Share</strong> in Safari, choose <strong>Add to Home Screen</strong>, then open the app from your Home Screen and enable notifications here.
                  </span>
                </div>
              )}
              {pushServerEnabled === false && (
                <div style={{ fontSize: 12, color: '#fbbf24', background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.25)', padding: '9px 12px', borderRadius: 10 }}>
                  {currentUser?.role === 'admin'
                    ? <>Admin setup: Add <code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code> in Render environment variables to enable live Web Push delivery.</>
                    : 'Push notifications are currently unavailable on this server.'}
                </div>
              )}
              {pushError && (
                <div style={{ fontSize: 12, color: '#f87171' }}>{pushError}</div>
              )}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn-sm ${pushSubscribed ? 'danger-outline' : 'green'}`}
                  disabled={pushBusy}
                  onClick={handleTogglePush}
                >
                  {pushBusy ? 'Working…' : (pushSubscribed ? 'Disable Push Notifications' : 'Enable Push Notifications')}
                </button>
                {pushSubscribed && (
                  <button type="button" className="btn-sm cyan" disabled={pushBusy} onClick={handleTestPush}>
                    Send Test Push
                  </button>
                )}
              </div>

              <div style={{ height: 1, background: 'rgba(255,255,255,0.07)', margin: '6px 0' }} />

              <div>
                <h4 style={{ margin: '0 0 6px', fontSize: 15 }}>Install as App (PWA)</h4>
                <p style={{ fontSize: 12.5, color: '#949eb0', margin: '0 0 10px', lineHeight: 1.5 }}>
                  {isStandalonePwa()
                    ? 'You are already running the installed standalone app.'
                    : 'Install to your phone or desktop Home Screen for full-screen launch and fast app switching.'}
                </p>
                {!isStandalonePwa() && (
                  installReady ? (
                    <button type="button" className="btn-sm cyan icon-chip" onClick={handleInstallPwa}>
                      <IcoDownload size={14} />
                      <span>Install App Now</span>
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>
                      {isIosDevice()
                        ? 'Use Safari → Share → Add to Home Screen.'
                        : 'Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.'}
                    </span>
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
