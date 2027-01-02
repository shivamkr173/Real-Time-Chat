import React, { useState, useEffect, useRef } from 'react';
import {
  IcoInfo,
  IcoForward,
  IcoLock,
  IcoPin,
  IcoStar,
  IcoTrash,
  IcoX,
  IcoHash,
  IcoFile,
} from './Icons';
import './MessageMenu.css';

function fmtDateTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtShortDur(sec) {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// ─────────────────────────────────────────────
// Crisp SVG Menu Icons (WhatsApp-style, NO AI!)
// ─────────────────────────────────────────────
const IInfo = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
  </svg>
);
const IReply = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" />
  </svg>
);
const ICopy = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const IForward = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 17 20 12 15 7" /><path d="M4 18v-2a4 4 0 0 1 4-4h12" />
  </svg>
);
const IPin = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
  </svg>
);
const IStar = ({ filled }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill={filled ? '#facc15' : 'none'} stroke={filled ? '#facc15' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);
const IEdit = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
  </svg>
);
const ISelect = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
  </svg>
);
const IDelete = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

// ─────────────────────────────────────────────
// Floating Message Context Menu (no AI option!)
// ─────────────────────────────────────────────
export function MessageContextMenu({
  msg,
  isOwn,
  myUsername,
  x,
  y,
  onClose,
  onAction,
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!msg) return null;

  const isStarred = (msg.starredBy || []).includes(myUsername);
  const isPinned = Boolean(msg.pinned);
  const isDeleted = Boolean(msg.deletedForAll);
  const canEdit = isOwn && !isDeleted && !msg.file && Boolean(msg.text) && !msg.text.startsWith('[') && !msg.text.startsWith('🔒 [');
  const canCopy = !isDeleted && Boolean(msg.text);

  // Clamp position inside viewport
  const left = Math.max(10, Math.min((x || window.innerWidth / 2) - 90, window.innerWidth - 220));
  const top = Math.max(10, Math.min((y || window.innerHeight / 2) - 120, window.innerHeight - 390));

  const fire = (action) => {
    onClose();
    onAction(action, msg);
  };

  return (
    <div className="mm-backdrop" onClick={onClose}>
      <div
        ref={menuRef}
        className="mm-menu"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        {!isDeleted && (
          <div className="mm-react-row">
            {['👍', '❤️', '😂', '😮', '😢', '🔥'].map((emo) => {
              const mine = Array.isArray(msg.reactions?.[emo]) && msg.reactions[emo].includes(myUsername);
              return (
                <button
                  key={emo}
                  type="button"
                  className={`mm-react-btn ${mine ? 'active' : ''}`}
                  onClick={() => fire(`react:${emo}`)}
                  title={`React with ${emo}`}
                >
                  {emo}
                </button>
              );
            })}
          </div>
        )}
        <button className="mm-item" onClick={() => fire('info')}>
          <IInfo /><span>Message info</span>
        </button>
        {!isDeleted && (
          <button className="mm-item" onClick={() => fire('reply')}>
            <IReply /><span>Reply</span>
          </button>
        )}
        {canCopy && (
          <button className="mm-item" onClick={() => fire('copy')}>
            <ICopy /><span>Copy</span>
          </button>
        )}
        {!isDeleted && (
          <button className="mm-item" onClick={() => fire('forward')}>
            <IForward /><span>Forward</span>
          </button>
        )}
        {!isDeleted && (
          <button className="mm-item" onClick={() => fire(isPinned ? 'unpin' : 'pin')}>
            <IPin /><span>{isPinned ? 'Unpin' : 'Pin'}</span>
          </button>
        )}
        {!isDeleted && (
          <button className="mm-item" onClick={() => fire(isStarred ? 'unstar' : 'star')}>
            <IStar filled={isStarred} /><span>{isStarred ? 'Unstar' : 'Star'}</span>
          </button>
        )}
        {canEdit && (
          <button className="mm-item" onClick={() => fire('edit')}>
            <IEdit /><span>Edit</span>
          </button>
        )}
        <div className="mm-sep" />
        <button className="mm-item" onClick={() => fire('select')}>
          <ISelect /><span>Select</span>
        </button>
        {!isOwn && !isDeleted && (
          <button className="mm-item danger" onClick={() => fire('report')}>
            <IInfo /><span>Report message</span>
          </button>
        )}
        <button className="mm-item danger" onClick={() => fire('delete')}>
          <IDelete /><span>Delete</span>
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Message Info Modal
// ─────────────────────────────────────────────
export function MessageInfoModal({ msg, myUsername, onClose }) {
  if (!msg) return null;
  const isOwn = msg.sender === myUsername;
  const readBy = (msg.readBy || []).filter((u) => u !== msg.sender);
  const isStarred = (msg.starredBy || []).includes(myUsername);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <h3 className="icon-chip"><IcoInfo size={16} /> Message Info</h3>
          <button className="modal-close" onClick={onClose}><IcoX size={15} /></button>
        </div>
        <div className="mm-info-preview">
          {msg.deletedForAll
            ? <em className="icon-chip"><IcoX size={13} /> This message was deleted</em>
            : (msg.text || (msg.fileName ? <span className="icon-chip"><IcoFile size={13} /> {msg.fileName}</span> : 'Voice / media message'))}
        </div>
        <div className="mm-info-rows">
          <div className="mm-info-row"><span>Sender</span><strong>@{msg.sender}</strong></div>
          <div className="mm-info-row"><span>Sent</span><strong>{fmtDateTime(msg.timestamp)}</strong></div>
          <div className="mm-info-row">
            <span>Status</span>
            <strong>
              {readBy.length > 0 ? `Read by ${readBy.join(', ')}` : (isOwn ? 'Delivered' : 'Received')}
            </strong>
          </div>
          {msg.edited && (
            <div className="mm-info-row"><span>Edited</span><strong>{fmtDateTime(msg.editedAt)}</strong></div>
          )}
          <div className="mm-info-row">
            <span>Encryption</span>
            <strong className="icon-chip">
              {msg.encrypted
                ? <><IcoLock size={12} /> {msg.peer || msg.recipient ? 'Client-side (Key-Synced)' : 'End-to-End Encrypted'}</>
                : 'TLS in transit'}
            </strong>
          </div>
          {msg.forwarded && (
            <div className="mm-info-row"><span>Tag</span><strong className="icon-chip"><IcoForward size={12} /> Forwarded</strong></div>
          )}
          {msg.pinned && (
            <div className="mm-info-row"><span>Pinned</span><strong className="icon-chip"><IcoPin size={12} /> By @{msg.pinnedBy}</strong></div>
          )}
          {isStarred && (
            <div className="mm-info-row"><span>Starred</span><strong className="icon-chip"><IcoStar size={12} filled /> Yes</strong></div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Forward Message Modal (Friends + Rooms)
// ─────────────────────────────────────────────
export function ForwardModal({ messages = [], friends = [], rooms = [], onForward, onClose }) {
  const [q, setQ] = useState('');
  const [sending, setSending] = useState(false);

  if (!messages.length) return null;
  const query = q.trim().toLowerCase();
  const filteredFriends = friends.filter((f) =>
    !query || (f.username || '').toLowerCase().includes(query) || (f.name || '').toLowerCase().includes(query)
  );
  const filteredRooms = rooms.filter((r) =>
    !query || (r.name || '').toLowerCase().includes(query)
  );

  const pick = async (dest) => {
    setSending(true);
    try {
      await onForward(dest, messages);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <h3 className="icon-chip"><IcoForward size={16} /> Forward {messages.length > 1 ? `${messages.length} messages` : 'message'}</h3>
          <button className="modal-close" onClick={onClose}><IcoX size={15} /></button>
        </div>
        <input
          className="modal-input"
          placeholder="Search friend or room..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        <div className="modal-list" style={{ maxHeight: 320 }}>
          {filteredFriends.length > 0 && <div className="mm-fwd-section">Friends (Encrypted)</div>}
          {filteredFriends.map((f) => (
            <div key={`f-${f.username}`} className="modal-user-row">
              <div className="modal-user-info">
                <span className="modal-uname">{f.name || f.username} <span className="muted-txt">@{f.username}</span></span>
                <span className={`modal-status icon-chip ${f.online ? 'on' : ''}`}>{f.online ? 'Online' : 'Offline'} · <IcoLock size={10} /> Encrypted</span>
              </div>
              <button className="btn-sm green" disabled={sending} onClick={() => pick({ type: 'dm', peer: f.username })}>
                Send
              </button>
            </div>
          ))}
          {filteredRooms.length > 0 && <div className="mm-fwd-section">Rooms</div>}
          {filteredRooms.map((r) => (
            <div key={`r-${r.name}`} className="modal-user-row">
              <div className="modal-user-info">
                <span className="modal-uname icon-chip">{r.isPrivate ? <IcoLock size={12} /> : <IcoHash size={12} />} {r.name}</span>
                <span className="modal-status">{r.isPrivate ? 'Private Room' : 'Public Room'}</span>
              </div>
              <button className="btn-sm cyan" disabled={sending} onClick={() => pick({ type: 'room', name: r.name, isPrivate: r.isPrivate })}>
                Send
              </button>
            </div>
          ))}
          {!filteredFriends.length && !filteredRooms.length && (
            <p className="sidebar-empty">No matching friends or rooms.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Delete Message Modal (Delete for me / Delete for everyone)
// ─────────────────────────────────────────────
export function DeleteMessageModal({ messages = [], myUsername, isAdmin = false, onDeleteMe, onDeleteEveryone, onClose }) {
  if (!messages.length) return null;
  const canEveryone = messages.every((m) => (m.sender === myUsername || isAdmin) && !m.deletedForAll);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <h3 className="icon-chip"><IcoTrash size={16} /> Delete {messages.length > 1 ? `${messages.length} messages` : 'message'}?</h3>
          <button className="modal-close" onClick={onClose}><IcoX size={15} /></button>
        </div>
        <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 14px' }}>
          Choose how you want to delete:
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {canEveryone && (
            <button
              className="btn-sm"
              style={{ background: '#dc2626', color: '#fff', padding: '10px 14px', borderRadius: 10 }}
              onClick={() => { onDeleteEveryone(messages); onClose(); }}
            >
              Delete for everyone
            </button>
          )}
          <button
            className="btn-sm"
            style={{ background: 'rgba(255,255,255,0.1)', color: '#f1f5f9', padding: '10px 14px', borderRadius: 10 }}
            onClick={() => { onDeleteMe(messages); onClose(); }}
          >
            Delete for me
          </button>
          <button
            className="btn-sm"
            style={{ background: 'transparent', color: '#94a3b8', padding: '8px 14px' }}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Separate Call History Sidebar Tab
// (Clearing call history NEVER deletes friend chats!)
// ─────────────────────────────────────────────
export function CallsHistoryTab({
  calls = [],
  myUsername,
  friends = [],
  onCallBack,
  onDeleteOne,
  onClearAll,
  onOpenProfile,
  onOpenAddFriend,
}) {
  const [friendQ, setFriendQ] = useState('');
  const friendSet = new Set(friends.map((f) => f.username));
  const query = friendQ.trim().toLowerCase();
  const quickCallFriends = [...friends]
    .filter((f) => !query || (f.username || '').toLowerCase().includes(query) || (f.name || '').toLowerCase().includes(query))
    .sort((a, b) => Number(Boolean(b.online)) - Number(Boolean(a.online)));

  return (
    <div className="sidebar-scroll">
      <div className="sidebar-title-row">
        <span className="sidebar-title">Start a Call</span>
        {onOpenAddFriend && (
          <button className="mini-add-btn" onClick={onOpenAddFriend} title="Find & add friends to call">
            + Add
          </button>
        )}
      </div>

      {friends.length > 4 && (
        <div className="friend-filter-box" style={{ paddingTop: 0 }}>
          <input
            className="friend-search-inp"
            placeholder="Search friend to call..."
            value={friendQ}
            onChange={(e) => setFriendQ(e.target.value)}
          />
        </div>
      )}

      {friends.length === 0 ? (
        <div className="calls-empty-friends">
          <p className="sidebar-empty" style={{ padding: '6px 10px' }}>
            Add friends first to start a voice or video call.
          </p>
          {onOpenAddFriend && (
            <button className="calls-add-cta" onClick={onOpenAddFriend}>
              + Find Friends
            </button>
          )}
        </div>
      ) : (
        <div className="calls-quick-list">
          {quickCallFriends.map((f) => (
            <div key={`qc-${f.username}`} className="call-log-row quick">
              <div
                className="call-log-avatar-wrap"
                onClick={() => onOpenProfile && onOpenProfile(f.username)}
                title={`View ${f.username}'s profile`}
              >
                <div className="call-log-avatar">
                  {f.avatarUrl ? (
                    <img src={f.avatarUrl} alt={f.username} />
                  ) : (
                    <span>{(f.username?.[0] || '?').toUpperCase()}</span>
                  )}
                </div>
                <span className={`qc-dot ${f.online ? 'on' : ''}`} />
              </div>
              <div className="call-log-meta">
                <div className="call-log-name">{f.name || f.username}</div>
                <div className="call-log-sub">
                  {f.online ? '● Online' : '○ Offline'} · @{f.username}
                </div>
              </div>
              <div className="call-log-actions">
                <button
                  className="call-log-btn voice"
                  onClick={() => onCallBack(f.username, 'audio')}
                  title={`Voice call ${f.username}`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                </button>
                <button
                  className="call-log-btn video"
                  onClick={() => onCallBack(f.username, 'video')}
                  title={`Video call ${f.username}`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="23 7 16 12 23 17 23 7" />
                    <rect x="1" y="5" width="15" height="14" rx="2" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
          {quickCallFriends.length === 0 && (
            <p className="sidebar-empty" style={{ padding: '6px 10px' }}>No matching friends.</p>
          )}
        </div>
      )}

      <div className="sidebar-title-row" style={{ marginTop: 6, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 12 }}>
        <span className="sidebar-title">Call History</span>
        {calls.length > 0 && (
          <button
            className="mini-clear-btn"
            onClick={() => {
              if (window.confirm('Only your call history will be cleared — your chat messages with friends will remain safe. Continue?')) {
                onClearAll();
              }
            }}
            title="Clear only call history (chats remain safe)"
          >
            Clear
          </button>
        )}
      </div>

      {calls.length === 0 && (
        <p className="sidebar-empty" style={{ paddingTop: 6 }}>
          No recent calls.<br />
          <span style={{ fontSize: 11, opacity: 0.75 }}>Call history is stored separately — your chats always remain safe.</span>
        </p>
      )}

      {calls.map((c) => {
        const isOutgoing = c.host === myUsername;
        const others = (c.allParticipants || []).filter((u) => u !== myUsername);
        const primary = others[0] || c.host;
        const profiles = c.profiles || {};
        const title = others.length > 1
          ? `Group (${others.map((u) => profiles[u]?.displayName || u).join(', ')})`
          : (profiles[primary]?.displayName || primary || 'Call');
        const didJoin = (c.joinedParticipants || []).includes(myUsername);
        const isMissed = !isOutgoing && !didJoin;
        const wasDeclined = (c.declinedBy || []).includes(myUsername) || c.status === 'declined';
        const isVideo = c.callType === 'video';
        const dur = fmtShortDur(c.durationSec);
        const statusLabel = isOutgoing
          ? (c.status === 'completed' ? `↗ Outgoing ${dur ? `· ${dur}` : ''}` : `↗ ${c.status === 'declined' ? 'Declined' : 'No answer'}`)
          : isMissed
            ? `↙ ${wasDeclined ? 'Declined' : 'Missed'} ${isVideo ? 'video' : 'voice'} call`
            : `↙ Incoming ${dur ? `· ${dur}` : ''}`;

        return (
          <div key={c.id} className="call-log-row">
            <div
              className="call-log-avatar"
              onClick={() => primary && onOpenProfile && onOpenProfile(primary)}
              title={`View ${primary}'s profile`}
            >
              {(profiles[primary]?.avatar) ? (
                <img src={profiles[primary].avatar} alt={primary} />
              ) : (
                <span>{(primary?.[0] || '?').toUpperCase()}</span>
              )}
            </div>
            <div className="call-log-meta">
              <div className={`call-log-name ${isMissed ? 'missed' : ''}`}>{title}</div>
              <div className={`call-log-sub ${isMissed ? 'missed' : ''}`}>{statusLabel}</div>
              <div className="call-log-time">{fmtDateTime(c.startedAt)}</div>
            </div>
            <div className="call-log-actions">
              {friendSet.has(primary) && (
                <button
                  className={`call-log-btn ${isVideo ? 'video' : 'voice'}`}
                  onClick={() => onCallBack(primary, isVideo ? 'video' : 'audio')}
                  title={`Call ${primary} back`}
                >
                  {isVideo ? (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="23 7 16 12 23 17 23 7" />
                      <rect x="1" y="5" width="15" height="14" rx="2" />
                    </svg>
                  ) : (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                  )}
                </button>
              )}
              <button
                className="call-log-btn del"
                onClick={() => onDeleteOne(c.id)}
                title="Remove from call log"
              >
                ×
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
