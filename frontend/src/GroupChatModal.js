import React, { useState } from 'react';
import { apiFetch } from './api';
import { IcoX, IcoUsers, IcoCheck } from './Icons';

export default function CreateGroupModal({ token, friends = [], onCreated, onClose, showToast }) {
  const [name, setName] = useState('');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const toggle = (u) => {
    setSelected((prev) => (prev.includes(u) ? prev.filter((x) => x !== u) : [...prev, u]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErr('');
    if (name.trim().length < 2) return setErr('Group name must be at least 2 characters.');
    if (selected.length < 1) return setErr('Select at least 1 friend.');
    setBusy(true);
    try {
      const res = await apiFetch('/api/groups', {
        method: 'POST',
        token,
        body: { name: name.trim(), members: selected },
      });
      if (showToast) showToast(`Group "${res.group.name}" created`);
      if (onCreated) onCreated(res.group);
      onClose();
    } catch (error) {
      setErr(error.message || 'Could not create group.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 250 }}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-hdr">
          <h3 className="icon-chip">
            <IcoUsers size={16} />
            <span>New Group Chat</span>
          </h3>
          <button type="button" className="icon-btn" onClick={onClose}><IcoX size={16} /></button>
        </div>

        <form className="modal-form" onSubmit={handleSubmit}>
          <label className="field-label">Group Name</label>
          <input
            className="modal-input"
            style={{ marginBottom: 0 }}
            placeholder="e.g. Weekend Trip, Hostel Squad"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={50}
            autoFocus
          />

          <label className="field-label" style={{ marginTop: 6 }}>
            Add Friends ({selected.length} selected)
          </label>
          {friends.length === 0 ? (
            <p className="modal-empty">Add friends first to create a group chat.</p>
          ) : (
            <div className="ig-people-list" style={{ maxHeight: 230, overflowY: 'auto' }}>
              {friends.map((f) => {
                const picked = selected.includes(f.username);
                return (
                  <button
                    key={f.username}
                    type="button"
                    className="ig-people-row"
                    style={{
                      width: '100%',
                      cursor: 'pointer',
                      borderColor: picked ? 'rgba(45, 212, 191, 0.5)' : undefined,
                      background: picked ? 'rgba(45, 212, 191, 0.08)' : undefined,
                    }}
                    onClick={() => toggle(f.username)}
                  >
                    <div className="ig-people-meta">
                      <div className="post-avatar">
                        {f.avatarUrl ? <img src={f.avatarUrl} alt={f.username} /> : (f.name || f.username)[0].toUpperCase()}
                      </div>
                      <div style={{ textAlign: 'left' }}>
                        <div className="ig-people-name">{f.name || f.username}</div>
                        <div className="ig-people-sub">@{f.username}</div>
                      </div>
                    </div>
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 999,
                        border: picked ? 'none' : '1px solid rgba(255,255,255,0.2)',
                        background: picked ? '#2dd4bf' : 'transparent',
                        color: '#06211e',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {picked && <IcoCheck size={13} strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {err && <p className="field-error">{err}</p>}

          <button type="submit" className="btn-primary-full" disabled={busy || !name.trim() || !selected.length}>
            {busy ? 'Creating…' : 'Create Group Chat'}
          </button>
        </form>
      </div>
    </div>
  );
}
