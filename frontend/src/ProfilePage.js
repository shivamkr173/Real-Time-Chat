import React, { useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import { PostComposer, PostCard } from './PostCard';
import SettingsView from './SettingsView';
import FriendsListModal from './FriendsListModal';
import {
  IcoGrid,
  IcoStar,
  IcoBookmark,
  IcoMenu,
  IcoPlus,
  IcoShield,
  IcoEdit,
  IcoCheck,
  IcoX,
  IcoCamera,
} from './Icons';

export default function ProfilePage({
  token,
  currentUser,
  onUserUpdate,
  friends = [],
  onSendFriendRequest,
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
  onMessageFriend,
  onOpenAdmin,
  onOpenLegal,
  onLogout,
  showToast,
}) {
  const [viewMode, setViewMode] = useState('profile'); // 'profile' | 'settings'
  const [settingsSection, setSettingsSection] = useState('menu');
  const [contentTab, setContentTab] = useState('posts'); // 'posts' | 'highlights' | 'saved'
  const [showComposer, setShowComposer] = useState(false);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [savedPosts, setSavedPosts] = useState([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [dismissedSug, setDismissedSug] = useState(() => new Set());
  const avatarInputRef = useRef(null);
  const username = currentUser.username;

  const openSettings = (sec = 'menu') => {
    setSettingsSection(sec);
    setViewMode('settings');
  };

  const loadSuggestions = useCallback(async () => {
    try {
      const res = await apiFetch('/api/users/suggestions', { token });
      setSuggestions(res.suggestions || []);
    } catch {
      setSuggestions([]);
    }
  }, [token]);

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

  useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions]);

  useEffect(() => {
    if (contentTab === 'saved') loadSaved();
  }, [contentTab, loadSaved]);

  const handleShareProfile = async () => {
    const shareUrl = `${window.location.origin}/?u=${encodeURIComponent(username)}`;
    const shareData = {
      title: `${profileName || username} (@${username}) on KRCC`,
      text: profileBio || `Connect with @${username} on KRCC Chat`,
      url: shareUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch {}
    try {
      await navigator.clipboard.writeText(shareUrl);
      if (showToast) showToast('Profile link copied');
    } catch {
      if (showToast) showToast(`@${username}`);
    }
  };

  const handleAddSuggested = async (targetUser) => {
    if (onSendFriendRequest) {
      onSendFriendRequest(targetUser.username);
    }
    setSuggestions((prev) =>
      prev.map((u) => (u.username === targetUser.username ? { ...u, requestedByMe: true } : u))
    );
    if (showToast) showToast(`Friend request sent to @${targetUser.username}`);
  };

  if (viewMode === 'settings') {
    return (
      <SettingsView
        initialSection={settingsSection}
        onBackToProfile={() => setViewMode('profile')}
        token={token}
        currentUser={currentUser}
        onUserUpdate={onUserUpdate}
        friends={friends}
        profileName={profileName}
        setProfileName={setProfileName}
        profileBio={profileBio}
        setProfileBio={setProfileBio}
        profileStatus={profileStatus}
        setProfileStatus={setProfileStatus}
        profileGender={profileGender}
        setProfileGender={setProfileGender}
        profileDob={profileDob}
        setProfileDob={setProfileDob}
        profileAvatar={profileAvatar}
        handleAvatarChange={handleAvatarChange}
        keyBundle={keyBundle}
        curPass={curPass}
        setCurPass={setCurPass}
        newPass={newPass}
        setNewPass={setNewPass}
        confirmNewPass={confirmNewPass}
        setConfirmNewPass={setConfirmNewPass}
        passErr={passErr}
        setPassErr={setPassErr}
        passMsg={passMsg}
        setPassMsg={setPassMsg}
        savingPass={savingPass}
        handleChangePassword={handleChangePassword}
        sessions={sessions}
        loadingSessions={loadingSessions}
        loadSessions={loadSessions}
        handleRevokeSession={handleRevokeSession}
        handleRevokeOtherSessions={handleRevokeOtherSessions}
        emailPrefs={emailPrefs}
        savingPrefs={savingPrefs}
        handleSaveEmailPrefs={handleSaveEmailPrefs}
        onOpenProfile={onOpenProfile}
        onOpenAdmin={onOpenAdmin}
        onOpenLegal={onOpenLegal}
        onLogout={onLogout}
        showToast={showToast}
      />
    );
  }

  const activePosts = myPosts.filter((p) => !p.archived);
  const highlightedPosts = activePosts.filter((p) => p.highlighted);
  const visibleSuggestions = suggestions.filter((s) => !dismissedSug.has(s.username));

  // Complete your profile checklist (Instagram-style horizontal cards)
  const completionItems = [
    {
      key: 'photo',
      done: Boolean(profileAvatar),
      icon: IcoCamera,
      title: 'Add profile photo',
      desc: 'Help friends recognize you easily.',
      cta: 'Add photo',
      action: () => avatarInputRef.current?.click(),
    },
    {
      key: 'bio',
      done: Boolean(profileBio && profileBio.trim().length > 0),
      icon: IcoEdit,
      title: 'Add bio',
      desc: 'Tell friends a little bit about yourself.',
      cta: 'Add bio',
      action: () => openSettings('personal'),
    },
    {
      key: '2fa',
      done: Boolean(currentUser?.twoFactorEnabled),
      icon: IcoShield,
      title: 'Turn on 2FA',
      desc: 'Add extra security with email OTP.',
      cta: 'Enable 2FA',
      action: () => openSettings('twoFactor'),
    },
    {
      key: 'post',
      done: activePosts.length > 0,
      icon: IcoStar,
      title: 'Create first post',
      desc: 'Share your first update or highlight.',
      cta: 'Create post',
      action: () => { setContentTab('posts'); setShowComposer(true); },
    },
  ];
  const completedCount = completionItems.filter((c) => c.done).length;
  const allComplete = completedCount === completionItems.length;

  const displayedPosts =
    contentTab === 'highlights'
      ? highlightedPosts
      : contentTab === 'saved'
      ? savedPosts
      : activePosts;

  return (
    <div className="slide-page profile-page">
      <div className="slide-page-inner">
        {/* Instagram-style Profile Top Bar */}
        <div className="ig-pp-topbar">
          <div className="ig-pp-handle">
            <span>{username}</span>
            {(currentUser?.accountMode === 'personal' || currentUser?.accountMode === 'private' || currentUser?.isPrivateAccount) && (
              <span className="ig-priv-dot" title="Account type">
                {currentUser?.accountMode === 'private' || currentUser?.isPrivateAccount ? 'Private' : 'Personal'}
              </span>
            )}
          </div>
          <div className="ig-pp-top-actions">
            <button
              type="button"
              className="ig-icon-btn"
              onClick={() => { setContentTab('posts'); setShowComposer((v) => !v); }}
              title="Create post"
              aria-label="Create post"
            >
              <IcoPlus size={20} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              onClick={() => openSettings('menu')}
              title="Settings and activity"
              aria-label="Settings and activity"
            >
              <IcoMenu size={20} />
            </button>
          </div>
        </div>

        {/* Profile Hero */}
        <div className="ig-pp-hero">
          <div
            className="pp-avatar-wrap ig-avatar-ring"
            onClick={() => avatarInputRef.current?.click()}
            title="Tap to change profile photo"
          >
            {profileAvatar ? (
              <img src={profileAvatar} alt={username} className="pp-avatar" />
            ) : (
              <span className="pp-avatar fallback">{(profileName || username)[0].toUpperCase()}</span>
            )}
            <span className="ig-avatar-plus" aria-hidden="true"><IcoPlus size={12} strokeWidth={2.8} /></span>
            <input ref={avatarInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
          </div>

          <div className="ig-pp-meta">
            <div className="ig-pp-fullname">{profileName || username}</div>
            <div className="pp-stats ig-pp-stats">
              <div className="pp-stat">
                <strong>{activePosts.length}</strong>
                <span>posts</span>
              </div>
              <button
                type="button"
                className="pp-stat"
                onClick={() => setShowFriendsModal(true)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, textAlign: 'left' }}
                title="View your friends"
              >
                <strong>{friends.length}</strong>
                <span style={{ color: '#2dd4bf' }}>friends</span>
              </button>
              <div className="pp-stat">
                <strong>{highlightedPosts.length}</strong>
                <span>highlights</span>
              </div>
            </div>
          </div>
        </div>

        <div className="ig-pp-bio-block">
          <span className="ig-handle-chip">@{username}</span>
          {profileStatus && <span className="ig-status-chip">{profileStatus}</span>}
          {profileBio && <p className="pp-bio" style={{ marginTop: 6 }}>{profileBio}</p>}
        </div>

        {/* Primary Profile Action Buttons */}
        <div className="ig-pp-actions">
          <button type="button" className="ig-pp-btn" onClick={() => openSettings('personal')}>
            Edit profile
          </button>
          <button type="button" className="ig-pp-btn" onClick={handleShareProfile}>
            Share profile
          </button>
          <button
            type="button"
            className="ig-pp-btn icon-only"
            onClick={() => openSettings('twoFactor')}
            title={currentUser?.twoFactorEnabled ? '2FA Enabled' : 'Set up 2FA'}
            aria-label="Two-factor security"
          >
            <IcoShield size={16} style={{ color: currentUser?.twoFactorEnabled ? '#34d399' : undefined }} />
          </button>
        </div>

        {/* Discover People Carousel */}
        {visibleSuggestions.length > 0 && (
          <section className="ig-discover-section" aria-label="Discover people">
            <div className="ig-sec-hdr">
              <span>Discover people</span>
              <span className="ig-sec-sub">{visibleSuggestions.length} suggested</span>
            </div>
            <div className="ig-hscroll">
              {visibleSuggestions.map((u) => (
                <div key={u.username} className="ig-disc-card">
                  <button
                    type="button"
                    className="ig-disc-dismiss"
                    onClick={() => setDismissedSug((prev) => new Set([...prev, u.username]))}
                    aria-label={`Dismiss ${u.username}`}
                  >
                    <IcoX size={13} />
                  </button>
                  <button
                    type="button"
                    className="ig-disc-avatar-btn"
                    onClick={() => onOpenProfile && onOpenProfile(u.username)}
                  >
                    {u.avatarUrl ? (
                      <img src={u.avatarUrl} alt={u.username} className="ig-disc-avatar" />
                    ) : (
                      <span className="ig-disc-avatar fallback">{(u.name || u.username)[0].toUpperCase()}</span>
                    )}
                  </button>
                  <div className="ig-disc-name">{u.name || u.username}</div>
                  <div className="ig-disc-sub">
                    {u.mutuals > 0 ? `${u.mutuals} mutual${u.mutuals > 1 ? 's' : ''}` : 'Suggested for you'}
                  </div>
                  <button
                    type="button"
                    className={`ig-disc-btn ${u.requestedByMe ? 'sent' : ''}`}
                    disabled={u.requestedByMe}
                    onClick={() => handleAddSuggested(u)}
                  >
                    {u.requestedByMe ? 'Requested' : 'Add Friend'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3-Tab Content Bar (Posts | Highlights | Saved) */}
        <div className="ig-pp-content-tabs">
          <button
            type="button"
            className={`ig-ctab ${contentTab === 'posts' ? 'active' : ''}`}
            onClick={() => setContentTab('posts')}
            aria-label="Posts"
          >
            <IcoGrid size={19} />
          </button>
          <button
            type="button"
            className={`ig-ctab ${contentTab === 'highlights' ? 'active' : ''}`}
            onClick={() => setContentTab('highlights')}
            aria-label="Highlights"
          >
            <IcoStar size={19} filled={contentTab === 'highlights'} />
          </button>
          <button
            type="button"
            className={`ig-ctab ${contentTab === 'saved' ? 'active' : ''}`}
            onClick={() => setContentTab('saved')}
            aria-label="Saved"
          >
            <IcoBookmark size={19} filled={contentTab === 'saved'} />
          </button>
        </div>

        {/* Inline Composer when toggled */}
        {showComposer && contentTab !== 'saved' && (
          <div style={{ marginBottom: 12 }}>
            <PostComposer
              token={token}
              showToast={showToast}
              placeholder="Share a post or highlight on your profile…"
              onCreated={(post) => {
                if (!post) return;
                setMyPosts((prev) => [post, ...prev.filter((x) => x.id !== post.id)]);
                setShowComposer(false);
              }}
            />
          </div>
        )}

        {/* Tab Feed Content */}
        {(contentTab === 'saved' ? loadingSaved : loadingMyPosts) ? (
          <p className="modal-empty">Loading…</p>
        ) : displayedPosts.length === 0 ? (
          <div className="ig-empty-space">
            <h3>
              {contentTab === 'posts'
                ? 'Create your first post'
                : contentTab === 'highlights'
                ? 'No highlights yet'
                : 'No saved posts yet'}
            </h3>
            <p>
              {contentTab === 'posts'
                ? 'Give this space some love.'
                : contentTab === 'highlights'
                ? 'Star any post to feature it here.'
                : 'Bookmark posts from your feed to keep them handy.'}
            </p>
            {contentTab === 'posts' && (
              <button type="button" className="ig-create-cta" onClick={() => setShowComposer(true)}>
                Create
              </button>
            )}
          </div>
        ) : (
          <div className="posts-list">
            {displayedPosts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                token={token}
                currentUser={currentUser}
                onUserUpdate={onUserUpdate}
                onOpenProfile={onOpenProfile}
                showToast={showToast}
                onUpdated={(updated) => {
                  if (contentTab === 'saved') {
                    if (updated.savedByMe === false) {
                      setSavedPosts((prev) => prev.filter((x) => x.id !== updated.id));
                    } else {
                      setSavedPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                    }
                  } else if (updated.archived) {
                    setMyPosts((prev) => prev.filter((x) => x.id !== updated.id));
                  } else {
                    setMyPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                  }
                }}
                onDeleted={(id) => {
                  setMyPosts((prev) => prev.filter((x) => x.id !== id));
                  setSavedPosts((prev) => prev.filter((x) => x.id !== id));
                }}
              />
            ))}
          </div>
        )}

        {/* Complete Your Profile Strip */}
        {!allComplete && (
          <section className="ig-complete-section" aria-label="Complete your profile">
            <div className="ig-sec-hdr">
              <span>Complete your profile</span>
              <span className="ig-sec-sub">{completedCount} of {completionItems.length} complete</span>
            </div>
            <div className="ig-hscroll">
              {completionItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.key} className={`ig-comp-card ${item.done ? 'done' : ''}`}>
                    <div className="ig-comp-icon-wrap">
                      <Icon size={22} />
                      {item.done && (
                        <span className="ig-comp-check"><IcoCheck size={11} strokeWidth={3} /></span>
                      )}
                    </div>
                    <div className="ig-comp-title">{item.title}</div>
                    <div className="ig-comp-desc">{item.desc}</div>
                    <button
                      type="button"
                      className={`ig-comp-btn ${item.done ? 'done' : ''}`}
                      onClick={item.action}
                    >
                      {item.done ? 'Done' : item.cta}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Quick Admin Link if Admin */}
        {currentUser.role === 'admin' && (
          <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>
            <button type="button" className="btn-sm cyan icon-chip" onClick={onOpenAdmin}>
              <IcoShield size={13} /> Open Admin Control Centre
            </button>
          </div>
        )}

        {showFriendsModal && (
          <FriendsListModal
            targetUsername={username}
            targetName={profileName || username}
            token={token}
            isSelf={true}
            onClose={() => setShowFriendsModal(false)}
            onOpenProfile={onOpenProfile}
            onMessage={onMessageFriend}
            showToast={showToast}
          />
        )}
      </div>
    </div>
  );
}
