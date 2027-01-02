import React, { useState, useRef } from 'react';
import { apiFetch } from './api';
import {
  IcoThumbsUp,
  IcoHeart,
  IcoAward,
  IcoSparkles,
  IcoLightbulb,
  IcoComment,
  IcoStar,
  IcoTrash,
  IcoImage,
  IcoSend,
  IcoX,
  IcoBookmark,
  IcoArchive,
  IcoAlert,
} from './Icons';
import ReportModal from './ReportModal';

export const REACTIONS = [
  { key: 'like', label: 'Like', Icon: IcoThumbsUp, color: '#2dd4bf' },
  { key: 'love', label: 'Love', Icon: IcoHeart, color: '#fb7185' },
  { key: 'celebrate', label: 'Celebrate', Icon: IcoAward, color: '#fbbf24' },
  { key: 'support', label: 'Support', Icon: IcoSparkles, color: '#60a5fa' },
  { key: 'insightful', label: 'Insightful', Icon: IcoLightbulb, color: '#a3e635' },
];

function fmtWhen(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PostComposer({ token, onCreated, showToast, compact = false, placeholder = 'Share an update, photo, or thought…' }) {
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [markHighlight, setMarkHighlight] = useState(false);
  const [posting, setPosting] = useState(false);
  const fileRef = useRef(null);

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
      const res = await apiFetch('/api/posts', {
        method: 'POST',
        token,
        body: { text: text.trim(), image, highlighted: markHighlight },
      });
      setText('');
      setImage(null);
      setMarkHighlight(false);
      if (showToast) showToast(markHighlight ? 'Highlighted post published' : 'Post published');
      if (onCreated) onCreated(res.post);
    } catch (err) {
      alert(err.message);
    } finally {
      setPosting(false);
    }
  };

  return (
    <form className={`post-composer ${compact ? 'compact' : ''}`} onSubmit={handleCreate}>
      <textarea
        className="post-textarea"
        rows={compact ? 2 : 2}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={1500}
      />
      {image && (
        <div className="post-img-preview-wrap">
          <img src={image} alt="preview" className="post-img-preview" />
          <button type="button" className="post-img-rm" onClick={() => setImage(null)} title="Remove image">
            <IcoX size={13} />
          </button>
        </div>
      )}
      <div className="post-composer-bar">
        <div className="post-composer-tools">
          <button type="button" className="f-chip icon-chip" onClick={() => fileRef.current?.click()}>
            <IcoImage size={13} />
            <span>Photo</span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
          <label className="post-hl-chk">
            <input type="checkbox" checked={markHighlight} onChange={(e) => setMarkHighlight(e.target.checked)} />
            <IcoStar size={13} filled={markHighlight} />
            <span>Highlight</span>
          </label>
        </div>
        <button type="submit" className="btn-sm cyan" disabled={posting || (!text.trim() && !image)}>
          {posting ? 'Posting…' : 'Publish'}
        </button>
      </div>
    </form>
  );
}

