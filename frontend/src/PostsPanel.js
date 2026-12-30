import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import socket from './socket';
import { PostComposer, PostCard } from './PostCard';
import { IcoStar, IcoImage, IcoFile } from './Icons';

export default function PostsPanel({ token, currentUser, onUserUpdate, onOpenProfile, showToast }) {
  const [posts, setPosts] = useState([]);
  const [filter, setFilter] = useState('all'); // all | highlighted | friends | mine
  const [loading, setLoading] = useState(true);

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

  const highlightedPosts = posts.filter((p) => p.highlighted);

  return (
    <div className="posts-panel">
      <div className="posts-inner">
        <PostComposer
          token={token}
          showToast={showToast}
          onCreated={() => loadPosts()}
          placeholder="Share an update, photo, or thought with your network…"
        />

        <div className="post-filter-row">
          {[
            ['all', 'All Posts'],
            ['highlighted', 'Highlighted'],
            ['friends', 'Friends'],
            ['mine', 'My Posts'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              className={`f-chip icon-chip ${filter === k ? 'active' : ''}`}
              onClick={() => setFilter(k)}
            >
              {k === 'highlighted' && <IcoStar size={12} filled={filter === k} />}
              <span>{lbl}</span>
            </button>
          ))}
        </div>

        {filter === 'all' && highlightedPosts.length > 0 && (
          <div className="highlights-strip">
            <div className="hl-strip-title icon-chip">
              <IcoStar size={13} filled />
              <span>Highlighted Posts</span>
            </div>
            <div className="hl-strip-cards">
              {highlightedPosts.map((p) => (
                <div key={p.id} className="hl-mini-card" onClick={() => onOpenProfile(p.author)}>
                  <div className="hl-mini-author">@{p.author}</div>
                  <div className="hl-mini-text">
                    {p.text || (
                      <span className="icon-chip" style={{ gap: 4 }}>
                        <IcoImage size={12} /> Photo post
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="empty-state"><p>Loading posts…</p></div>
        ) : posts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><IcoFile size={34} strokeWidth={1.5} /></div>
            <p>No posts here yet — publish the first one.</p>
          </div>
        ) : (
          <div className="posts-list">
            {posts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                token={token}
                currentUser={currentUser}
                onUserUpdate={onUserUpdate}
                onOpenProfile={onOpenProfile}
                showToast={showToast}
                onUpdated={(updated) => {
                  if (updated.archived) setPosts((prev) => prev.filter((x) => x.id !== updated.id));
                  else setPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                }}
                onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
