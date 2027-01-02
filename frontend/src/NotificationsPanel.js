import React from 'react';
import {
  IcoBell,
  IcoHeart,
  IcoComment,
  IcoUserPlus,
  IcoCheck,
  IcoLaptop,
  IcoX,
  IcoTrash,
  IcoVideo,
} from './Icons';

function fmtRelTime(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function NotifBadge({ type }) {
  if (type === 'react') {
    return <span className="ntf-kind react"><IcoHeart size={12} filled /></span>;
  }
  if (type === 'comment') {
    return <span className="ntf-kind comment"><IcoComment size={12} /></span>;
  }
  if (type === 'friend_request') {
    return <span className="ntf-kind friend"><IcoUserPlus size={12} /></span>;
  }
  if (type === 'friend_accept') {
    return <span className="ntf-kind accept"><IcoCheck size={12} strokeWidth={2.6} /></span>;
  }
  if (type === 'login') {
    return <span className="ntf-kind login"><IcoLaptop size={12} /></span>;
  }
  if (type === 'session_invite') {
    return <span className="ntf-kind accept"><IcoVideo size={12} /></span>;
  }
  return <span className="ntf-kind"><IcoBell size={12} /></span>;
}

export default function NotificationsPanel({
  open,
  notifications = [],
  unreadCount = 0,
  incomingReqs = [],
  onClose,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
  onAcceptFriend,
  onDeclineFriend,
  onOpenProfile,
  onOpenFeed,
  onOpenSessions,
}) {
  if (!open) return null;

  const visibleNotifs = (notifications || []).filter((n) => {
    if (!n) return false;
    const msg = String(n.message || n.text || '').trim();
    return Boolean(msg);
  });

  return (
    <div className="modal-backdrop ntf-backdrop" onClick={onClose}>
      <div className="ntf-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Notifications">
        <div className="ntf-hdr">
          <h3 className="icon-chip">
            <IcoBell size={16} />
            <span>Notifications</span>
            {unreadCount > 0 && <span className="s-badge">{unreadCount}</span>}
          </h3>
          <div className="ntf-hdr-actions">
            {unreadCount > 0 && (
              <button type="button" className="f-chip" onClick={onMarkAllRead}>
                Mark read
              </button>
            )}
            {visibleNotifs.length > 0 && (
              <button type="button" className="f-chip icon-chip" onClick={onClearAll} title="Clear notifications">
                <IcoTrash size={12} />
              </button>
            )}
            <button type="button" className="modal-close" onClick={onClose} title="Close">
              <IcoX size={16} />
            </button>
          </div>
        </div>

        <div className="ntf-list">
          {incomingReqs.length > 0 && (
            <div className="ntf-req-banner">
              <div className="ntf-sec-title">Pending Friend Requests ({incomingReqs.length})</div>
              {incomingReqs.map((u) => (
                <div key={`req-${u}`} className="ntf-row unread">
                  <button
                    type="button"
                    className="ntf-avatar-btn"
                    onClick={() => { onClose(); onOpenProfile(u); }}
                  >
                    <span className="ntf-avatar-fallback">{(u || '?')[0].toUpperCase()}</span>
                    <NotifBadge type="friend_request" />
                  </button>
                  <div className="ntf-body" onClick={() => { onClose(); onOpenProfile(u); }}>
                    <div className="ntf-msg"><strong>@{u}</strong> sent you a friend request</div>
                    <div className="ntf-time">Pending</div>
                  </div>
                  <div className="ntf-req-btns">
                    <button type="button" className="btn-sm green" onClick={() => onAcceptFriend(u)}>Accept</button>
                    <button type="button" className="btn-sm" onClick={() => onDeclineFriend(u)}>Ignore</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {visibleNotifs.length === 0 && incomingReqs.length === 0 ? (
            <div className="ntf-empty">
              <IcoBell size={28} />
              <p>You&apos;re all caught up.</p>
              <span>Likes, comments, friend requests, and login alerts appear here live.</span>
            </div>
          ) : (
            visibleNotifs.map((n) => {
              const bodyText = String(n.message || n.text || '').trim();
              const displayMsg = n.type === 'session_invite' && n.actor && !bodyText.includes(`@${n.actor}`)
                ? `@${n.actor} ${bodyText}`
                : bodyText;
              return (
                <div
                  key={n.id}
                  className={`ntf-row ${n.read ? '' : 'unread'}`}
                  onClick={() => {
                    if (!n.read && onMarkRead) onMarkRead(n.id);
                    if (n.type === 'react' || n.type === 'comment') {
                      onClose();
                      if (onOpenFeed) onOpenFeed();
                    } else if (n.type === 'session_invite') {
                      onClose();
                      if (onOpenSessions) onOpenSessions(n.targetId || null);
                    } else if ((n.type === 'friend_request' || n.type === 'friend_accept') && n.actor) {
                      onClose();
                      onOpenProfile(n.actor);
                    }
                  }}
                >
                  <div className="ntf-avatar-btn">
                    {n.actorAvatar ? (
                      <img src={n.actorAvatar} alt={n.actor} className="ntf-avatar-img" />
                    ) : (
                      <span className="ntf-avatar-fallback">{(n.actorName || n.actor || 'K')[0].toUpperCase()}</span>
                    )}
                    <NotifBadge type={n.type} />
                  </div>
                  <div className="ntf-body">
                    <div className="ntf-msg">{displayMsg}</div>
                    <div className="ntf-time">{fmtRelTime(n.createdAt)}</div>
                  </div>
                  {!n.read && <span className="ntf-unread-dot" />}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
