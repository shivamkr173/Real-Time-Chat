import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiFetch } from './api';
import socket from './socket';
import { IcoArrowLeft, IcoUsers, IcoSend, IcoUserPlus, IcoLogOut, IcoX } from './Icons';

export default function GroupChatView({
  group,
  token,
  currentUser,
  friends = [],
  onBack,
  onOpenProfile,
  onGroupUpdated,
  onGroupLeft,
  showToast,
}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const bottomRef = useRef(null);

  const loadMessages = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch(`/api/groups/${encodeURIComponent(group.id)}/messages`, { token });
      setMessages(res.messages || []);
    } catch (err) {
      if (!silent && showToast) showToast(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [group.id, token, showToast]);

  useEffect(() => {
    loadMessages(false);
  }, [loadMessages]);

  useEffect(() => {
    const off = socket.on('GROUP_MESSAGE', (d) => {
      if (d.groupId !== group.id || !d.message) return;
      setMessages((prev) => (prev.some((m) => m.id === d.message.id) ? prev : [...prev, d.message]));
    });
    const offReconnect = socket.on('_connected', () => {
      loadMessages(true);
    });
    return () => {
      off();
      offReconnect();
    };
  }, [group.id, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    socket.send({
      type: 'GROUP_MESSAGE',
      groupId: group.id,
      text: clean,
      id: `gmsg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
    setText('');
  };

  const handleAddMember = async (uname) => {
    try {
      const res = await apiFetch(`/api/groups/${encodeURIComponent(group.id)}/members`, {
        method: 'POST',
        token,
        body: { username: uname },
      });
      if (res.group && onGroupUpdated) onGroupUpdated(res.group);
      if (showToast) showToast(`Added @${uname} to ${group.name}`);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  const handleLeave = async () => {
    if (!window.confirm(`Leave group "${group.name}"?`)) return;
    try {
      await apiFetch(`/api/groups/${encodeURIComponent(group.id)}/leave`, { method: 'POST', token });
      if (showToast) showToast(`Left "${group.name}"`);
      if (onGroupLeft) onGroupLeft(group.id);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  const memberSet = new Set(group.members || []);
  const addableFriends = friends.filter((f) => !memberSet.has(f.username));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Header */}
      <div className="chat-header" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back">
          <IcoArrowLeft size={19} />
        </button>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 11,
            background: 'linear-gradient(135deg, #0f766e, #0e7490)',
            color: '#f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <IcoUsers size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setShowInfo(true)}>
          <div style={{ fontWeight: 700, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {group.name}
          </div>
          <div style={{ fontSize: 11.5, color: '#949eb0' }}>
            {(group.members || []).length} members · Tap for info
          </div>
        </div>
        <button type="button" className="btn-sm icon-chip" onClick={() => setShowInfo(true)}>
          <IcoUsers size={13} /> Info
        </button>
      </div>

      {/* Messages */}
      <div className="messages-container" style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {loading ? (
          <p className="modal-empty">Loading group messages…</p>
        ) : messages.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><IcoUsers size={30} /></div>
            <p>Group &ldquo;{group.name}&rdquo; is ready — say hi!</p>
          </div>
        ) : (
          messages.map((m) => {
            const isOwn = m.sender === currentUser.username;
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: isOwn ? 'flex-end' : 'flex-start',
                  maxWidth: '78%',
                  background: isOwn ? 'linear-gradient(140deg, #0f766e 0%, #0e7490 100%)' : '#1b202a',
                  border: isOwn ? 'none' : '1px solid rgba(255,255,255,0.07)',
                  borderRadius: isOwn ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                  padding: '8px 12px',
                }}
              >
                {!isOwn && (
                  <button
                    type="button"
                    onClick={() => onOpenProfile && onOpenProfile(m.sender)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#2dd4bf',
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: 0,
                      marginBottom: 2,
                      cursor: 'pointer',
                    }}
                  >
                    @{m.sender}
                  </button>
                )}
                <div style={{ fontSize: 13.5, color: '#f1f3f6', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
                  {m.text}
                </div>
                <div style={{ fontSize: 10, color: isOwn ? 'rgba(255,255,255,0.68)' : '#677185', textAlign: 'right', marginTop: 3 }}>
                  {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={handleSend}
        style={{
          display: 'flex',
          gap: 8,
          padding: '10px 12px',
          borderTop: '1px solid rgba(255,255,255,0.07)',
          background: '#101318',
        }}
      >
        <input
          className="msg-input"
          style={{ flex: 1, height: 42, borderRadius: 12, padding: '0 14px', background: '#181c24', border: '1px solid rgba(255,255,255,0.1)', color: '#f1f3f6' }}
          placeholder={`Message ${group.name}…`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="send-btn"
          disabled={!text.trim()}
          aria-label="Send"
          style={{ width: 42, height: 42, borderRadius: 12, border: 'none', background: '#2dd4bf', color: '#06211e', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
        >
          <IcoSend size={17} />
        </button>
      </form>

      {/* Group Info / Members / Add Friend Modal */}
      {showInfo && (
        <div className="modal-backdrop" onClick={() => setShowInfo(false)} style={{ zIndex: 260 }}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div className="modal-hdr">
              <h3 className="icon-chip"><IcoUsers size={16} /><span>{group.name}</span></h3>
              <button type="button" className="icon-btn" onClick={() => setShowInfo(false)}><IcoX size={16} /></button>
            </div>
            <div className="field-label" style={{ marginBottom: 8 }}>Members ({(group.members || []).length})</div>
            <div className="ig-people-list" style={{ maxHeight: 180, overflowY: 'auto', marginBottom: 14 }}>
              {(group.membersDetailed || (group.members || []).map((u) => ({ username: u, name: u }))).map((m) => (
                <button
                  key={m.username}
                  type="button"
                  className="ig-people-row"
                  style={{ width: '100%', cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => { setShowInfo(false); onOpenProfile && onOpenProfile(m.username); }}
                >
                  <div className="ig-people-meta">
                    <div className="post-avatar">
                      {m.avatarUrl ? <img src={m.avatarUrl} alt={m.username} /> : (m.name || m.username)[0].toUpperCase()}
                    </div>
                    <div>
                      <div className="ig-people-name">{m.name || m.username}</div>
                      <div className="ig-people-sub">@{m.username}{m.username === group.createdBy ? ' · Creator' : ''}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {addableFriends.length > 0 && (
              <>
                <div className="field-label" style={{ marginBottom: 8 }}>Add Your Friends</div>
                <div className="ig-people-list" style={{ maxHeight: 140, overflowY: 'auto', marginBottom: 14 }}>
                  {addableFriends.map((f) => (
                    <div key={f.username} className="ig-people-row">
                      <span style={{ fontSize: 13 }}>{f.name || f.username} <span style={{ color: '#949eb0' }}>@{f.username}</span></span>
                      <button type="button" className="btn-sm cyan icon-chip" onClick={() => handleAddMember(f.username)}>
                        <IcoUserPlus size={12} /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <button type="button" className="btn-sm danger-outline icon-chip" style={{ width: '100%', justifyContent: 'center' }} onClick={handleLeave}>
              <IcoLogOut size={13} /> Leave Group
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