export function PostCard({
  post,
  token,
  currentUser,
  onUserUpdate,
  onOpenProfile,
  onUpdated,
  onDeleted,
  showToast,
  compact = false,
}) {
  const [showReactBar, setShowReactBar] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [sendingCmt, setSendingCmt] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);

  const reactions = (post.reactions && typeof post.reactions === 'object') ? post.reactions : {};
  const comments = Array.isArray(post.comments) ? post.comments : [];
  const myReaction = reactions[currentUser.username] || null;
  const totalReactions = Object.keys(reactions).length;
  const canManage = post.author === currentUser.username || currentUser.role === 'admin';
  const isSaved = Boolean(post.savedByMe || (Array.isArray(currentUser?.savedPosts) && currentUser.savedPosts.includes(post.id)));

  // Aggregate counts per reaction type
  const reactionCounts = {};
  for (const val of Object.values(reactions)) {
    reactionCounts[val] = (reactionCounts[val] || 0) + 1;
  }
  const activeReactionMeta = REACTIONS.find((r) => r.key === myReaction) || REACTIONS[0];
  const ActiveReactIcon = activeReactionMeta.Icon;

  const handleReact = async (type) => {
    setShowReactBar(false);
    const prevPost = post;
    const prevReactions = { ...reactions };
    const nextReactions = { ...prevReactions };
    if (nextReactions[currentUser.username] === type) delete nextReactions[currentUser.username];
    else nextReactions[currentUser.username] = type;
    const nextLikes = Object.keys(nextReactions);
    if (onUpdated) {
      onUpdated({ ...post, reactions: nextReactions, likes: nextLikes });
    }
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(post.id)}/react`, {
        method: 'POST',
        token,
        body: { type },
      });
      if (onUpdated && res.post) onUpdated(res.post);
    } catch (err) {
      if (onUpdated) onUpdated(prevPost);
      if (showToast) showToast(err.message);
    }
  };

  const handleHighlight = async () => {
    const prevHighlighted = Boolean(post.highlighted);
    const nextHighlighted = !prevHighlighted;
    if (onUpdated) onUpdated({ ...post, highlighted: nextHighlighted });
    if (showToast) showToast(nextHighlighted ? 'Added to highlights' : 'Removed from highlights');
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(post.id)}/highlight`, {
        method: 'POST',
        token,
      });
      if (onUpdated && res.post) onUpdated({ ...post, highlighted: res.post.highlighted });
    } catch (err) {
      if (onUpdated) onUpdated({ ...post, highlighted: prevHighlighted });
      if (showToast) showToast(err.message);
    }
  };

  const handleToggleSave = async () => {
    const prevSaved = Boolean(post.savedByMe);
    const nextSaved = !prevSaved;
    if (onUpdated) onUpdated({ ...post, savedByMe: nextSaved });
    if (showToast) showToast(nextSaved ? 'Post saved' : 'Removed from saved');
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(post.id)}/save`, {
        method: 'POST',
        token,
      });
      if (res.user && onUserUpdate) onUserUpdate(res.user);
      if (onUpdated) onUpdated({ ...post, savedByMe: Boolean(res.savedByMe) });
    } catch (err) {
      if (onUpdated) onUpdated({ ...post, savedByMe: prevSaved });
      if (showToast) showToast(err.message);
    }
  };

  const handleToggleArchive = async () => {
    const prevArchived = Boolean(post.archived);
    const nextArchived = !prevArchived;
    if (onUpdated) onUpdated({ ...post, archived: nextArchived });
    if (showToast) showToast(nextArchived ? 'Post moved to Archive' : 'Post restored from Archive');
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(post.id)}/archive`, {
        method: 'POST',
        token,
      });
      if (onUpdated) onUpdated({ ...post, ...(res.post || {}), archived: Boolean(res.archived) });
    } catch (err) {
      if (onUpdated) onUpdated({ ...post, archived: prevArchived });
      if (showToast) showToast(err.message);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this post?')) return;
    try {
      await apiFetch(`/api/posts/${encodeURIComponent(post.id)}`, { method: 'DELETE', token });
      if (showToast) showToast('Post deleted');
      if (onDeleted) onDeleted(post.id);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (!clean) return;
    setSendingCmt(true);
    try {
      const res = await apiFetch(`/api/posts/${encodeURIComponent(post.id)}/comments`, {
        method: 'POST',
        token,
        body: { text: clean },
      });
      setCommentText('');
      setShowComments(true);
      if (onUpdated && res.post) onUpdated(res.post);
    } catch (err) {
      if (showToast) showToast(err.message);
    } finally {
      setSendingCmt(false);
    }
  };

  const handleDeleteComment = async (commentId) => {
    try {
      const res = await apiFetch(
        `/api/posts/${encodeURIComponent(post.id)}/comments/${encodeURIComponent(commentId)}`,
        { method: 'DELETE', token }
      );
      if (onUpdated && res.post) onUpdated(res.post);
    } catch (err) {
      if (showToast) showToast(err.message);
    }
  };

  return (
    <article className={`post-card ${post.highlighted ? 'highlighted' : ''} ${compact ? 'compact' : ''}`}>
      <div className="post-card-hdr">
        <button
          type="button"
          className="post-author-btn"
          onClick={() => onOpenProfile && onOpenProfile(post.author)}
        >
          <div className="post-avatar">
            {post.authorAvatar ? (
              <img src={post.authorAvatar} alt={post.author} />
            ) : (
              (post.author?.[0] || '?').toUpperCase()
            )}
          </div>
          <div className="post-author-meta">
            <span className="post-author-name">{post.authorName || post.author}</span>
            <span className="post-author-sub">
              @{post.author} · {fmtWhen(post.createdAt)}
            </span>
          </div>
        </button>
        {post.highlighted && (
          <span className="hl-badge icon-chip">
            <IcoStar size={11} filled />
            <span>Highlighted</span>
          </span>
        )}
      </div>

      {post.text && <p className="post-text">{post.text}</p>}
      {post.image && (
        <img
          src={post.image}
          alt="post"
          className="post-image"
          style={compact ? { maxHeight: 210 } : undefined}
          onClick={() => window.open(post.image, '_blank')}
        />
      )}

      {/* Reaction Summary Row */}
      {(totalReactions > 0 || comments.length > 0) && (
        <div className="post-stats-row">
          <div className="post-react-summary">
            {REACTIONS.filter((r) => reactionCounts[r.key]).map((r) => {
              const RIcon = r.Icon;
              return (
                <span key={r.key} className="react-sum-chip" style={{ color: r.color }} title={r.label}>
                  <RIcon size={12} filled />
                  <span>{reactionCounts[r.key]}</span>
                </span>
              );
            })}
          </div>
          {comments.length > 0 && (
            <button type="button" className="post-cmt-count-btn" onClick={() => setShowComments((v) => !v)}>
              {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
            </button>
          )}
        </div>
      )}

      <div className="post-actions">
        <div className="post-react-wrap">
          <button
            type="button"
            className={`post-act-btn icon-chip ${myReaction ? 'reacted' : ''}`}
            style={myReaction ? { color: activeReactionMeta.color, borderColor: `${activeReactionMeta.color}55` } : undefined}
            onClick={() => handleReact(myReaction || 'like')}
            title="React"
          >
            <ActiveReactIcon size={14} filled={Boolean(myReaction)} />
            <span>{myReaction ? activeReactionMeta.label : 'React'}</span>
          </button>
          <button
            type="button"
            className="post-act-btn react-more-btn"
            onClick={() => setShowReactBar((v) => !v)}
            title="Choose reaction"
          >
            +
          </button>
          {showReactBar && (
            <div className="react-popover" onMouseLeave={() => setShowReactBar(false)}>
              {REACTIONS.map((r) => {
                const RIcon = r.Icon;
                const active = myReaction === r.key;
                return (
                  <button
                    key={r.key}
                    type="button"
                    className={`react-pop-btn ${active ? 'active' : ''}`}
                    style={{ color: r.color }}
                    onClick={() => handleReact(r.key)}
                    title={r.label}
                  >
                    <RIcon size={16} filled={active} />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`post-act-btn icon-chip ${showComments ? 'active-cmt' : ''}`}
          onClick={() => setShowComments((v) => !v)}
        >
          <IcoComment size={14} />
          <span>Comment{comments.length ? ` (${comments.length})` : ''}</span>
        </button>

        <button
          type="button"
          className={`post-act-btn icon-chip ${isSaved ? 'active-cmt' : ''}`}
          onClick={handleToggleSave}
          title={isSaved ? 'Remove bookmark' : 'Save post'}
        >
          <IcoBookmark size={14} filled={isSaved} />
          <span>{isSaved ? 'Saved' : 'Save'}</span>
        </button>

        {!canManage && (
          <button
            type="button"
            className="post-act-btn icon-chip"
            onClick={() => setReportTarget({
              targetType: 'post',
              targetId: post.id,
              targetUsername: post.author,
              label: `Post by @${post.author}`,
              snapshot: (post.text || (post.image ? '[Image post]' : '')).slice(0, 180),
            })}
            title="Report post"
          >
            <IcoAlert size={13} />
            <span>Report</span>
          </button>
        )}

        {canManage && (
          <>
            <button
              type="button"
              className={`post-act-btn icon-chip ${post.highlighted ? 'hl-on' : ''}`}
              onClick={handleHighlight}
            >
              <IcoStar size={13} filled={Boolean(post.highlighted)} />
              <span>{post.highlighted ? 'Unhighlight' : 'Highlight'}</span>
            </button>
            <button
              type="button"
              className="post-act-btn icon-chip"
              onClick={handleToggleArchive}
              title={post.archived ? 'Restore from archive' : 'Archive post'}
            >
              <IcoArchive size={13} />
              <span>{post.archived ? 'Restore' : 'Archive'}</span>
            </button>
            <button type="button" className="post-act-btn icon-chip del" onClick={handleDelete}>
              <IcoTrash size={13} />
              <span>Delete</span>
            </button>
          </>
        )}
      </div>

      {/* Expandable Comments Thread */}
      {showComments && (
        <div className="post-comments-sec">
          {comments.length > 0 && (
            <div className="post-comments-list">
              {comments.map((cm) => {
                const canDel =
                  cm.author === currentUser.username ||
                  post.author === currentUser.username ||
                  currentUser.role === 'admin';
                return (
                  <div key={cm.id} className="post-cmt-row">
                    <button
                      type="button"
                      className="post-cmt-avatar"
                      onClick={() => onOpenProfile && onOpenProfile(cm.author)}
                    >
                      {cm.authorAvatar ? (
                        <img src={cm.authorAvatar} alt={cm.author} />
                      ) : (
                        (cm.author?.[0] || '?').toUpperCase()
                      )}
                    </button>
                    <div className="post-cmt-body">
                      <div className="post-cmt-head">
                        <span
                          className="post-cmt-author"
                          onClick={() => onOpenProfile && onOpenProfile(cm.author)}
                        >
                          {cm.authorName || cm.author}
                        </span>
                        <span className="post-cmt-time">{fmtWhen(cm.createdAt)}</span>
                      </div>
                      <p className="post-cmt-text">{cm.text}</p>
                    </div>
                    {canDel && (
                      <button
                        type="button"
                        className="post-cmt-del"
                        onClick={() => handleDeleteComment(cm.id)}
                        title="Delete comment"
                      >
                        <IcoTrash size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form className="post-cmt-form" onSubmit={handleAddComment}>
            <input
              className="post-cmt-input"
              placeholder="Write a comment…"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              maxLength={500}
            />
            <button
              type="submit"
              className="post-cmt-send"
              disabled={sendingCmt || !commentText.trim()}
              title="Post comment"
            >
              <IcoSend size={14} />
            </button>
          </form>
        </div>
      )}

      {reportTarget && (
        <ReportModal
          target={reportTarget}
          token={token}
          onClose={() => setReportTarget(null)}
          showToast={showToast}
        />
      )}
    </article>
  );
}
