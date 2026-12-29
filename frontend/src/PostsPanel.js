import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from './api';
import socket from './socket';

function fmtWhen(ts) {
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function PostsPanel({ token, currentUser, onOpenProfile, showToast }) {
  const [posts, setPosts] = useState([]);
  const [filter, setFilter] = useState('all'); // all | highlighted | friends | mine
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [markHighlight, setMarkHighlight] = useState(false);
  const [posting, setPosting] = useState(false);
  const fileRef = useRef(null);

  const loadPosts = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/posts?filter=${filter}`, { token });
      setPosts(res.posts || []);
    } catch {} finally {
      setLoading(false);
    }
  }, [token, filter]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  useEffect(() => {
    const off = socket.on('POSTS_UPDATE', () => loadPosts());
    return () => off();
  }, [loadPosts]);

  const handleImagePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3_500_000) {
      alert('Please choose an image smaller than 3.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage(reader.result);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!text.trim() && !image) return;
    setPosting(true);
    try {
      await apiFetch('/api/posts', {
        method: 'POST',
        token,
        body: { text: text.trim(), image, highlighted: markHighlight },
      });
      setText('');
      setImage(null);
      setMarkHighlight(false);
      showToast(markHighlight ? '⭐ Highlighted post published!' : '✅ Post published!');
      loadPosts();
    } catch (err) {
      alert(err.message);
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (postId) => {
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
        token,
      });
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, likes: res.post.likes } : p)));
    } catch {}
  };

  const handleHighlight = async (postId) => {
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(postId)}/highlight`, {
        method: 'POST',
        token,
      });
      showToast(res.post.highlighted ? '⭐ Post added to Highlights!' : 'Removed from Highlights');
      loadPosts();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDelete = async (postId) => {
    if (!window.confirm('Delete this post?')) return;
    try {
      await apiFetch(`/api/posts/${encodeURIComponent(postId)}`, { method: 'DELETE', token });
      showToast('Post deleted');
      loadPosts();
    } catch (err) {
      alert(err.message);
    }
  };

  const highlightedPosts = posts.filter((p) => p.highlighted);

  return (
    <div className="posts-panel">
      <div className="posts-inner">
        <form className="post-composer" onSubmit={handleCreate}>
          <textarea
            className="post-textarea"
            rows={2}
            placeholder="Share a post, update, or thought with KRCC..."
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1500}
          />
          {image && (
            <div className="post-img-preview-wrap">
              <img src={image} alt="preview" className="post-img-preview" />
              <button type="button" className="post-img-rm" onClick={() => setImage(null)}>✕</button>
            </div>
          )}
          <div className="post-composer-bar">
            <div className="post-composer-tools">
              <button type="button" className="f-chip" onClick={() => fileRef.current?.click()}>
                🖼️ Add Image
              </button>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
              <label className="post-hl-chk">
                <input type="checkbox" checked={markHighlight} onChange={(e) => setMarkHighlight(e.target.checked)} />
                <span>⭐ Highlight</span>
              </label>
            </div>
            <button type="submit" className="btn-sm cyan" disabled={posting || (!text.trim() && !image)}>
              {posting ? 'Posting...' : 'Publish Post'}
            </button>
          </div>
        </form>

        <div className="post-filter-row">
          {[
            ['all', 'All Posts'],
            ['highlighted', '⭐ Highlighted'],
            ['friends', 'Friends'],
            ['mine', 'My Posts'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              className={`f-chip ${filter === k ? 'active' : ''}`}
              onClick={() => setFilter(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {filter === 'all' && highlightedPosts.length > 0 && (
          <div className="highlights-strip">
            <div className="hl-strip-title">⭐ Highlighted Posts</div>
            <div className="hl-strip-cards">
              {highlightedPosts.map((p) => (
                <div key={p.id} className="hl-mini-card" onClick={() => onOpenProfile(p.author)}>
                  <div className="hl-mini-author">@{p.author}</div>
                  <div className="hl-mini-text">{p.text || '📷 Image highlight'}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="empty-state"><p>Loading posts...</p></div>
        ) : posts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">📝</div>
            <p>No posts here yet — publish the first one!</p>
          </div>
        ) : (
          <div className="posts-list">
            {posts.map((p) => {
              const liked = (p.likes || []).includes(currentUser.username);
              const canManage = p.author === currentUser.username || currentUser.role === 'admin';
              return (
                <article key={p.id} className={`post-card ${p.highlighted ? 'highlighted' : ''}`}>
                  <div className="post-card-hdr">
                    <button className="post-author-btn" onClick={() => onOpenProfile(p.author)}>
                      <div className="post-avatar">
                        {p.authorAvatar ? (
                          <img src={p.authorAvatar} alt={p.author} />
                        ) : (
                          (p.author[0] || '?').toUpperCase()
                        )}
                      </div>
                      <div className="post-author-meta">
                        <span className="post-author-name">{p.authorName || p.author}</span>
                        <span className="post-author-sub">
                          @{p.author} · {fmtWhen(p.createdAt)}
                        </span>
                      </div>
                    </button>
                    {p.highlighted && <span className="hl-badge">⭐ Highlighted</span>}
                  </div>

                  {p.text && <p className="post-text">{p.text}</p>}
                  {p.image && <img src={p.image} alt="post" className="post-image" onClick={() => window.open(p.image, '_blank')} />}

                  <div className="post-actions">
                    <button className={`post-act-btn ${liked ? 'liked' : ''}`} onClick={() => handleLike(p.id)}>
                      {liked ? '❤️' : '🤍'} {(p.likes || []).length}
                    </button>
                    {canManage && (
                      <>
                        <button
                          className={`post-act-btn ${p.highlighted ? 'hl-on' : ''}`}
                          onClick={() => handleHighlight(p.id)}
                        >
                          {p.highlighted ? '★ Unhighlight' : '☆ Highlight'}
                        </button>
                        <button className="post-act-btn del" onClick={() => handleDelete(p.id)}>
                          🗑 Delete
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
