import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import socket from './socket';
import { IcoX, IcoLock, IcoUserPlus, IcoCheck, IcoMessage, IcoUsers } from './Icons';

export default function FriendsListModal({
  targetUsername,
  targetName,
  token,
  isSelf = false,
  onClose,
  onOpenProfile,
  onMessage,
  onUnfriend,
  showToast,
}) {
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(targetUsername)}/friends`, { token });
      setLocked(Boolean(res.isPrivateLocked));
      setFriends(res.friends || []);
    } catch {
      setFriends([]);
    } finally {
      setLoading(false);
    }
  }, [targetUsername, token]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddFriend = (uname) => {
    socket.send({ type: 'FRIEND_REQUEST', target: uname });
    setFriends((prev) => prev.map((f) => (f.username === uname ? { ...f, requestedByMe: true } : f)));
    if (showToast) showToast(`Friend request sent to @${uname}`);
  };

  const handleAccept = (uname) => {
    socket.send({ type: 'FRIEND_ACCEPT', target: uname });
    setFriends((prev) => prev.map((f) => (f.username === uname ? { ...f, requestedMe: false, isFriend: true } : f)));
    if (showToast) showToast(`You and @${uname} are now friends`);
  };

  const handleUnfriendClick = async (uname) => {
    if (!window.confirm(`Unfriend @${uname}? Your old chat history will stay safe.`)) return;
    try {
      if (onUnfriend) {
        await onUnfriend(uname);
      } else {
        await apiFetch(`/api/friends/${encodeURIComponent(uname)}/unfriend`, { method: 'POST', token });
      }
      setFriends((prev) => (isSelf ? prev.filter((f) => f.username !== uname) : prev.map((f) => (f.username === uname ? { ...f, isFriend: false } : f))));
      if (showToast) showToast(`Unfriended @${uname}`);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 240 }}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-hdr">
          <h3 className="icon-chip">
            <IcoUsers size={16} />
            <span>{isSelf ? 'Your Friends' : `${targetName || targetUsername}'s Friends`}</span>
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IcoX size={16} />
          </button>
        </div>

        {loading ? (
          <p className="modal-empty">Loading friends…</p>
        ) : locked ? (
          <div className="ntf-empty" style={{ padding: '28px 16px' }}>
            <IcoLock size={24} />
            <p>Private account</p>
            <span>Add @{targetUsername} as a friend to see their friends list.</span>
          </div>
        ) : friends.length === 0 ? (
          <p className="modal-empty">No friends yet.</p>
        ) : (
          <div className="ig-people-list" style={{ maxHeight: 380, overflowY: 'auto' }}>
            {friends.map((f) => (
              <div key={f.username} className="ig-people-row">
                <button
                  type="button"
                  className="ig-people-meta"
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', flex: 1 }}
                  onClick={() => { onClose(); if (onOpenProfile) onOpenProfile(f.username); }}
                >
                  <div className="post-avatar" style={{ position: 'relative' }}>
                    {f.avatarUrl ? <img src={f.avatarUrl} alt={f.username} /> : (f.name || f.username)[0].toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="ig-people-name">{f.name || f.username}</div>
                    <div className="ig-people-sub">@{f.username}{f.online ? ' · Online' : ''}</div>
                  </div>
                </button>

                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  {f.isSelf ? (
                    <span className="ig-set-val" style={{ fontSize: 11.5 }}>You</span>
                  ) : f.isFriend ? (
                    <>
                      {onMessage && (
                        <button
                          type="button"
                          className="btn-sm icon-chip"
                          title="Message"
                          onClick={() => { onClose(); onMessage(f.username); }}
                        >
                          <IcoMessage size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-sm danger-outline"
                        onClick={() => handleUnfriendClick(f.username)}
                      >
                        Unfriend
                      </button>
                    </>
                  ) : f.requestedMe ? (
                    <button type="button" className="btn-sm green icon-chip" onClick={() => handleAccept(f.username)}>
                      <IcoCheck size={12} /> Accept
                    </button>
                  ) : f.requestedByMe ? (
                    <span className="badge-pending" style={{ fontSize: 11, padding: '4px 8px' }}>Requested</span>
                  ) : (
                    <button type="button" className="btn-sm cyan icon-chip" onClick={() => handleAddFriend(f.username)}>
                      <IcoUserPlus size={12} /> Add
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
