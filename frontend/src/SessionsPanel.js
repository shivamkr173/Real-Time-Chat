import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import { useBranding } from './branding';
import { IcoVideo, IcoCopy, IcoPlus, IcoX, IcoCheck, IcoShield, IcoUsers } from './Icons';

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

function fmtWhen(ts) {
  try {
    return new Date(ts).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function SessionsPanel({
  token,
  currentUser,
  friends = [],
  initialJoinCode = null,
  onClearJoinCode,
  onStartCallWithPeer,
  onClose,
  showToast,
}) {
  const { branding } = useBranding();
  const [sessions, setSessions] = useState([]);
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  // Join by code state
  const [joinInput, setJoinInput] = useState(initialJoinCode || '');
  const [joinPreview, setJoinPreview] = useState(null);
  const [joiningBusy, setJoiningBusy] = useState(false);

  // Create form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [guest, setGuest] = useState('');
  const [startsAtLocal, setStartsAtLocal] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [durationMin, setDurationMin] = useState(30);
  const [priceInr, setPriceInr] = useState(0);
  const [isPublic, setIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      setError('');
      const res = await apiFetch('/api/sessions', { token });
      setSessions(res.sessions || []);
      setRazorpayEnabled(Boolean(res.razorpayEnabled));
    } catch (err) {
      setError(err.message || 'Could not load scheduled sessions.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const lookupJoinCode = useCallback(async (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return;
    setJoiningBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/sessions/join/${encodeURIComponent(code)}`, { token });
      setJoinPreview(res);
    } catch (err) {
      setJoinPreview(null);
      setError(err.message || 'Could not find that join link.');
    } finally {
      setJoiningBusy(false);
    }
  }, [token]);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinInput(initialJoinCode);
      lookupJoinCode(initialJoinCode);
    }
  }, [initialJoinCode, lookupJoinCode]);

  const copyJoinLink = (code) => {
    const link = `${window.location.origin}/?join=${code}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    showToast?.(`Copied join link (${code})`);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    setError('');
    try {
      const startsAt = new Date(startsAtLocal).getTime();
      const res = await apiFetch('/api/sessions', {
        method: 'POST',
        token,
        body: {
          title: title.trim(),
          description: description.trim(),
          guest: guest.trim() || null,
          startsAt,
          durationMin: Number(durationMin) || 30,
          priceInr: Math.max(0, Math.round(Number(priceInr) || 0)),
          isPublic: isPublic || !guest.trim(),
        },
      });
      setTitle('');
      setDescription('');
      setGuest('');
      setPriceInr(0);
      setShowCreate(false);
      showToast?.(`Scheduled "${res.session.title}"`);
      copyJoinLink(res.session.joinCode);
      loadSessions();
    } catch (err) {
      setError(err.message || 'Could not schedule session.');
    } finally {
      setCreating(false);
    }
  };

  const handlePayWithRazorpay = async (ses) => {
    setError('');
    try {
      const okScript = await loadRazorpayScript();
      if (!okScript) {
        setError('Could not load Razorpay Checkout script. Please check your connection.');
        return;
      }
      const orderRes = await apiFetch(`/api/sessions/${encodeURIComponent(ses.id)}/razorpay/order`, {
        method: 'POST',
        token,
      });
      const rzp = new window.Razorpay({
        key: orderRes.keyId,
        amount: orderRes.order.amount,
        currency: orderRes.order.currency || 'INR',
        name: branding?.appName || 'KRCC Chat',
        description: `1:1 Session: ${ses.title}`,
        order_id: orderRes.order.id,
        prefill: {
          name: currentUser?.name || currentUser?.username,
          email: currentUser?.email || '',
        },
        theme: { color: branding?.primaryColor || '#2dd4bf' },
        handler: async (resp) => {
          try {
            const ver = await apiFetch(`/api/sessions/${encodeURIComponent(ses.id)}/razorpay/verify`, {
              method: 'POST',
              token,
              body: resp,
            });
            showToast?.('Payment verified! You can now join the session.');
            setJoinPreview((prev) => (prev?.session?.id === ses.id ? { ...prev, session: ver.session, canJoin: true } : prev));
            loadSessions();
          } catch (err) {
            setError(err.message || 'Payment verification failed.');
          }
        },
      });
      rzp.open();
    } catch (err) {
      setError(err.message || 'Payment could not be started.');
    }
  };

  const handleJoinSession = async (ses) => {
    const isHost = ses.host === currentUser?.username || currentUser?.role === 'admin';
    if (isHost && ses.status !== 'live') {
      await apiFetch(`/api/sessions/${encodeURIComponent(ses.id)}/start`, { method: 'POST', token }).catch(() => {});
    }
    const targetPeer = isHost ? (ses.paidBy || ses.guest) : ses.host;
    if (targetPeer && onStartCallWithPeer) {
      onClearJoinCode?.();
      onClose?.();
      onStartCallWithPeer(targetPeer, 'video');
      showToast?.(`Joining "${ses.title}" with @${targetPeer}`);
    } else {
      copyJoinLink(ses.joinCode);
      showToast?.('Session marked live! Share the join link so your guest can connect.');
      loadSessions();
    }
  };

  const handleCancel = async (ses) => {
    if (!window.confirm(`Cancel "${ses.title}"?`)) return;
    try {
      await apiFetch(`/api/sessions/${encodeURIComponent(ses.id)}/cancel`, { method: 'POST', token });
      showToast?.('Session cancelled');
      loadSessions();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="ses-backdrop" onClick={() => { onClearJoinCode?.(); onClose?.(); }}>
      <div className="ses-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Scheduled Calls and Paid Sessions">
        <div className="ses-header">
          <div className="ses-title-wrap">
            <span className="ses-icon"><IcoVideo size={18} /></span>
            <div>
              <h3>Scheduled Calls &amp; Paid 1:1 Sessions</h3>
              <p>Create join links, schedule tutoring/coaching calls, and accept Razorpay payments.</p>
            </div>
          </div>
          <button type="button" className="ct-close" onClick={() => { onClearJoinCode?.(); onClose?.(); }} aria-label="Close">
            <IcoX size={16} />
          </button>
        </div>

        <div className="ses-toolbar">
          <form
            className="ses-join-form"
            onSubmit={(e) => { e.preventDefault(); lookupJoinCode(joinInput); }}
          >
            <input
              type="text"
              className="modal-input"
              placeholder="Enter join code (e.g. AB12CD34)"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
              maxLength={12}
            />
            <button type="submit" className="btn-sm cyan" disabled={joiningBusy || !joinInput.trim()}>
              {joiningBusy ? 'Checking…' : 'Open Link'}
            </button>
          </form>
          <button type="button" className="btn-sm green icon-chip" onClick={() => setShowCreate((v) => !v)}>
            <IcoPlus size={14} />
            <span>{showCreate ? 'Hide Form' : 'Schedule Call'}</span>
          </button>
        </div>

        {!razorpayEnabled && (
          <div className="ses-info-banner">
            <IcoShield size={14} />
            {currentUser?.role === 'admin' ? (
              <span>
                Admin setup: Paid sessions require <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code> in your Render environment. Free call scheduling works now.
              </span>
            ) : (
              <span>
                Online payments are currently unavailable. You can still schedule free calls and share join links.
              </span>
            )}
          </div>
        )}

        {error && <div className="ses-error">{error}</div>}

        <div className="ses-body">
          {joinPreview?.session && (
            <div className="ses-preview-card">
              <div className="ses-row-top">
                <div>
                  <strong>{joinPreview.session.title}</strong>
                  <div className="ses-meta">
                    Host: @{joinPreview.session.host} · {fmtWhen(joinPreview.session.startsAt)} · {joinPreview.session.durationMin} min
                  </div>
                </div>
                <span className={`ses-badge ${joinPreview.session.paymentStatus === 'paid' ? 'paid' : joinPreview.session.paymentRequired ? 'pending' : 'free'}`}>
                  {joinPreview.session.paymentRequired
                    ? (joinPreview.session.paymentStatus === 'paid' ? 'Paid' : `₹${joinPreview.session.priceInr}`)
                    : 'Free'}
                </span>
              </div>
              {joinPreview.session.description && <p className="ses-desc">{joinPreview.session.description}</p>}
              <div className="ses-actions">
                {joinPreview.canJoin ? (
                  <button type="button" className="btn-sm green icon-chip" onClick={() => handleJoinSession(joinPreview.session)}>
                    <IcoVideo size={14} />
                    <span>Join Call Now</span>
                  </button>
                ) : joinPreview.session.paymentRequired && joinPreview.session.paymentStatus !== 'paid' ? (
                  <button
                    type="button"
                    className="btn-sm cyan"
                    disabled={!razorpayEnabled}
                    onClick={() => handlePayWithRazorpay(joinPreview.session)}
                  >
                    {razorpayEnabled ? `Pay ₹${joinPreview.session.priceInr} with Razorpay` : 'Payments unavailable'}
                  </button>
                ) : (
                  <span className="ses-meta">This session is cancelled.</span>
                )}
                <button type="button" className="btn-sm" onClick={() => setJoinPreview(null)}>Dismiss</button>
              </div>
            </div>
          )}

          {showCreate && (
            <form className="ses-create-form" onSubmit={handleCreate}>
              <div className="ses-grid-2">
                <div>
                  <label className="ses-label">Session title</label>
                  <input className="modal-input" required placeholder="e.g. DSA Doubt Session" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
                </div>
                <div>
                  <label className="ses-label">Guest username (optional)</label>
                  <input
                    className="modal-input"
                    list="ses-friends-list"
                    placeholder="Leave blank for shareable link"
                    value={guest}
                    onChange={(e) => setGuest(e.target.value)}
                  />
                  <datalist id="ses-friends-list">
                    {friends.map((f) => <option key={f.username} value={f.username}>{f.name || f.username}</option>)}
                  </datalist>
                </div>
              </div>
              <div className="ses-grid-3">
                <div>
                  <label className="ses-label">Date &amp; time</label>
                  <input className="modal-input" type="datetime-local" required value={startsAtLocal} onChange={(e) => setStartsAtLocal(e.target.value)} />
                </div>
                <div>
                  <label className="ses-label">Duration (min)</label>
                  <input className="modal-input" type="number" min={5} max={480} value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
                </div>
                <div>
                  <label className="ses-label">Fee in INR (0 = Free)</label>
                  <input
                    className="modal-input"
                    type="number"
                    min={0}
                    step={1}
                    disabled={!razorpayEnabled}
                    value={razorpayEnabled ? priceInr : 0}
                    title={razorpayEnabled ? 'Enter 0 for a free session' : 'Online payments are currently unavailable'}
                    onChange={(e) => setPriceInr(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="ses-label">Notes / agenda (optional)</label>
                <textarea className="modal-input" rows={2} maxLength={500} placeholder="What will you cover in this call?" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="ses-create-footer">
                <label className="ses-chk">
                  <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                  <span>List publicly so anyone with the app can book/join</span>
                </label>
                <button type="submit" className="btn-sm green" disabled={creating}>
                  {creating ? 'Scheduling…' : 'Create & Copy Link'}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="ses-empty">Loading sessions…</div>
          ) : sessions.length === 0 ? (
            <div className="ses-empty">
              <IcoUsers size={26} />
              <p>No scheduled calls yet.</p>
              <span>Schedule a free or paid 1:1 session to generate a shareable join link.</span>
            </div>
          ) : (
            <div className="ses-list">
              {sessions.map((s) => {
                const isHost = s.host === currentUser?.username || currentUser?.role === 'admin';
                const canJoin = s.status !== 'cancelled' && (!s.paymentRequired || s.paymentStatus === 'paid' || isHost);
                return (
                  <div key={s.id} className={`ses-item ${s.status}`}>
                    <div className="ses-row-top">
                      <div>
                        <div className="ses-item-title">{s.title}</div>
                        <div className="ses-meta">
                          Host: @{s.host}{s.guest ? ` · Guest: @${s.guest}` : ''} · {fmtWhen(s.startsAt)} · {s.durationMin}m
                        </div>
                      </div>
                      <div className="ses-badges">
                        <span className={`ses-badge ${s.paymentStatus === 'paid' ? 'paid' : s.paymentRequired ? 'pending' : 'free'}`}>
                          {s.paymentRequired ? (s.paymentStatus === 'paid' ? <><IcoCheck size={11} /> Paid</> : `₹${s.priceInr}`) : 'Free'}
                        </span>
                        <span className={`ses-badge status-${s.status}`}>{s.status}</span>
                      </div>
                    </div>
                    {s.description && <p className="ses-desc">{s.description}</p>}
                    <div className="ses-actions">
                      <button type="button" className="btn-sm icon-chip" onClick={() => copyJoinLink(s.joinCode)}>
                        <IcoCopy size={12} />
                        <span>{s.joinCode}</span>
                      </button>
                      {canJoin && (
                        <button type="button" className="btn-sm green icon-chip" onClick={() => handleJoinSession(s)}>
                          <IcoVideo size={12} />
                          <span>{isHost ? 'Start / Join' : 'Join Call'}</span>
                        </button>
                      )}
                      {!isHost && s.status !== 'cancelled' && s.paymentRequired && s.paymentStatus !== 'paid' && (
                        <button
                          type="button"
                          className="btn-sm cyan"
                          disabled={!razorpayEnabled}
                          onClick={() => handlePayWithRazorpay(s)}
                        >
                          {razorpayEnabled ? `Pay ₹${s.priceInr}` : 'Razorpay not set'}
                        </button>
                      )}
                      {isHost && s.status !== 'cancelled' && (
                        <button type="button" className="btn-sm danger-outline" onClick={() => handleCancel(s)}>
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
