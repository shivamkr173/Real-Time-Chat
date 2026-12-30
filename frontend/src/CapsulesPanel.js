import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from './api';
import socket from './socket';
import {
  IcoLock,
  IcoUnlock,
  IcoClock,
  IcoPlus,
  IcoShield,
  IcoTrash,
  IcoX,
  IcoUsers,
  IcoCheck,
} from './Icons';

function formatCountdown(ms) {
  if (ms <= 0) return 'Unlocking…';
  const totalSec = Math.ceil(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
  if (h > 0) return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
  return `${pad(m)}:${pad(s)}`;
}

function shortHash(h) {
  if (!h || h.length < 12) return h || '';
  return `${h.slice(0, 6)}…${h.slice(-6)}`;
}

function toDatetimeLocal(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CapsulesPanel({ token, currentUser, friends = [], onPendingChange, showToast }) {
  const [capsules, setCapsules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // 'all' | 'locked' | 'unlocked' | 'pact'
  const [now, setNow] = useState(() => Date.now());
  const clockOffsetRef = useRef(0);
  const autoRefetchedRef = useRef(new Set());

  // Create modal state
  const [showCreate, setShowCreate] = useState(false);
  const [mode, setMode] = useState('timelock'); // 'timelock' | 'pact'
  const [recipient, setRecipient] = useState(currentUser.username);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [message, setMessage] = useState('');
  const [unlockPreset, setUnlockPreset] = useState('1h'); // '1m' | '1h' | 'tonight' | 'tomorrow' | 'custom'
  const [customUnlock, setCustomUnlock] = useState(() => toDatetimeLocal(Date.now() + 2 * 60 * 60 * 1000));
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState('');

  // Respond to pact state
  const [respondingId, setRespondingId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  const loadCapsules = useCallback(async () => {
    try {
      const res = await apiFetch('/api/capsules', { token });
      if (res.serverNow) {
        clockOffsetRef.current = res.serverNow - Date.now();
      }
      const list = res.capsules || [];
      setCapsules(list);
      if (onPendingChange) onPendingChange(Number(res.pendingPacts || 0));
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [token, onPendingChange]);

  useEffect(() => {
    loadCapsules();
  }, [loadCapsules]);

  useEffect(() => {
    const off = socket.on('CAPSULE_UPDATE', () => loadCapsules());
    return () => off();
  }, [loadCapsules]);

  // 1-second live countdown ticker + auto-unseal refetch when timer crosses 0
  useEffect(() => {
    const hasLockedTimer = capsules.some((c) => c.mode === 'timelock' && !c.isUnlocked);
    if (!hasLockedTimer) return undefined;
    const t = setInterval(() => {
      const curNow = Date.now() + clockOffsetRef.current;
      setNow(curNow);
      let shouldRefresh = false;
      for (const c of capsules) {
        if (c.mode === 'timelock' && !c.isUnlocked && c.unlockAt && curNow >= c.unlockAt) {
          if (!autoRefetchedRef.current.has(c.id)) {
            autoRefetchedRef.current.add(c.id);
            shouldRefresh = true;
          }
        }
      }
      if (shouldRefresh) loadCapsules();
    }, 1000);
    return () => clearInterval(t);
  }, [capsules, loadCapsules]);

  const computeUnlockTimestamp = () => {
    const base = Date.now() + clockOffsetRef.current;
    if (unlockPreset === '1m') return base + 60 * 1000;
    if (unlockPreset === '1h') return base + 60 * 60 * 1000;
    if (unlockPreset === 'tonight') {
      const d = new Date(base);
      d.setHours(24, 0, 0, 0);
      return d.getTime();
    }
    if (unlockPreset === 'tomorrow') return base + 24 * 60 * 60 * 1000;
    return new Date(customUnlock).getTime();
  };

  const openCreateModal = (initialMode = 'timelock') => {
    setMode(initialMode);
    setRecipient(initialMode === 'pact' ? (friends[0]?.username || '') : currentUser.username);
    setTitle('');
    setPrompt('');
    setMessage('');
    setFormErr('');
    setShowCreate(true);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormErr('');
    if (!message.trim()) return setFormErr('Write a secret message to seal.');
    if (!recipient) return setFormErr(mode === 'pact' ? 'Pick a friend to start a pact with.' : 'Choose a recipient.');
    const body = {
      mode,
      recipient,
      title: title.trim(),
      prompt: prompt.trim(),
      message: message.trim(),
    };
    if (mode === 'timelock') {
      const ts = computeUnlockTimestamp();
      if (!Number.isFinite(ts) || ts <= Date.now() + 10_000) {
        return setFormErr('Pick an unlock time at least 1 minute in the future.');
      }
      body.unlockAt = ts;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/capsules', { method: 'POST', token, body });
      setShowCreate(false);
      setMessage('');
      setTitle('');
      setPrompt('');
      if (res.capsule) {
        setCapsules((prev) => [res.capsule, ...prev.filter((x) => x.id !== res.capsule.id)]);
      }
      if (showToast) {
        showToast(mode === 'pact' ? 'Mutual Reveal Pact sent & sealed!' : 'Time-Lock Capsule sealed!');
      }
    } catch (err) {
      setFormErr(err.message || 'Could not seal capsule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespondPact = async (capId) => {
    if (!replyText.trim()) return;
    setReplyBusy(true);
    try {
      const res = await apiFetch(`/api/capsules/${encodeURIComponent(capId)}/respond`, {
        method: 'POST',
        token,
        body: { message: replyText.trim() },
      });
      setRespondingId(null);
      setReplyText('');
      if (res.capsule) {
        setCapsules((prev) => prev.map((x) => (x.id === capId ? res.capsule : x)));
      }
      if (showToast) showToast('Both sides UNLOCKED simultaneously!');
      loadCapsules();
    } catch (err) {
      if (showToast) showToast(err.message);
    } finally {
      setReplyBusy(false);
    }
  };

  const handleDelete = async (capId) => {
    if (!window.confirm('Delete this sealed capsule permanently?')) return;
    try {
      await apiFetch(`/api/capsules/${encodeURIComponent(capId)}`, { method: 'DELETE', token });
      setCapsules((prev) => prev.filter((x) => x.id !== capId));
      if (showToast) showToast('Capsule deleted');
      loadCapsules();
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  const visibleCapsules = capsules.filter((c) => {
    if (filter === 'locked') return !c.isUnlocked;
    if (filter === 'unlocked') return c.isUnlocked;
    if (filter === 'pact') return c.mode === 'pact';
    return true;
  });

  return (
    <div className="sidebar-scroll capsules-panel">
      {/* Intro Hero Banner */}
      <div className="cap-hero">
        <div className="cap-hero-top">
          <div>
            <div className="cap-hero-title icon-chip">
              <IcoShield size={15} />
              <span>KRCC Capsules</span>
            </div>
            <p className="cap-hero-sub">
              Time-locked notes &amp; zero-peeking 2-of-2 Mutual Reveal Pacts sealed with SHA-256 commitment hashes.
            </p>
          </div>
        </div>
        <div className="cap-hero-btns">
          <button type="button" className="cap-cta primary icon-chip" onClick={() => openCreateModal('timelock')}>
            <IcoClock size={13} />
            <span>Time-Lock</span>
          </button>
          <button type="button" className="cap-cta pact icon-chip" onClick={() => openCreateModal('pact')}>
            <IcoUsers size={13} />
            <span>Mutual Pact</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="cap-filters">
        {[
          ['all', 'All'],
          ['locked', 'Sealed'],
          ['unlocked', 'Revealed'],
          ['pact', 'Pacts'],
        ].map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`f-chip ${filter === k ? 'active' : ''}`}
            onClick={() => setFilter(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Capsules List */}
      {loading ? (
        <p className="modal-empty">Loading capsules…</p>
      ) : visibleCapsules.length === 0 ? (
        <div className="cap-empty">
          <IcoLock size={26} />
          <p>No capsules yet</p>
          <span>Send a future birthday note or challenge a friend to a blind Mutual Reveal Pact.</span>
          <button type="button" className="cap-cta primary icon-chip" style={{ marginTop: 10 }} onClick={() => openCreateModal('timelock')}>
            <IcoPlus size={13} />
            <span>Seal First Capsule</span>
          </button>
        </div>
      ) : (
        <div className="cap-list">
          {visibleCapsules.map((c) => {
            const isTimeLock = c.mode === 'timelock';
            const remMs = isTimeLock && c.unlockAt ? Math.max(0, c.unlockAt - now) : 0;
            const otherLabel = c.creator === c.recipient
              ? 'To yourself'
              : c.isCreator
              ? `To @${c.recipient}`
              : `From @${c.creator}`;
            return (
              <div key={c.id} className={`cap-card ${c.isUnlocked ? 'unlocked' : 'locked'} ${isTimeLock ? 'mode-time' : 'mode-pact'}`}>
                <div className="cap-card-top">
                  <span className={`cap-mode-pill icon-chip ${c.isUnlocked ? 'open' : isTimeLock ? 'time' : 'pact'}`}>
                    {c.isUnlocked ? <IcoUnlock size={11} /> : isTimeLock ? <IcoClock size={11} /> : <IcoLock size={11} />}
                    <span>{c.isUnlocked ? 'UNLOCKED' : isTimeLock ? 'TIME-LOCKED' : 'MUTUAL PACT'}</span>
                  </span>
                  <span className="cap-peer">{otherLabel}</span>
                  <button type="button" className="cap-del-btn" onClick={() => handleDelete(c.id)} title="Delete capsule">
                    <IcoTrash size={13} />
                  </button>
                </div>

                <div className="cap-title">{c.title}</div>
                {c.prompt && <div className="cap-prompt">&ldquo;{c.prompt}&rdquo;</div>}

                {/* LOCKED STATE */}
                {!c.isUnlocked && isTimeLock && (
                  <div className="cap-timer-box">
                    <div className="cap-timer-val">{formatCountdown(remMs)}</div>
                    <div className="cap-timer-sub">
                      Unlocks {new Date(c.unlockAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                )}

                {!c.isUnlocked && !isTimeLock && (
                  <div className="cap-pact-box">
                    <div className="cap-pact-status">
                      <span className="cap-seal-step done icon-chip"><IcoCheck size={11} /> @{c.creator} sealed</span>
                      <span className="cap-seal-step wait icon-chip"><IcoLock size={11} /> @{c.recipient} pending</span>
                    </div>
                    {c.isRecipient ? (
                      respondingId === c.id ? (
                        <div className="cap-reply-wrap">
                          <textarea
                            className="cap-textarea"
                            rows={2}
                            placeholder="Write your honest answer — sealing unlocks BOTH simultaneously…"
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            maxLength={1500}
                            autoFocus
                          />
                          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                            <button type="button" className="btn-sm" onClick={() => { setRespondingId(null); setReplyText(''); }}>Cancel</button>
                            <button
                              type="button"
                              className="cap-cta primary"
                              style={{ flex: 1 }}
                              disabled={replyBusy || !replyText.trim()}
                              onClick={() => handleRespondPact(c.id)}
                            >
                              {replyBusy ? 'Unlocking…' : 'Seal & Unlock Both'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="cap-cta pact"
                          style={{ width: '100%', marginTop: 8, justifyContent: 'center' }}
                          onClick={() => { setRespondingId(c.id); setReplyText(''); }}
                        >
                          Write &amp; Seal Your Half to Unlock Both
                        </button>
                      )
                    ) : (
                      <div className="cap-wait-note">
                        Waiting for @{c.recipient} to seal their answer. Neither side can peek until then.
                      </div>
                    )}
                  </div>
                )}

                {/* UNLOCKED REVEALED STATE */}
                {c.isUnlocked && (
                  <div className="cap-reveal-box">
                    <div className="cap-msg-block">
                      <span className="cap-msg-author">@{c.creator}</span>
                      <p>{c.creatorMessage}</p>
                    </div>
                    {!isTimeLock && c.recipientMessage && (
                      <div className="cap-msg-block peer">
                        <span className="cap-msg-author">@{c.recipient}</span>
                        <p>{c.recipientMessage}</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Cryptographic SHA-256 Commitment Fingerprint */}
                <div className="cap-hash-row" title="SHA-256 seal proves content was never edited after sealing">
                  <span className="cap-hash-chip">
                    SHA-256 #{shortHash(c.creatorSealHash)}
                  </span>
                  {c.recipientSealHash && (
                    <span className="cap-hash-chip peer">
                      #{shortHash(c.recipientSealHash)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Capsule Modal */}
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal-card cap-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3 className="icon-chip">
                {mode === 'pact' ? <IcoUsers size={16} /> : <IcoClock size={16} />}
                <span>{mode === 'pact' ? 'New Mutual Reveal Pact' : 'New Time-Lock Capsule'}</span>
              </h3>
              <button type="button" className="icon-btn" onClick={() => setShowCreate(false)}><IcoX size={16} /></button>
            </div>

            <div className="cap-mode-switch">
              <button
                type="button"
                className={mode === 'timelock' ? 'active' : ''}
                onClick={() => { setMode('timelock'); setRecipient(currentUser.username); }}
              >
                Time-Lock
              </button>
              <button
                type="button"
                className={mode === 'pact' ? 'active' : ''}
                onClick={() => { setMode('pact'); setRecipient(friends[0]?.username || ''); }}
              >
                Mutual Pact (2-of-2)
              </button>
            </div>

            <form className="modal-form" onSubmit={handleCreate}>
              <label className="field-label">{mode === 'pact' ? 'Choose Friend' : 'Send To'}</label>
              <select
                className="modal-input"
                style={{ marginBottom: 0 }}
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              >
                {mode === 'timelock' && (
                  <option value={currentUser.username} style={{ background: '#111318', color: '#e8eaf0' }}>
                    Myself (Personal Vault)
                  </option>
                )}
                {mode === 'pact' && friends.length === 0 && (
                  <option value="" style={{ background: '#111318', color: '#e8eaf0' }}>
                    Add a friend first
                  </option>
                )}
                {friends.map((f) => (
                  <option key={f.username} value={f.username} style={{ background: '#111318', color: '#e8eaf0' }}>
                    {f.name || f.username} (@{f.username})
                  </option>
                ))}
              </select>

              <label className="field-label">Title</label>
              <input
                className="modal-input"
                style={{ marginBottom: 0 }}
                placeholder={mode === 'pact' ? 'e.g. Honest First Impression' : 'e.g. Midnight Birthday Note'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
              />

              {mode === 'pact' && (
                <>
                  <label className="field-label">Prompt / Question (visible while locked)</label>
                  <input
                    className="modal-input"
                    style={{ marginBottom: 0 }}
                    placeholder="e.g. What did you actually think when we first met?"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    maxLength={240}
                  />
                </>
              )}

              <label className="field-label">
                {mode === 'pact' ? 'Your Sealed Answer (hidden until friend answers!)' : 'Secret Message (locked until unlock time)'}
              </label>
              <textarea
                className="modal-input"
                style={{ marginBottom: 0, resize: 'vertical' }}
                rows={3}
                placeholder="Write something meaningful…"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1500}
              />

              {mode === 'timelock' && (
                <>
                  <label className="field-label">Unlock Timer</label>
                  <div className="cap-presets">
                    {[
                      ['1m', '1 min'],
                      ['1h', '1 hour'],
                      ['tonight', 'Midnight'],
                      ['tomorrow', '24h'],
                      ['custom', 'Custom'],
                    ].map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`f-chip ${unlockPreset === k ? 'active' : ''}`}
                        onClick={() => setUnlockPreset(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {unlockPreset === 'custom' && (
                    <input
                      type="datetime-local"
                      className="modal-input"
                      style={{ marginBottom: 0 }}
                      value={customUnlock}
                      onChange={(e) => setCustomUnlock(e.target.value)}
                    />
                  )}
                </>
              )}

              {formErr && <p className="field-error">{formErr}</p>}

              <button type="submit" className="btn-primary-full" disabled={submitting || (mode === 'pact' && !recipient)}>
                {submitting ? 'Sealing…' : mode === 'pact' ? 'Seal & Challenge Friend' : 'Seal Time-Lock Capsule'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
