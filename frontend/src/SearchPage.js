import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from './api';
import {
  IcoSearch,
  IcoClock,
  IcoX,
  IcoUserPlus,
  IcoCheck,
  IcoTrash,
} from './Icons';

export default function SearchPage({
  token,
  onOpenProfile,
  onSendRequest,
  onAcceptRequest,
  showToast,
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingHist, setLoadingHist] = useState(true);
  const inputRef = useRef(null);

  const loadHistory = useCallback(async () => {
    setLoadingHist(true);
    try {
      const res = await apiFetch('/api/search-history', { token });
      setHistory(res.history || []);
    } catch {} finally {
      setLoadingHist(false);
    }
  }, [token]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/users/search?q=${encodeURIComponent(q)}`, { token });
        if (alive) setResults(res.users || []);
      } catch {
        if (alive) setResults([]);
      } finally {
        if (alive) setLoading(false);
      }
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [query, token]);

  const saveHistory = async (payload) => {
    try {
      const res = await apiFetch('/api/search-history', {
        method: 'POST',
        token,
        body: payload,
      });
      if (Array.isArray(res.history)) setHistory(res.history);
    } catch {}
  };

  const removeHistoryItem = async (id) => {
    setHistory((prev) => prev.filter((x) => x.id !== id));
    try {
      const res = await apiFetch(`/api/search-history/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token,
      });
      if (Array.isArray(res.history)) setHistory(res.history);
    } catch {}
  };

  const clearAllHistory = async () => {
    setHistory([]);
    try {
      await apiFetch('/api/search-history', { method: 'DELETE', token });
      if (showToast) showToast('Search history cleared');
    } catch {}
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    saveHistory({ query: q });
  };

  return (
    <div className="slide-page search-page">
      <div className="slide-page-inner">
        <div className="slide-page-hdr">
          <h2>Search</h2>
          <span className="slide-page-sub">Find friends &amp; verified members</span>
        </div>

        <form className="sp-search-bar" onSubmit={handleSubmit}>
          <IcoSearch size={16} />
          <input
            ref={inputRef}
            className="sp-search-input"
            placeholder="Search by name, @username, or Gmail…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="sp-clear-inp" onClick={() => { setQuery(''); inputRef.current?.focus(); }} title="Clear">
              <IcoX size={15} />
            </button>
          )}
        </form>

        {query.trim() ? (
          <div className="sp-section">
            <div className="sp-sec-hdr">
              <span>Results {loading ? '…' : `(${results.length})`}</span>
            </div>
            {loading && results.length === 0 ? (
              <p className="sp-empty">Searching…</p>
            ) : results.length === 0 ? (
              <p className="sp-empty">No verified users match &ldquo;{query.trim()}&rdquo;.</p>
            ) : (
              <div className="sp-list">
                {results.map((u) => (
                  <div key={u.username} className="sp-user-row">
                    <div
                      className="sp-user-main"
                      onClick={() => {
                        saveHistory({ targetUsername: u.username, query: u.username });
                        onOpenProfile(u.username);
                      }}
                    >
                      <div className="chat-thread-av">
                        {u.avatarUrl ? (
                          <img src={u.avatarUrl} alt={u.username} className="sp-avatar" />
                        ) : (
                          <span className="sp-avatar fallback">{(u.name || u.username)[0].toUpperCase()}</span>
                        )}
                        <span className={`chat-thread-dot ${u.online ? 'on' : ''}`} />
                      </div>
                      <div className="sp-user-meta">
                        <span className="sp-user-name">{u.name || u.username}</span>
                        <span className="sp-user-sub">
                          @{u.username}{u.bio ? ` · ${u.bio.slice(0, 34)}` : ''}
                        </span>
                      </div>
                    </div>
                    {u.isFriend ? (
                      <button
                        type="button"
                        className="btn-sm green"
                        onClick={() => {
                          saveHistory({ targetUsername: u.username, query: u.username });
                          onOpenProfile(u.username);
                        }}
                      >
                        Profile
                      </button>
                    ) : u.requestedMe ? (
                      <button
                        type="button"
                        className="btn-sm green icon-chip"
                        onClick={() => {
                          setResults((prev) => prev.map((x) => (x.username === u.username ? { ...x, requestedMe: false, isFriend: true } : x)));
                          onAcceptRequest(u.username);
                        }}
                      >
                        <IcoCheck size={12} /> Accept
                      </button>
                    ) : u.requestedByMe ? (
                      <span className="badge-pending">Requested</span>
                    ) : (
                      <button
                        type="button"
                        className="btn-sm cyan icon-chip"
                        onClick={() => {
                          setResults((prev) => prev.map((x) => (x.username === u.username ? { ...x, requestedByMe: true } : x)));
                          onSendRequest(u.username);
                          saveHistory({ targetUsername: u.username, query: u.username });
                        }}
                      >
                        <IcoUserPlus size={12} /> Add
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="sp-section">
            <div className="sp-sec-hdr">
              <span className="icon-chip"><IcoClock size={13} /> Recent searches</span>
              {history.length > 0 && (
                <button type="button" className="sp-clear-all icon-chip" onClick={clearAllHistory}>
                  <IcoTrash size={12} /> Clear all
                </button>
              )}
            </div>
            {loadingHist ? (
              <p className="sp-empty">Loading history…</p>
            ) : history.length === 0 ? (
              <div className="ntf-empty" style={{ marginTop: 28 }}>
                <IcoSearch size={28} />
                <p>No recent searches</p>
                <span>Your searches stay saved here until you clear them.</span>
              </div>
            ) : (
              <div className="sp-list">
                {history.map((item) => (
                  <div key={item.id} className="sp-hist-row">
                    <div
                      className="sp-user-main"
                      onClick={() => {
                        if (item.targetUsername) {
                          saveHistory({ targetUsername: item.targetUsername, query: item.targetUsername });
                          onOpenProfile(item.targetUsername);
                        } else {
                          setQuery(item.query || '');
                          inputRef.current?.focus();
                        }
                      }}
                    >
                      {item.targetUsername ? (
                        item.avatarUrl ? (
                          <img src={item.avatarUrl} alt={item.targetUsername} className="sp-avatar" />
                        ) : (
                          <span className="sp-avatar fallback">{(item.name || item.targetUsername)[0].toUpperCase()}</span>
                        )
                      ) : (
                        <span className="sp-avatar hist-icon"><IcoSearch size={15} /></span>
                      )}
                      <div className="sp-user-meta">
                        <span className="sp-user-name">{item.name || item.query}</span>
                        <span className="sp-user-sub">
                          {item.targetUsername ? `@${item.targetUsername}` : 'Search query'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sp-rm-hist"
                      onClick={() => removeHistoryItem(item.id)}
                      title="Remove from history"
                    >
                      <IcoX size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
