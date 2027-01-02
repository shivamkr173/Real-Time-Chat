import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import socket from './socket';
import { apiFetch, API_URL } from './api';
import { deriveSharedKey, deriveRoomKey, encryptText, decryptText, getLocalPrivateKeys } from './crypto';
import PostsPanel from './PostsPanel';
import { PostComposer, PostCard } from './PostCard';
import NotificationsPanel from './NotificationsPanel';
import SearchPage from './SearchPage';
import ProfilePage from './ProfilePage';
import KrccLogo from './KrccLogo';
import CapsulesPanel from './CapsulesPanel';
import FriendsListModal from './FriendsListModal';
import CreateGroupModal from './GroupChatModal';
import GroupChatView from './GroupChatView';
import ChatThemeModal, { loadChatThemePrefs, getChatBackgroundStyle } from './ChatThemeModal';
import ViewOnceModal from './ViewOnceModal';
import CommandPalette from './CommandPalette';
import SafetyNumberModal from './SafetyNumberModal';
import ChatInfoDrawer from './ChatInfoDrawer';
import LegalModal from './LegalModal';
import ReportModal from './ReportModal';
import SessionsPanel from './SessionsPanel';
import { validatePassword } from './passwordPolicy';
import {
  IcoLock,
  IcoUsers,
  IcoUser,
  IcoSearch,
  IcoStar,
  IcoShield,
  IcoLogOut,
  IcoMessage,
  IcoPhone,
  IcoVideo,
  IcoImage,
  IcoFile,
  IcoMic,
  IcoPin,
  IcoEdit,
  IcoReply,
  IcoLaptop,
  IcoBell,
  IcoDownload,
  IcoX,
  IcoCheck,
  IcoHash,
  IcoMoreVertical,
  IcoArrowDown,
  IcoArrowUp,
  IcoArrowLeft,
  IcoUserPlus,
  IcoHome,
  IcoInfo,
} from './Icons';
import { useGroupWebRTC, GroupCallOverlay } from './GroupCall';
import {
  MessageContextMenu,
  MessageInfoModal,
  ForwardModal,
  DeleteMessageModal,
  CallsHistoryTab,
} from './MessageMenu';
import './Chat.css';

// ─────────────────────────────────────────────
// Emoji Data
// ─────────────────────────────────────────────
const EMOJI_CATS = {
  '😀': ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😋','😛','😜','🤪','😎','🤓','🧐','🥳','😤','😠','😡','🤬','😈','💀','💩','🤡','👻','👾','🤖','😺','😸'],
  '👋': ['👋','🤚','✋','🖖','👌','✌️','🤞','👍','👎','✊','👊','🤛','🤜','👏','🙌','🤝','🙏','💪','🦾','👀','💋','👶','🧒','👦','👧','🧑','👱','👨','👩','🧓','👴','👵','🧑‍💻','👨‍💻','👩‍💻'],
  '🐶': ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐴','🦄','🐝','🦋','🐌','🐞','🌸','🌺','🌻','🌹','🌷','🍀','☘️','🌿','🍃','🔥','⚡','🌈','❄️','⭐','🌟','☀️','🌙','🌊'],
  '🍕': ['🍕','🍔','🍟','🌭','🌮','🌯','🥙','🥚','🍳','🥞','🧇','🥓','🍗','🍖','🧀','🥑','🍆','🥦','🥕','🌽','🍎','🍊','🍋','🍇','🍓','🫐','🍒','🍑','🥭','🍍','🥥','🍦','🍧','🍩','🍪','🎂','🍰','🧁','🍫','🍬','🍭','☕','🧃','🥤','🧋','🍺','🍷','🥂'],
  '⚽': ['⚽','🏀','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸','🥊','⛳','🎣','🤿','🎽','🛹','🎮','🕹','🎯','🎳','🎲','🧩','♟','🎭','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎸','🎺','🎻','🎵','🎶','🏆','🥇','🥈','🥉'],
  '💡': ['⌚','📱','💻','⌨️','🖥','🖨','🖱','💾','💿','📀','🎥','📷','📸','📹','🔍','🔎','💡','🔦','📔','📕','📖','📚','📊','📈','📉','🔒','🔓','🔑','🔨','⚒','🛠','🔧','🔩','⚙️','🎁','🎀','🎊','🎉','🎈','🔔','📢','📣','💰','💳','💎'],
  '❤️': ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✅','❌','⭕','🛑','💯','⚠️','❗','❓','🔴','🟠','🟡','🟢','🔵','🟣'],
};
const CAT_KEYS = Object.keys(EMOJI_CATS);

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
const COLORS = ['#2dd4bf','#60a5fa','#fbbf24','#34d399','#fb923c','#38bdf8','#fb7185','#a3e635','#94a3b8'];
function getColor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}
function fmtSize(b) { return b < 1048576 ? (b/1024).toFixed(1)+' KB' : (b/1048576).toFixed(1)+' MB'; }
function fmtTime(ts) { return new Date(ts).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }); }
function fmtDuration(s) { return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }

function applyClientFilter(text, blockedWords, enabled) {
  if (!enabled || !text || !blockedWords?.length) return text;
  let out = text;
  for (const w of blockedWords) {
    if (!w) continue;
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${esc}\\b`, 'gi'), (m) => '*'.repeat(m.length));
  }
  return out;
}

// ─────────────────────────────────────────────
// Avatar
// ─────────────────────────────────────────────
function Avatar({ name = '?', size = 36, src = null }) {
  const c = getColor(name);
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className="avatar"
        style={{ width: size, height: size, border: `2px solid ${c}`, objectFit: 'cover' }}
      />
    );
  }
  return (
    <div className="avatar" style={{ width:size, height:size, background:c+'22', border:`2px solid ${c}`, color:c, fontSize:size*0.38 }}>
      {(name[0] || '?').toUpperCase()}
    </div>
  );
}

// ─────────────────────────────────────────────
// Emoji Picker
// ─────────────────────────────────────────────
function EmojiPicker({ onPick }) {
  const [cat, setCat] = useState(CAT_KEYS[0]);
  const [search, setSearch] = useState('');
  const emojis = search
    ? CAT_KEYS.flatMap(k => EMOJI_CATS[k]).filter(e => e.includes(search))
    : EMOJI_CATS[cat];
  return (
    <div className="emoji-picker">
      <div className="emoji-search-wrap">
        <input className="emoji-search" placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)} autoFocus />
      </div>
      <div className="emoji-cats">
        {CAT_KEYS.map(k => (
          <button key={k} className={`emoji-cat-btn ${cat===k&&!search?'active':''}`} onClick={() => { setCat(k); setSearch(''); }}>{k}</button>
        ))}
      </div>
      <div className="emoji-grid">
        {emojis.map((e,i) => <button key={i} className="emoji-btn" onClick={() => onPick(e)}>{e}</button>)}
        {emojis.length === 0 && <span className="emoji-empty">No results</span>}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Message Bubble
// ─────────────────────────────────────────────
function isLikelyImage(fileType, fileName) {
  if (fileType && fileType.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(fileName || '');
}

function isLikelyVideo(fileType, fileName) {
  if (fileType && fileType.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|mkv|ogv)$/i.test(fileName || '');
}

const URL_REGEX = /(https?:\/\/[^\s<>'"]+)/g;
function renderTextWithLinks(text) {
  if (!text || !/https?:\/\//i.test(text)) return text;
  const parts = String(text).split(URL_REGEX);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const trailing = part.match(/[.,!?;:)\]]+$/)?.[0] || '';
      const cleanUrl = trailing ? part.slice(0, -trailing.length) : part;
      return (
        <React.Fragment key={idx}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="msg-link"
            onClick={(e) => e.stopPropagation()}
          >
            {cleanUrl}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return part;
  });
}

// Compress mobile camera photos (often 4-12 MB) to ~120-250 KB JPEG so E2EE WebSocket + Atlas never drop/timeout
function compressImageToDataUrl(file, maxDim = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const dataUrl = reader.result;
      // Keep small GIFs intact so animation stays
      if (file.type === 'image/gif' && file.size < 1.5 * 1024 * 1024) {
        return resolve({ dataUrl, fileType: 'image/gif', fileName: file.name, fileSize: file.size });
      }
      const img = new Image();
      img.onerror = () => resolve({ dataUrl, fileType: file.type || 'image/jpeg', fileName: file.name, fileSize: file.size });
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) {
            return resolve({ dataUrl, fileType: file.type || 'image/jpeg', fileName: file.name, fileSize: file.size });
          }
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const outUrl = canvas.toDataURL('image/jpeg', quality);
          const approxBytes = Math.round((outUrl.length * 3) / 4);
          const cleanName = (file.name || 'photo.jpg').replace(/\.[^.]+$/, '') + '.jpg';
          resolve({ dataUrl: outUrl, fileType: 'image/jpeg', fileName: cleanName, fileSize: approxBytes });
        } catch {
          resolve({ dataUrl, fileType: file.type || 'image/jpeg', fileName: file.name, fileSize: file.size });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function Message({
  msg,
  isOwn,
  showAvatar,
  myUsername,
  onPreviewImage,
  onOpenViewOnce,
  onOpenMenu,
  onJumpToMsg,
  selectMode,
  selected,
  onToggleSelect,
  highlighted,
  onReact,
}) {
  const audioRef = useRef(null);
  const lpTimer = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [dur, setDur]         = useState(0);
  const [prog, setProg]       = useState(0);
  const [showCipher, setShowCipher] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  if (msg.system) {
    return (
      <div className={`sys-msg ${msg.isAnnouncement ? 'announcement' : ''}`}>
        {msg.text}
      </div>
    );
  }

  const isDeleted = Boolean(msg.deletedForAll);
  const isStarred = (msg.starredBy || []).includes(myUsername);
  const isPinned = Boolean(msg.pinned);
  const isRead = isOwn && (msg.readBy || []).some((u) => u !== myUsername);
  const isImage = !isDeleted && isLikelyImage(msg.fileType, msg.fileName);
  const isAudio = !isDeleted && (msg.isVoice || msg.fileType?.startsWith('audio/'));
  const isVideo = !isDeleted && !isAudio && isLikelyVideo(msg.fileType, msg.fileName);
  const isViewOnce = !isDeleted && Boolean(msg.viewOnce);
  const viewedList = Array.isArray(msg.viewedBy) ? msg.viewedBy : [];
  const viewedByMe = !isOwn && viewedList.includes(myUsername);
  const openedByOther = isOwn && viewedList.some((u) => u !== myUsername);
  const voKind = isAudio ? 'voice' : isImage ? 'photo' : isVideo ? 'video' : msg.file ? 'file' : 'message';
  const voLabel = voKind === 'voice'
    ? 'Voice note'
    : voKind === 'photo'
      ? 'Photo'
      : voKind === 'video'
        ? 'Video'
        : voKind === 'file'
          ? 'File'
          : 'Message';

  const openMenuAt = (x, y) => {
    if (selectMode) return;
    if (onOpenMenu) onOpenMenu(msg, x, y);
  };

  const handleTouchStart = (e) => {
    if (selectMode) return;
    const t = e.touches?.[0];
    if (!t) return;
    const tx = t.clientX;
    const ty = t.clientY;
    lpTimer.current = setTimeout(() => {
      openMenuAt(tx, ty);
    }, 480);
  };
  const cancelLp = () => {
    if (lpTimer.current) {
      clearTimeout(lpTimer.current);
      lpTimer.current = null;
    }
  };

  return (
    <div
      id={msg.id ? `msg-${msg.id}` : undefined}
      className={`msg-row ${isOwn ? 'own' : 'other'} ${selected ? 'selected' : ''} ${highlighted ? 'flash-highlight' : ''}`}
      onClick={() => { if (selectMode && onToggleSelect) onToggleSelect(msg.id); }}
    >
      {selectMode && (
        <button
          type="button"
          className={`msg-select-check ${selected ? 'checked' : ''}`}
          onClick={(e) => { e.stopPropagation(); if (onToggleSelect) onToggleSelect(msg.id); }}
        >
          {selected ? <IcoCheck size={11} strokeWidth={2.8} /> : ''}
        </button>
      )}
      {!isOwn && showAvatar ? <Avatar name={msg.sender} /> : !isOwn && <div style={{ width: 36 }} />}
      <div className="msg-bubble-wrap">
        {!isOwn && showAvatar && (
          <span className="msg-sender" style={{ color: getColor(msg.sender) }}>{msg.sender}</span>
        )}
        <div
          className={`msg-bubble ${isOwn ? 'bubble-own' : 'bubble-other'} ${msg.encrypted ? 'bubble-e2ee' : ''}`}
          onContextMenu={(e) => {
            if (selectMode) return;
            e.preventDefault();
            openMenuAt(e.clientX, e.clientY);
          }}
          onTouchStart={handleTouchStart}
          onTouchEnd={cancelLp}
          onTouchMove={cancelLp}
          onTouchCancel={cancelLp}
        >
          {!selectMode && !isDeleted && (
            <button
              type="button"
              className="msg-menu-btn"
              title="Message options"
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                openMenuAt(r.left, r.bottom + 4);
              }}
            >
              ⌄
            </button>
          )}

          {!isDeleted && msg.forwarded && (
            <div className="msg-fwd-tag"><span className="icon-chip"><IcoReply size={11} /> Forwarded</span></div>
          )}

          {!isDeleted && msg.replyTo && (
            <div
              className="msg-reply-quote"
              onClick={(e) => {
                e.stopPropagation();
                if (onJumpToMsg && msg.replyTo.id) onJumpToMsg(msg.replyTo.id);
              }}
            >
              <div className="msg-reply-sender">@{msg.replyTo.sender}</div>
              <div className="msg-reply-snippet">
                {msg.replyTo.snippet || (msg.replyTo.fileName ? `Attachment: ${msg.replyTo.fileName}` : 'Message')}
              </div>
            </div>
          )}

          {isDeleted ? (
            <span className="msg-deleted-text"><span className="icon-chip"><IcoX size={12} /> This message was deleted</span></span>
          ) : isViewOnce ? (
            <button
              type="button"
              className={`vo-pill ${(viewedByMe || openedByOther) ? 'opened' : ''} ${isOwn ? 'own' : 'other'}`}
              disabled={viewedByMe || (isOwn && openedByOther) || selectMode}
              onClick={(e) => {
                e.stopPropagation();
                if (selectMode || viewedByMe) return;
                if (isOwn) return;
                onOpenViewOnce?.({
                  msg,
                  sender: msg.sender,
                  kind: voKind,
                  text: msg.text || '',
                  dataUrl: msg.file || null,
                  fileName: msg.fileName || null,
                  fileType: msg.fileType || null,
                });
              }}
            >
              <span className={`vo-pill-ring ${(viewedByMe || openedByOther) ? 'opened' : ''}`}>1</span>
              <span className="vo-pill-meta">
                <span className="vo-pill-title">
                  {viewedByMe
                    ? 'Opened'
                    : isOwn
                      ? (openedByOther ? 'Opened' : `${voLabel} · View once`)
                      : `${voLabel} · Tap to view`}
                </span>
                <span className="vo-pill-sub">
                  {viewedByMe
                    ? `View once ${voLabel.toLowerCase()} expired`
                    : isOwn
                      ? (openedByOther ? 'Recipient viewed this item' : 'Sent as view once')
                      : 'Disappears permanently after viewing'}
                </span>
              </span>
            </button>
          ) : (
            <>
              {isAudio && msg.file && (
                <div className="voice-msg">
                  <button className="voice-play" onClick={() => { if (!audioRef.current) return; if (playing) { audioRef.current.pause(); setPlaying(false); } else { audioRef.current.play(); setPlaying(true); } }}>
                    {playing ? '❚❚' : '▶'}
                  </button>
                  <div className="voice-waveform">
                    {Array.from({ length: 26 }, (_, i) => <div key={i} className="voice-bar" style={{ height: 4 + Math.abs(Math.sin(i * 0.9)) * 10 + 'px', opacity: prog > (i / 26) ? 1 : 0.3 }} />)}
                  </div>
                  <span className="voice-dur">{fmtDuration(dur)}</span>
                  <audio ref={audioRef} src={msg.file}
                    onEnded={() => { setPlaying(false); setProg(0); }}
                    onTimeUpdate={() => { if (audioRef.current) { setDur(Math.round(audioRef.current.duration) || 0); setProg(audioRef.current.currentTime / (audioRef.current.duration || 1)); } }}
                    onLoadedMetadata={() => { if (audioRef.current) setDur(Math.round(audioRef.current.duration) || 0); }}
                  />
                </div>
              )}
              {isImage && msg.file && !imgFailed && (
                <img
                  className="msg-image"
                  src={msg.file}
                  alt={msg.fileName || 'photo'}
                  loading="lazy"
                  decoding="async"
                  onError={() => setImgFailed(true)}
                  onClick={() => {
                    if (selectMode) return;
                    if (onPreviewImage) onPreviewImage({ src: msg.file, name: msg.fileName || 'photo.jpg' });
                  }}
                />
              )}
              {isImage && (!msg.file || imgFailed) && !msg.text && (
                <div className="msg-file" style={{ opacity: 0.8 }}>
                  <div className="msg-file-icon"><IcoImage size={18} /></div>
                  <div className="msg-file-info">
                    <span className="msg-file-name">Photo unavailable</span>
                    <span className="msg-file-size">{imgFailed ? 'Format not supported on this device' : 'Encrypted with an older key'}</span>
                  </div>
                </div>
              )}
              {isVideo && msg.file && (
                <video
                  className="msg-video"
                  src={msg.file}
                  controls
                  playsInline
                  preload="metadata"
                />
              )}
              {msg.file && !isImage && !isAudio && !isVideo && (
                <a className="msg-file" href={msg.file} download={msg.fileName} target="_blank" rel="noreferrer">
                  <div className="msg-file-icon"><IcoFile size={18} /></div>
                  <div className="msg-file-info">
                    <span className="msg-file-name">{msg.fileName}</span>
                    {msg.fileSize && <span className="msg-file-size">{fmtSize(msg.fileSize)}</span>}
                  </div>
                  <IcoDownload size={15} />
                </a>
              )}
              {msg.text && <span className="msg-text">{renderTextWithLinks(msg.text)}</span>}
              {showCipher && msg.ciphertext && (
                <div className="cipher-preview">
                  <div><strong>IV:</strong> {msg.iv}</div>
                  <div><strong>Ciphertext:</strong> {msg.ciphertext.slice(0, 64)}...</div>
                </div>
              )}
            </>
          )}
          <div className="msg-meta-row">
            {isPinned && !isDeleted && <span className="msg-flag" title="Pinned"><IcoPin size={11} /></span>}
            {isStarred && !isDeleted && <span className="msg-flag" title="Starred"><IcoStar size={11} filled /></span>}
            {msg.edited && !isDeleted && <span className="msg-edited-tag">edited</span>}
            {msg.encrypted && !isDeleted && (
              <button
                className="e2ee-msg-badge icon-chip"
                onClick={(e) => { e.stopPropagation(); setShowCipher((v) => !v); }}
                title={msg.peer || msg.recipient ? 'Client-side encrypted (key-synced vault — click to inspect ciphertext)' : 'End-to-End Encrypted (click to inspect ciphertext)'}
              >
                <IcoLock size={10} /> {msg.peer || msg.recipient ? 'ENC' : 'E2EE'}
              </button>
            )}
            {msg.expiresAt && !isDeleted && (
              <span className="msg-flag" title={`Expires ${new Date(msg.expiresAt).toLocaleString('en-GB')}`}>⏱</span>
            )}
            <span className="msg-time">{fmtTime(msg.timestamp)}</span>
            {isOwn && !isDeleted && (
              <span
                className="msg-flag"
                style={{ color: isRead ? '#38bdf8' : 'inherit', fontSize: 11 }}
                title={isRead ? 'Read' : 'Delivered'}
              >
                {isRead ? '✓✓' : '✓'}
              </span>
            )}
          </div>
        </div>
        {!isDeleted && msg.reactions && Object.keys(msg.reactions).length > 0 && (
          <div className={`msg-reactions-row ${isOwn ? 'own' : ''}`}>
            {Object.entries(msg.reactions).map(([emoji, users]) => {
              const arr = Array.isArray(users) ? users : [];
              if (!arr.length) return null;
              const mine = arr.includes(myUsername);
              return (
                <button
                  key={emoji}
                  type="button"
                  className={`msg-react-pill ${mine ? 'active' : ''}`}
                  onClick={(e) => { e.stopPropagation(); onReact?.(msg, emoji); }}
                  title={arr.join(', ')}
                >
                  <span>{emoji}</span>
                  <span>{arr.length}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// ChatRoom
// ─────────────────────────────────────────────
export default function ChatRoom({
  token,
  currentUser,
  initialRooms,
  initialBlockedWords,
  room,
  keyBundle,
  initialJoinCode = null,
  onClearJoinCode,
  onUserUpdate,
  onSwitchRoom,
  onOpenAdmin,
  onLogout,
}) {
  const username = currentUser.username;

  // Active target: { type: 'room', name: room } OR { type: 'dm', peer: friendName }
  const [activeChat, setActiveChat] = useState({ type: 'room', name: room });
  const [roomsList, setRoomsList] = useState(initialRooms || []);
  const [blockedWords, setBlockedWords] = useState(initialBlockedWords || []);
  const [showSessions, setShowSessions] = useState(Boolean(initialJoinCode));
  const [notifJoinCode, setNotifJoinCode] = useState(null);
  const [disappearingSec, setDisappearingSec] = useState(0);
  const storageConfiguredRef = useRef(false);

  useEffect(() => {
    if (initialJoinCode) setShowSessions(true);
  }, [initialJoinCode]);

  useEffect(() => {
    apiFetch('/api/storage/status', { token })
      .then((res) => { storageConfiguredRef.current = Boolean(res?.configured); })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    const scope = activeChat.type === 'dm' ? 'dm' : 'room';
    const target = activeChat.type === 'dm' ? activeChat.peer : room;
    if (!target) return;
    apiFetch(`/api/chat/disappearing?scope=${scope}&target=${encodeURIComponent(target)}`, { token })
      .then((res) => setDisappearingSec(Number(res?.seconds || 0)))
      .catch(() => {});
  }, [activeChat, room, token]);

  // Client-side sweep so disappearing messages vanish live as soon as expiresAt passes
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setRoomMessages((prev) => (prev.some((m) => m.expiresAt && m.expiresAt <= now)
        ? prev.filter((m) => !m.expiresAt || m.expiresAt > now)
        : prev));
      setDmMessages((prev) => {
        let changed = false;
        const next = {};
        for (const [k, list] of Object.entries(prev)) {
          if (list.some((m) => m.expiresAt && m.expiresAt <= now)) {
            next[k] = list.filter((m) => !m.expiresAt || m.expiresAt > now);
            changed = true;
          } else {
            next[k] = list;
          }
        }
        return changed ? next : prev;
      });
    }, 15000);
    return () => clearInterval(t);
  }, []);

  // Messages per room & per DM peer
  const [roomMessages, setRoomMessages] = useState([]);
  const [dmMessages, setDmMessages] = useState({}); // { [peer]: msg[] }
  const [unreadDms, setUnreadDms] = useState({}); // { [peer]: count }

  // Users & Friends
  const [roomUsers, setRoomUsers] = useState([]);
  const [friends, setFriends] = useState(currentUser.friendsDetailed || []);
  const [incomingReqs, setIncomingReqs] = useState(currentUser.incomingRequests || []);
  const [outgoingReqs, setOutgoingReqs] = useState(currentUser.outgoingRequests || []);

  // Private Room Passphrase Key Cache
  const [roomPasskeys, setRoomPasskeys] = useState({}); // { [roomName]: CryptoKey }
  const [roomPassInput, setRoomPassInput] = useState('');

  // UI & Composer
  const [input, setInput] = useState('');
  const [typers, setTypers] = useState([]);
  const [dmTyping, setDmTyping] = useState({}); // { [peer]: bool }
  const [mainTab, setMainTab] = useState('home'); // 'home' | 'messages' | 'rooms' | 'search' | 'profile'
  const [msgFolder, setMsgFolder] = useState('chats'); // 'chats' | 'calls' | 'capsules'
  const [pendingCapsules, setPendingCapsules] = useState(0);

  useEffect(() => {
    const syncCapCount = () => {
      apiFetch('/api/capsules', { token })
        .then((res) => setPendingCapsules(Number(res.pendingPacts || 0)))
        .catch(() => {});
    };
    syncCapCount();
    const offCap = socket.on('CAPSULE_UPDATE', syncCapCount);
    return () => offCap();
  }, [token]);
  const [inConversation, setInConversation] = useState(false); // mobile full-screen active chat
  const [dmThreads, setDmThreads] = useState([]);
  const [chatSearch, setChatSearch] = useState('');
  const [myPosts, setMyPosts] = useState([]);
  const [loadingMyPosts, setLoadingMyPosts] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifPop, setNotifPop] = useState(null);
  const notifPopTimerRef = useRef(null);
  const swipeStartRef = useRef(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [toast, setToast] = useState('');

  // Filters
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [msgSearch, setMsgSearch] = useState('');
  const [msgTypeFilter, setMsgTypeFilter] = useState('all'); // all | text | image | file | voice | encrypted
  const [safeFilterOn, setSafeFilterOn] = useState(true);

  // Modals: Create Room
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPrivate, setNewRoomPrivate] = useState(false);
  const [newRoomJoinCode, setNewRoomJoinCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodeBusy, setJoinCodeBusy] = useState(false);
  const [friendsModalTarget, setFriendsModalTarget] = useState(null); // { username, name, isSelf }
  const [groups, setGroups] = useState([]);
  const [activeGroup, setActiveGroup] = useState(null);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const [legalTab, setLegalTab] = useState(null);

  const fetchGroups = useCallback(async () => {
    try {
      const res = await apiFetch('/api/groups', { token });
      const list = res.groups || [];
      setGroups(list);
      setActiveGroup((prev) => (prev ? list.find((g) => g.id === prev.id) || null : null));
    } catch {}
  }, [token]);

  useEffect(() => {
    fetchGroups();
    const offGrp = socket.on('GROUPS_UPDATE', () => fetchGroups());
    const offGrpMsg = socket.on('GROUP_MESSAGE', () => fetchGroups());
    return () => { offGrp(); offGrpMsg(); };
  }, [fetchGroups]);

  // Profile & Account fields (used by ProfilePage)
  const [profileName, setProfileName] = useState(currentUser.name || currentUser.username);
  const [profileBio, setProfileBio] = useState(currentUser.bio || '');
  const [profileStatus, setProfileStatus] = useState(currentUser.statusText || 'Available');
  const [profileGender, setProfileGender] = useState(currentUser.gender || 'Prefer not to say');
  const [profileDob, setProfileDob] = useState(currentUser.dob || '');
  const [profileAvatar, setProfileAvatar] = useState(currentUser.avatarUrl || null);

  // Sessions & Email Alerts state
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [emailPrefs, setEmailPrefs] = useState(
    currentUser.emailPrefs || { security: true, friends: true, messages: true, profile: true }
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Change Password fields
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [passErr, setPassErr] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  // View Other User Profile Modal
  const [viewProfileData, setViewProfileData] = useState(null); // { profile, posts }

  const bottomRef = useRef(null);
  const messagesScrollRef = useRef(null);
  const stickToBottomRef = useRef(true);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const typingTimeout = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRec = useRef(null);
  const recChunks = useRef([]);
  const inputRef = useRef(null);
  const emojiRef = useRef(null);
  const moreMenuRef = useRef(null);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  }, []);

  const [previewImage, setPreviewImage] = useState(null); // { src, name }
  const [chatThemePrefs, setChatThemePrefs] = useState(() => loadChatThemePrefs());
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [viewOnceMode, setViewOnceMode] = useState(false);
  const [viewOnceItem, setViewOnceItem] = useState(null);
  const [showCmdK, setShowCmdK] = useState(false);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [safetyPeerKey, setSafetyPeerKey] = useState(null);
  const [connStatus, setConnStatus] = useState(socket.status || 'connected');
  const [rttMs, setRttMs] = useState(socket.rttMs || null);

  useEffect(() => {
    const offStatus = socket.on('_status', (d) => setConnStatus(d.status || 'connected'));
    const offLat = socket.on('_latency', (d) => { if (typeof d.rttMs === 'number') setRttMs(d.rttMs); });
    const onGlobalKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        setShowCmdK((v) => !v);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => {
      offStatus();
      offLat();
      window.removeEventListener('keydown', onGlobalKey);
    };
  }, []);
  const [ctxMenu, setCtxMenu] = useState(null);           // { msg, x, y }
  const [infoMsg, setInfoMsg] = useState(null);
  const [forwardMsgs, setForwardMsgs] = useState([]);
  const [deleteMsgs, setDeleteMsgs] = useState([]);
  const [replyTo, setReplyTo] = useState(null);           // { id, sender, snippet, fileName }
  const [editingMsg, setEditingMsg] = useState(null);     // msg object
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [flashMsgId, setFlashMsgId] = useState(null);
  const [hasMoreDms, setHasMoreDms] = useState({});       // { [peer]: bool }
  const [callLogs, setCallLogs] = useState([]);           // separate call history!

  const {
    callState, localVideoStream, remoteStreams, streamRev, peerMedia, peerStatus,
    isMuted, isCamOff, facingMode, callTimer,
    minimized, setMinimized, showAddModal, setShowAddModal,
    startCall, addParticipant, acceptCall, rejectCall, endCall, toggleMute, toggleCam, switchCamera,
    isScreenSharing, toggleScreenShare,
    videoUpgradeRequest, videoUpgradePending, requestVideoUpgrade, acceptVideoUpgrade, declineVideoUpgrade,
    ringBlocked, enableRingSound,
  } = useGroupWebRTC(room, username, showToast, token);

  // Helper to decrypt a DM payload
  const decryptDmItem = useCallback(async (d, peerUsername) => {
    const candidatePeerKeys = [];
    const pushPeerKey = (k) => {
      if (!k || !k.x || !k.y) return;
      if (candidatePeerKeys.some((x) => x.x === k.x && x.y === k.y)) return;
      candidatePeerKeys.push(k);
    };

    pushPeerKey(d.sender === username ? d.recipientPubKey : d.senderPubKey);
    const friendObj = friends.find((fr) => fr.username === peerUsername);
    pushPeerKey(friendObj?.publicKey);
    if (!candidatePeerKeys.length) {
      try {
        const res = await apiFetch(`/api/users/${encodeURIComponent(peerUsername)}/key`, { token });
        pushPeerKey(res.publicKey);
      } catch {}
    }

    const myPrivKeys = getLocalPrivateKeys(keyBundle?.privateKeyJwk);
    let plainText = '';
    let plainFile = null;

    let resolvedFileCipher = d.fileCiphertext || null;
    if (!resolvedFileCipher && d.fileObjectKey && d.fileIv) {
      try {
        const resp = await fetch(`${API_URL}/api/storage/object/${encodeURIComponent(d.fileObjectKey)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (resp.ok) {
          const buf = new Uint8Array(await resp.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          }
          resolvedFileCipher = btoa(bin);
        }
      } catch {}
    }

    if (myPrivKeys.length && candidatePeerKeys.length) {
      let decryptedAny = false;
      for (const priv of myPrivKeys) {
        for (const pub of candidatePeerKeys) {
          try {
            const sharedKey = await deriveSharedKey(priv, pub);
            if (!sharedKey) continue;
            let t = '';
            let f = null;
            if (d.ciphertext && d.iv) {
              t = await decryptText(sharedKey, d.ciphertext, d.iv);
              if (t === null) continue;
            }
            if (resolvedFileCipher && d.fileIv) {
              f = await decryptText(sharedKey, resolvedFileCipher, d.fileIv);
              if (!d.ciphertext && f === null) continue;
            }
            plainText = t || '';
            plainFile = f;
            decryptedAny = true;
            break;
          } catch {}
        }
        if (decryptedAny) break;
      }
      if (!decryptedAny) {
        plainText = '[Encrypted with a previous device key — open that device once to sync]';
      }
    } else {
      plainText = '[Encrypted message — key unavailable]';
    }

    return {
      ...d,
      text: plainText,
      file: plainFile,
      encrypted: true,
    };
  }, [friends, keyBundle, token, username]);

  // Automatically re-decrypt any previously locked DM messages as soon as the key vault syncs
  useEffect(() => {
    const onKeysSynced = async () => {
      const cur = activeChatRef.current;
      if (cur?.type !== 'dm' || !cur.peer) return;
      const peer = cur.peer;
      let targetList = null;
      setDmMessages((prev) => {
        const list = prev[peer] || [];
        if (!list.some((m) => typeof m.text === 'string' && m.text.startsWith('[Encrypted with a previous device key'))) {
          return prev;
        }
        targetList = list;
        return prev;
      });
      if (!targetList) return;
      const updated = await Promise.all(
        targetList.map(async (m) => {
          if (typeof m.text === 'string' && m.text.startsWith('[Encrypted with a previous device key')) {
            return decryptDmItem(m, peer);
          }
          return m;
        })
      );
      setDmMessages((prev) => ({ ...prev, [peer]: updated }));
    };
    window.addEventListener('krcc:keys-synced', onKeysSynced);
    return () => window.removeEventListener('krcc:keys-synced', onKeysSynced);
  }, [decryptDmItem]);

  // Helper to decrypt a Private Room message if passkey is unlocked
  const decryptRoomItem = useCallback(async (m) => {
    if (!m.encrypted) return m;
    const rKey = roomPasskeys[m.room || room];
    if (!rKey) {
      return { ...m, text: '[Locked Private Room — enter passphrase above to decrypt]', file: null };
    }
    const text = m.ciphertext && m.iv ? (await decryptText(rKey, m.ciphertext, m.iv)) || '[Wrong passphrase]' : '';
    let resolvedFileCipher = m.fileCiphertext || null;
    if (!resolvedFileCipher && m.fileObjectKey && m.fileIv) {
      try {
        const resp = await fetch(`${API_URL}/api/storage/object/${encodeURIComponent(m.fileObjectKey)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (resp.ok) {
          const buf = new Uint8Array(await resp.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          }
          resolvedFileCipher = btoa(bin);
        }
      } catch {}
    }
    const file = resolvedFileCipher && m.fileIv ? await decryptText(rKey, resolvedFileCipher, m.fileIv) : null;
    return { ...m, text, file };
  }, [roomPasskeys, room, token]);

  // Sync room prop changes
  useEffect(() => {
    setActiveChat((prev) => (prev.type === 'room' ? { type: 'room', name: room } : prev));
  }, [room]);

  // WebSocket listeners
  useEffect(() => {
    const offs = [
      socket.on('ROOM_HISTORY', async (d) => {
        if (d.room !== room) return;
        const processed = await Promise.all((d.messages || []).map(decryptRoomItem));
        setRoomMessages(processed);
      }),
      socket.on('MESSAGE', async (d) => {
        const item = d.encrypted ? await decryptRoomItem(d) : d;
        setRoomMessages((p) => [...p, item]);
      }),
      socket.on('MESSAGE_FILTERED', (d) => {
        setRoomMessages((p) => p.map((m) => (m.id === d.id ? { ...m, text: d.text } : m)));
        showToast('Content filter masked a blocked word.');
      }),
      socket.on('USERS', (d) => setRoomUsers(d.users || [])),
      socket.on('TYPING', (d) =>
        setTypers((p) =>
          d.isTyping ? (p.includes(d.username) ? p : [...p, d.username]) : p.filter((u) => u !== d.username)
        )
      ),
      socket.on('ROOMS_UPDATE', (d) => setRoomsList(d.rooms || [])),
      socket.on('BLOCKED_WORDS_UPDATE', (d) => setBlockedWords(d.blockedWords || [])),
      socket.on('ROOM_DELETED', (d) => {
        showToast(`Room #${d.room} was deleted by admin`);
        onSwitchRoom('general');
        setActiveChat({ type: 'room', name: 'general' });
      }),
      socket.on('KICKED', (d) => {
        alert(d.message || 'Kicked from room');
        onSwitchRoom('general');
        setActiveChat({ type: 'room', name: 'general' });
      }),
      socket.on('FRIENDS_SYNC', (d) => {
        setFriends(d.friends || []);
        setIncomingReqs(d.incomingRequests || []);
        setOutgoingReqs(d.outgoingRequests || []);
      }),
      socket.on('FRIEND_PRESENCE', (d) => {
        setFriends((prev) => prev.map((f) => (
          f.username === d.username
            ? { ...f, online: d.online, ...(d.publicKey ? { publicKey: d.publicKey } : {}) }
            : f
        )));
      }),
      socket.on('FRIEND_KEY_UPDATED', (d) => {
        if (!d.username || !d.publicKey) return;
        setFriends((prev) => prev.map((f) => (
          f.username === d.username ? { ...f, publicKey: d.publicKey } : f
        )));
      }),
      socket.on('FRIEND_NOTIFICATION', (d) => {
        if (d.action === 'request') showToast(`${d.from} sent you a friend request`);
        if (d.action === 'accepted') showToast(`${d.from} accepted your friend request`);
      }),
      socket.on('PRIVATE_TYPING', (d) => {
        setDmTyping((prev) => ({ ...prev, [d.username]: d.isTyping }));
      }),
      socket.on('PRIVATE_MESSAGE', async (d) => {
        const peer = d.sender === username ? d.recipient : d.sender;
        const decrypted = await decryptDmItem(d, peer);
        setDmMessages((prev) => {
          const existing = prev[peer] || [];
          if (existing.some((m) => m.id === decrypted.id)) return prev;
          return { ...prev, [peer]: [...existing, decrypted] };
        });
        const cur = activeChatRef.current;
        const isIncomingUnread = d.sender !== username && !(cur.type === 'dm' && cur.peer === peer);
        // Move this friend straight to the TOP of the Chats list immediately!
        setDmThreads((prev) => {
          const existing = prev.find((t) => t.peer === peer);
          const updated = {
            peer,
            name: existing?.name || peer,
            avatarUrl: existing?.avatarUrl || null,
            online: existing?.online ?? true,
            publicKey: existing?.publicKey || null,
            lastTimestamp: d.timestamp || Date.now(),
            lastSender: d.sender,
            lastIsVoice: Boolean(d.isVoice),
            lastFileName: d.fileName || null,
            lastFileType: d.fileType || null,
            lastDeletedForAll: false,
            unreadCount: isIncomingUnread ? ((existing?.unreadCount || 0) + 1) : 0,
          };
          return [updated, ...prev.filter((t) => t.peer !== peer)].sort((a, b) => b.lastTimestamp - a.lastTimestamp);
        });
        if (cur.type === 'dm' && cur.peer === peer && d.sender !== username) {
          apiFetch('/api/messages/action', {
            method: 'POST', token,
            body: { scope: 'dm', target: peer, msgId: d.id, action: 'read' },
          }).catch(() => {});
        } else if (isIncomingUnread) {
          setUnreadDms((prev) => ({ ...prev, [peer]: (prev[peer] || 0) + 1 }));
          showToast(`New encrypted message from ${peer}`);
        }
      }),
      socket.on('MESSAGE_UPDATED', async (d) => {
        if (!d?.message?.id) return;
        const m = d.message;
        if (d.scope === 'dm') {
          const peer = m.sender === username ? m.recipient : m.sender;
          const processed = m.deletedForAll ? m : await decryptDmItem(m, peer);
          setDmMessages((prev) => {
            const list = prev[peer] || [];
            if (!list.some((x) => x.id === processed.id)) return prev;
            return { ...prev, [peer]: list.map((x) => (x.id === processed.id ? { ...x, ...processed } : x)) };
          });
        } else {
          const processed = m.deletedForAll ? m : (m.encrypted ? await decryptRoomItem(m) : m);
          setRoomMessages((prev) => prev.map((x) => (x.id === processed.id ? { ...x, ...processed } : x)));
        }
      }),
      socket.on('MESSAGE_READ', (d) => {
        if (d.scope === 'dm' && d.reader) {
          setDmMessages((prev) => {
            const list = prev[d.reader];
            if (!list) return prev;
            return {
              ...prev,
              [d.reader]: list.map((m) => {
                if (m.sender !== username) return m;
                if (d.msgId && m.id !== d.msgId) return m;
                const set = new Set(m.readBy || []);
                if (set.has(d.reader)) return m;
                set.add(d.reader);
                return { ...m, readBy: [...set] };
              }),
            };
          });
        }
      }),
      socket.on('CALL_LOG_NEW', (d) => {
        if (!d?.call?.id) return;
        setCallLogs((prev) => [d.call, ...prev.filter((c) => c.id !== d.call.id)].slice(0, 120));
      }),
      socket.on('NOTIFICATION', (d) => {
        if (!d?.notification?.id) return;
        setNotifications((prev) => [d.notification, ...prev.filter((n) => n.id !== d.notification.id)].slice(0, 60));
        if (typeof d.unreadCount === 'number') setUnreadNotifs(d.unreadCount);
        else setUnreadNotifs((c) => c + 1);
        setNotifPop(d.notification);
        clearTimeout(notifPopTimerRef.current);
        notifPopTimerRef.current = setTimeout(() => setNotifPop(null), 4200);
      }),
      socket.on('POSTS_UPDATE', () => {
        // Keep open profile modal & Profile My Posts live with reactions/comments!
        setViewProfileData((prev) => {
          if (!prev?.profile?.username) return prev;
          const targetU = prev.profile.username;
          apiFetch(`/api/users/${encodeURIComponent(targetU)}/profile`, { token })
            .then((res) => {
              if (res?.profile) setViewProfileData((cur) => (cur?.profile?.username === targetU ? res : cur));
            })
            .catch(() => {});
          return prev;
        });
        apiFetch('/api/posts?filter=mine', { token })
          .then((res) => setMyPosts(res.posts || []))
          .catch(() => {});
      }),
      socket.on('MESSAGE_REACTION', (d) => {
        if (!d?.msgId) return;
        if (d.scope === 'dm') {
          const peer = d.peer || d.target;
          if (!peer) return;
          setDmMessages((prev) => {
            const list = prev[peer];
            if (!list) return prev;
            return { ...prev, [peer]: list.map((m) => (m.id === d.msgId ? { ...m, reactions: d.reactions || {} } : m)) };
          });
        } else {
          setRoomMessages((prev) => prev.map((m) => (m.id === d.msgId ? { ...m, reactions: d.reactions || {} } : m)));
        }
      }),
      socket.on('MESSAGES_EXPIRED', (d) => {
        const ids = new Set(d?.msgIds || []);
        if (!ids.size) return;
        if (d.scope === 'dm' && d.peer) {
          setDmMessages((prev) => {
            const list = prev[d.peer];
            if (!list) return prev;
            return { ...prev, [d.peer]: list.filter((m) => !ids.has(m.id)) };
          });
        } else {
          setRoomMessages((prev) => prev.filter((m) => !ids.has(m.id)));
        }
      }),
      socket.on('DISAPPEARING_UPDATE', (d) => {
        if (d?.scope === 'dm') {
          if (d.peer === activeChat.peer || d.from === activeChat.peer) {
            setDisappearingSec(Number(d.seconds || 0));
          }
        } else if (d?.room === room) {
          setDisappearingSec(Number(d.seconds || 0));
        }
      }),
      socket.on('MESSAGE_META', (d) => {
        if (!d?.id || !d?.expiresAt) return;
        setRoomMessages((prev) => prev.map((m) => (m.id === d.id ? { ...m, expiresAt: d.expiresAt } : m)));
        setDmMessages((prev) => {
          const next = { ...prev };
          for (const k of Object.keys(next)) {
            if (next[k].some((m) => m.id === d.id)) {
              next[k] = next[k].map((m) => (m.id === d.id ? { ...m, expiresAt: d.expiresAt } : m));
            }
          }
          return next;
        });
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [room, username, token, activeChat.peer, decryptDmItem, decryptRoomItem, onSwitchRoom, showToast]);

  // Auto-resync missed messages, threads, rooms, groups, calls & notifications after any reconnect
  const hasConnectedOnceRef = useRef(false);
  useEffect(() => {
    const offReconnect = socket.on('_connected', async () => {
      if (!hasConnectedOnceRef.current) {
        hasConnectedOnceRef.current = true;
        return;
      }
      apiFetch('/api/dm-threads', { token }).then((r) => { if (Array.isArray(r.threads)) setDmThreads(r.threads); }).catch(() => {});
      apiFetch('/api/rooms', { token }).then((r) => { if (Array.isArray(r.rooms)) setRoomsList(r.rooms); }).catch(() => {});
      apiFetch('/api/groups', { token }).then((r) => { if (Array.isArray(r.groups)) setGroups(r.groups); }).catch(() => {});
      apiFetch('/api/notifications', { token }).then((r) => {
        if (Array.isArray(r.notifications)) setNotifications(r.notifications);
        if (typeof r.unreadCount === 'number') setUnreadNotifs(r.unreadCount);
      }).catch(() => {});
      apiFetch('/api/calls', { token }).then((r) => { if (Array.isArray(r.calls)) setCallLogs(r.calls); }).catch(() => {});

      const cur = activeChatRef.current;
      if (cur?.type === 'dm' && cur.peer) {
        try {
          const res = await apiFetch(`/api/dm/${encodeURIComponent(cur.peer)}?limit=200`, { token });
          const fetched = await Promise.all((res.messages || []).map((m) => decryptDmItem(m, cur.peer)));
          setDmMessages((prev) => {
            const existing = prev[cur.peer] || [];
            const seen = new Set(existing.map((m) => m.id));
            const missed = fetched.filter((m) => !seen.has(m.id));
            if (!missed.length) return prev;
            return {
              ...prev,
              [cur.peer]: [...existing, ...missed].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)),
            };
          });
        } catch {}
      }
    });
    return () => offReconnect();
  }, [decryptDmItem, token]);

  // Load notifications (reactions, comments, friend requests, login alerts)
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiFetch('/api/notifications', { token });
      setNotifications(res.notifications || []);
      setUnreadNotifs(res.unreadCount || 0);
    } catch {}
  }, [token]);

  const markNotifRead = async (id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnreadNotifs((c) => Math.max(0, c - 1));
    try {
      const res = await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', token });
      if (typeof res.unreadCount === 'number') setUnreadNotifs(res.unreadCount);
    } catch {}
  };

  const markAllNotifsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadNotifs(0);
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST', token });
    } catch {}
  };

  const clearAllNotifs = async () => {
    setNotifications([]);
    setUnreadNotifs(0);
    try {
      await apiFetch('/api/notifications', { method: 'DELETE', token });
      showToast('Notifications cleared');
    } catch {}
  };

  // Load separate DM threads list (sorted newest message first!)
  const fetchDmThreads = useCallback(async () => {
    try {
      const res = await apiFetch('/api/dm-threads', { token });
      const list = res.threads || [];
      setDmThreads(list);
      const unreadMap = {};
      for (const t of list) {
        if (t.unreadCount > 0) unreadMap[t.peer] = t.unreadCount;
      }
      setUnreadDms((prev) => ({ ...prev, ...unreadMap }));
    } catch {}
  }, [token]);

  const fetchMyPosts = useCallback(async () => {
    setLoadingMyPosts(true);
    try {
      const res = await apiFetch('/api/posts?filter=mine', { token });
      setMyPosts(res.posts || []);
    } catch {} finally {
      setLoadingMyPosts(false);
    }
  }, [token]);

  // Keep Chats thread list sorted newest-message-first on local sends too
  const bumpDmThread = useCallback((peer, msgMeta = {}) => {
    setDmThreads((prev) => {
      const existing = prev.find((t) => t.peer === peer);
      const friendMeta = friends.find((f) => f.username === peer);
      const updated = {
        peer,
        name: existing?.name || friendMeta?.name || peer,
        avatarUrl: existing?.avatarUrl || friendMeta?.avatarUrl || null,
        online: friendMeta ? Boolean(friendMeta.online) : (existing?.online ?? true),
        publicKey: existing?.publicKey || friendMeta?.publicKey || null,
        lastTimestamp: msgMeta.timestamp || Date.now(),
        lastSender: msgMeta.sender || username,
        lastIsVoice: Boolean(msgMeta.isVoice),
        lastFileName: msgMeta.fileName || null,
        lastFileType: msgMeta.fileType || null,
        lastDeletedForAll: false,
        unreadCount: msgMeta.unreadCount !== undefined ? msgMeta.unreadCount : 0,
      };
      return [updated, ...prev.filter((t) => t.peer !== peer)].sort((a, b) => b.lastTimestamp - a.lastTimestamp);
    });
  }, [friends, username]);

  // Load separate call history (independent from friend chats!)
  const fetchCallLogs = useCallback(async () => {
    try {
      const res = await apiFetch('/api/calls', { token });
      setCallLogs(res.calls || []);
    } catch {}
  }, [token]);

  useEffect(() => {
    fetchCallLogs();
    fetchDmThreads();
    fetchNotifications();
    fetchMyPosts();
  }, [fetchCallLogs, fetchDmThreads, fetchNotifications, fetchMyPosts]);

  // Switch top-level Instagram-style slides cleanly
  const goToTab = useCallback((tab) => {
    setMainTab(tab);
    setInConversation(false);
    setShowFilterBar(false);
    if (tab === 'messages') {
      fetchDmThreads();
      fetchCallLogs();
    } else if (tab === 'profile') {
      fetchMyPosts();
    }
  }, [fetchDmThreads, fetchCallLogs, fetchMyPosts]);

  // Horizontal touch-swipe between the 5 main slides (mobile)
  const MAIN_TABS_ORDER = ['home', 'messages', 'rooms', 'search', 'profile'];
  const handleSwipeStart = (e) => {
    if (inConversation || showNotifications || viewProfileData || showNewRoom) {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target;
    if (target && target.closest && target.closest('input, textarea, select, .hl-strip-cards, .filter-chip-row, .post-react-wrap, .react-popover')) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches?.[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  };

  const handleSwipeEnd = (e) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt > 600 || Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 1.65) return;
    const idx = MAIN_TABS_ORDER.indexOf(mainTab);
    if (dx < 0 && idx < MAIN_TABS_ORDER.length - 1) {
      goToTab(MAIN_TABS_ORDER[idx + 1]);
    } else if (dx > 0 && idx > 0) {
      goToTab(MAIN_TABS_ORDER[idx - 1]);
    }
  };

  const clearCallHistory = async () => {
    try {
      await apiFetch('/api/calls', { method: 'DELETE', token });
      setCallLogs([]);
      showToast('Call history cleared — your chats remain safe');
    } catch (err) {
      showToast(err.message);
    }
  };

  const closeViewOnceItem = useCallback(async () => {
    const active = viewOnceItem;
    setViewOnceItem(null);
    const msg = active?.msg;
    if (!msg?.id || msg.sender === username) return;
    const { scope, target } = activeChatRef.current.type === 'dm'
      ? { scope: 'dm', target: activeChatRef.current.peer }
      : { scope: 'room', target: room };
    // Optimistically mark viewed locally so it cannot be reopened even before the network response
    const markLocal = (m) => {
      if (m.id !== msg.id) return m;
      const cur = Array.isArray(m.viewedBy) ? m.viewedBy : [];
      if (cur.includes(username)) return m;
      return { ...m, viewedBy: [...cur, username] };
    };
    if (scope === 'dm') {
      setDmMessages((prev) => ({
        ...prev,
        [target]: (prev[target] || []).map(markLocal),
      }));
    } else {
      setRoomMessages((prev) => prev.map(markLocal));
    }
    try {
      await apiFetch('/api/messages/action', {
        method: 'POST',
        token,
        body: { scope, target, msgId: msg.id, action: 'view_once' },
      });
    } catch {}
  }, [room, token, username, viewOnceItem]);

  const openSafetyNumber = useCallback(async () => {
    if (activeChatRef.current.type !== 'dm' || !activeChatRef.current.peer) return;
    const peer = activeChatRef.current.peer;
    setShowSafetyModal(true);
    let pk = friends.find((f) => f.username === peer)?.publicKey || null;
    if (!pk) {
      try {
        const res = await apiFetch(`/api/users/${encodeURIComponent(peer)}/key`, { token });
        pk = res?.publicKey || null;
      } catch {}
    }
    setSafetyPeerKey(pk);
  }, [friends, token]);

  const exportActiveTranscript = useCallback(() => {
    const isDm = activeChatRef.current.type === 'dm';
    const label = isDm ? `dm-${activeChatRef.current.peer}` : `room-${room}`;
    const list = isDm ? (dmMessages[activeChatRef.current.peer] || []) : roomMessages;
    const header = [
      `KRCC Chat Transcript — ${isDm ? `@${activeChatRef.current.peer}` : `#${room}`}`,
      `Exported: ${new Date().toLocaleString('en-GB')}`,
      `Messages: ${list.length}`,
      '------------------------------------------------------------',
      '',
    ];
    const lines = list
      .filter((m) => !m.system)
      .map((m) => {
        const ts = m.timestamp ? new Date(m.timestamp).toLocaleString('en-GB') : '';
        if (m.deletedForAll) return `[${ts}] @${m.sender}: (message deleted)`;
        if (m.viewOnce) return `[${ts}] @${m.sender}: (view-once item)`;
        const body = m.text || (m.isVoice ? '[Voice note]' : m.fileName ? `[Attachment: ${m.fileName}]` : '');
        return `[${ts}] @${m.sender}: ${body}`;
      });
    const blob = new Blob([[...header, ...lines].join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `krcc-${label}-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Chat transcript exported');
  }, [dmMessages, room, roomMessages, showToast]);

  const deleteOneCallLog = async (callId) => {
    try {
      await apiFetch(`/api/calls/${encodeURIComponent(callId)}`, { method: 'DELETE', token });
      setCallLogs((prev) => prev.filter((c) => c.id !== callId));
    } catch {}
  };

  // Load full persistent DM history when opening a friend chat (survives unlimited logouts/logins!)
  const openDmWithFriend = async (friendObj) => {
    const peer = friendObj.username;
    setMainTab('messages');
    setMsgFolder('chats');
    setActiveChat({ type: 'dm', peer });
    setInConversation(true);
    setUnreadDms((prev) => ({ ...prev, [peer]: 0 }));
    setDmThreads((prev) => prev.map((t) => (t.peer === peer ? { ...t, unreadCount: 0 } : t)));
    setReplyTo(null);
    setEditingMsg(null);
    setSelectMode(false);
    setSelectedIds([]);
    // Always fetch latest E2EE public key for this friend so we never encrypt with a stale key
    apiFetch(`/api/users/${encodeURIComponent(peer)}/key`, { token })
      .then((kRes) => {
        if (kRes?.publicKey) {
          setFriends((prev) => prev.map((f) => (
            f.username === peer ? { ...f, publicKey: kRes.publicKey } : f
          )));
        }
      })
      .catch(() => {});
    try {
      const res = await apiFetch(`/api/dm/${encodeURIComponent(peer)}?limit=500`, { token });
      const decryptedList = await Promise.all((res.messages || []).map((m) => decryptDmItem(m, peer)));
      setDmMessages((prev) => ({ ...prev, [peer]: decryptedList }));
      setHasMoreDms((prev) => ({ ...prev, [peer]: Boolean(res.hasMore) }));
    } catch {}
  };

  const loadOlderDms = async (peer) => {
    const list = dmMessages[peer] || [];
    if (!list.length) return;
    const oldestTs = list[0].timestamp;
    try {
      const res = await apiFetch(`/api/dm/${encodeURIComponent(peer)}?limit=500&before=${oldestTs}`, { token });
      const older = await Promise.all((res.messages || []).map((m) => decryptDmItem(m, peer)));
      if (older.length) {
        setDmMessages((prev) => {
          const cur = prev[peer] || [];
          const existingIds = new Set(cur.map((m) => m.id));
          return { ...prev, [peer]: [...older.filter((m) => !existingIds.has(m.id)), ...cur] };
        });
      }
      setHasMoreDms((prev) => ({ ...prev, [peer]: Boolean(res.hasMore) }));
    } catch {}
  };

  const openRoomChat = (roomName) => {
    setMainTab('rooms');
    setActiveChat({ type: 'room', name: roomName });
    setInConversation(true);
    setReplyTo(null);
    setEditingMsg(null);
    setSelectMode(false);
    setSelectedIds([]);
    if (roomName !== room) {
      setRoomMessages([]);
      onSwitchRoom(roomName);
    }
  };

  const handleMessagesScroll = () => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 140;
    stickToBottomRef.current = nearBottom;
    setShowScrollBottom(!nearBottom);
  };

  // Scroll to bottom when switching rooms/DMs
  useEffect(() => {
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    const el = messagesScrollRef.current;
    if (el) {
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }
  }, [activeChat.type, activeChat.name, activeChat.peer]);

  // Only auto-scroll on new messages when user hasn't scrolled up to read history
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = messagesScrollRef.current;
    if (el) {
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }
  }, [roomMessages, dmMessages, typers]);

  useEffect(() => {
    const h = (e) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target)) setShowEmoji(false);
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) setShowMoreMenu(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const currentRoomObj = roomsList.find((r) => r.name === room);
  const isPrivateRoom = activeChat.type === 'room' && Boolean(currentRoomObj?.isPrivate);
  const activeRoomKey = isPrivateRoom ? roomPasskeys[room] : null;

  const unlockPrivateRoom = async (e) => {
    e.preventDefault();
    if (!roomPassInput.trim()) return;
    const derived = await deriveRoomKey(roomPassInput.trim(), room);
    setRoomPasskeys((prev) => ({ ...prev, [room]: derived }));
    setRoomPassInput('');
    // Re-decrypt existing messages in room
    setRoomMessages((prev) =>
      Promise.all(prev.map(async (m) => {
        if (!m.encrypted) return m;
        const text = m.ciphertext && m.iv ? (await decryptText(derived, m.ciphertext, m.iv)) || '[Wrong passphrase]' : '';
        const file = m.fileCiphertext && m.fileIv ? await decryptText(derived, m.fileCiphertext, m.fileIv) : null;
        return { ...m, text, file };
      })).then ? prev : prev
    );
    // Trigger async re-decrypt cleanly
    const updated = await Promise.all(
      roomMessages.map(async (m) => {
        if (!m.encrypted) return m;
        const text = m.ciphertext && m.iv ? (await decryptText(derived, m.ciphertext, m.iv)) || '[Wrong passphrase]' : '';
        const file = m.fileCiphertext && m.fileIv ? await decryptText(derived, m.fileCiphertext, m.fileIv) : null;
        return { ...m, text, file };
      })
    );
    setRoomMessages(updated);
    showToast(`Unlocked #${room}`);
  };

  const getScopeTarget = () => (
    activeChat.type === 'dm'
      ? { scope: 'dm', target: activeChat.peer }
      : { scope: 'room', target: room }
  );

  const patchLocalMessage = (msgId, updater) => {
    if (activeChat.type === 'dm') {
      const peer = activeChat.peer;
      setDmMessages((prev) => ({
        ...prev,
        [peer]: (prev[peer] || []).map((m) => (m.id === msgId ? updater(m) : m)).filter(Boolean),
      }));
    } else {
      setRoomMessages((prev) => prev.map((m) => (m.id === msgId ? updater(m) : m)).filter(Boolean));
    }
  };

  const getPeerPubKey = async (peer) => {
    let peerPubKey = friends.find((f) => f.username === peer)?.publicKey;
    if (!peerPubKey) {
      try {
        const res = await apiFetch(`/api/users/${encodeURIComponent(peer)}/key`, { token });
        peerPubKey = res.publicKey;
      } catch {}
    }
    return peerPubKey;
  };

  const jumpToMessage = (msgId) => {
    if (!msgId) return;
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashMsgId(msgId);
      setTimeout(() => setFlashMsgId(null), 1500);
    } else {
      showToast('Message is further up in chat history.');
    }
  };

  const toggleSelectMsg = (msgId) => {
    setSelectedIds((prev) => (prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [...prev, msgId]));
  };

  const handleReactMessage = async (msg, emoji) => {
    if (!msg?.id || !emoji) return;
    const { scope, target } = getScopeTarget();
    patchLocalMessage(msg.id, (m) => {
      const reactions = (m.reactions && typeof m.reactions === 'object') ? { ...m.reactions } : {};
      const set = new Set(Array.isArray(reactions[emoji]) ? reactions[emoji] : []);
      if (set.has(username)) set.delete(username);
      else set.add(username);
      if (set.size > 0) reactions[emoji] = [...set];
      else delete reactions[emoji];
      return { ...m, reactions };
    });
    try {
      await apiFetch('/api/messages/react', {
        method: 'POST',
        token,
        body: { scope, target, msgId: msg.id, emoji },
      });
    } catch (err) {
      showToast?.(err.message || 'Could not react to message.');
    }
  };

  const handleChangeDisappearing = async (seconds) => {
    const { scope, target } = getScopeTarget();
    try {
      await apiFetch('/api/chat/disappearing', {
        method: 'POST',
        token,
        body: { scope, target, seconds },
      });
      setDisappearingSec(seconds);
      showToast(seconds === 0 ? 'Disappearing messages turned off' : `New messages will disappear after ${seconds >= 86400 ? `${Math.round(seconds / 86400)}d` : seconds >= 3600 ? `${Math.round(seconds / 3600)}h` : `${Math.round(seconds / 60)}m`}`);
    } catch (err) {
      showToast(err.message || 'Could not update disappearing timer.');
    }
  };

  const handleMessageAction = async (action, msg) => {
    const { scope, target } = getScopeTarget();
    if (typeof action === 'string' && action.startsWith('react:')) {
      return handleReactMessage(msg, action.slice(6));
    }
    if (action === 'info') return setInfoMsg(msg);
    if (action === 'reply') {
      const snippet = (msg.text || '').slice(0, 100);
      setEditingMsg(null);
      setReplyTo({
        id: msg.id,
        sender: msg.sender,
        snippet,
        fileName: msg.fileName || null,
      });
      inputRef.current?.focus();
      return;
    }
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(msg.text || '');
        showToast('Copied to clipboard');
      } catch {
        showToast('Could not copy text.');
      }
      return;
    }
    if (action === 'forward') return setForwardMsgs([msg]);
    if (action === 'select') {
      setSelectMode(true);
      setSelectedIds([msg.id]);
      return;
    }
    if (action === 'edit') {
      setReplyTo(null);
      setEditingMsg(msg);
      setInput(msg.text || '');
      inputRef.current?.focus();
      return;
    }
    if (action === 'delete') return setDeleteMsgs([msg]);
    if (action === 'report') {
      return setReportTarget({
        targetType: 'message',
        targetId: msg.id,
        targetUsername: msg.sender || '',
        label: `Message by @${msg.sender || 'unknown'}`,
        snapshot: (msg.text || (msg.fileName ? `[File: ${msg.fileName}]` : '[Media message]')).slice(0, 180),
      });
    }

    if (action === 'star' || action === 'unstar') {
      const isStar = action === 'star';
      patchLocalMessage(msg.id, (m) => {
        const set = new Set(m.starredBy || []);
        if (isStar) set.add(username);
        else set.delete(username);
        return { ...m, starredBy: [...set] };
      });
      apiFetch('/api/messages/action', {
        method: 'POST', token,
        body: { scope, target, msgId: msg.id, action },
      }).catch(() => {});
      showToast(isStar ? 'Message starred' : 'Star removed');
      return;
    }

    if (action === 'pin' || action === 'unpin') {
      const isPin = action === 'pin';
      patchLocalMessage(msg.id, (m) => ({
        ...m,
        pinned: isPin,
        pinnedBy: isPin ? username : null,
        pinnedAt: isPin ? Date.now() : null,
      }));
      apiFetch('/api/messages/action', {
        method: 'POST', token,
        body: { scope, target, msgId: msg.id, action },
      }).catch(() => {});
      showToast(isPin ? 'Message pinned' : 'Message unpinned');
    }
  };

  const handleDeleteMe = async (msgs) => {
    const { scope, target } = getScopeTarget();
    const ids = new Set(msgs.map((m) => m.id));
    if (activeChat.type === 'dm') {
      const peer = activeChat.peer;
      setDmMessages((prev) => ({ ...prev, [peer]: (prev[peer] || []).filter((m) => !ids.has(m.id)) }));
    } else {
      setRoomMessages((prev) => prev.filter((m) => !ids.has(m.id)));
    }
    await Promise.all(
      msgs.map((m) => apiFetch('/api/messages/action', {
        method: 'POST', token,
        body: { scope, target, msgId: m.id, action: 'delete_me' },
      }).catch(() => {}))
    );
    setSelectMode(false);
    setSelectedIds([]);
    showToast('Deleted for you');
  };

  const handleDeleteEveryone = async (msgs) => {
    const { scope, target } = getScopeTarget();
    for (const m of msgs) {
      patchLocalMessage(m.id, (cur) => ({
        ...cur, deletedForAll: true, text: '', file: null, pinned: false,
      }));
      await apiFetch('/api/messages/action', {
        method: 'POST', token,
        body: { scope, target, msgId: m.id, action: 'delete_everyone' },
      }).catch((err) => showToast(err.message));
    }
    setSelectMode(false);
    setSelectedIds([]);
    showToast('Deleted for everyone');
  };

  const handleForwardSend = async (dest, msgs) => {
    for (const m of msgs) {
      const msgId = `${dest.type === 'dm' ? 'dm' : 'fwd'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (dest.type === 'dm') {
        const peerPubKey = await getPeerPubKey(dest.peer);
        if (!keyBundle?.privateKeyJwk || !peerPubKey) {
          showToast(`Missing E2EE key for @${dest.peer}`);
          continue;
        }
        const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
        const encText = m.text ? await encryptText(sharedKey, m.text) : null;
        const encFile = m.file ? await encryptText(sharedKey, m.file) : null;
        const now = Date.now();
        socket.send({
          type: 'PRIVATE_MESSAGE',
          id: msgId,
          recipient: dest.peer,
          ciphertext: encText?.ciphertext || '',
          iv: encText?.iv || '',
          fileCiphertext: encFile?.ciphertext || null,
          fileIv: encFile?.iv || null,
          fileName: m.fileName || null,
          fileType: m.fileType || null,
          fileSize: m.fileSize || null,
          isVoice: Boolean(m.isVoice),
          forwarded: true,
          senderPubKey: keyBundle.publicKeyJwk,
          recipientPubKey: peerPubKey,
        });
        setDmMessages((prev) => ({
          ...prev,
          [dest.peer]: [...(prev[dest.peer] || []), {
            id: msgId, sender: username, recipient: dest.peer, text: m.text || '',
            file: m.file || null, fileName: m.fileName, fileType: m.fileType, fileSize: m.fileSize,
            isVoice: Boolean(m.isVoice), encrypted: true, forwarded: true, timestamp: now,
          }],
        }));
        bumpDmThread(dest.peer, {
          timestamp: now,
          sender: username,
          isVoice: Boolean(m.isVoice),
          fileName: m.fileName || null,
          fileType: m.fileType || null,
          unreadCount: 0,
        });
      } else {
        if (dest.isPrivate) {
          const rKey = roomPasskeys[dest.name];
          if (!rKey) {
            showToast(`Unlock #${dest.name} first to forward encrypted messages.`);
            continue;
          }
          const encText = m.text ? await encryptText(rKey, m.text) : null;
          const encFile = m.file ? await encryptText(rKey, m.file) : null;
          socket.send({
            type: 'MESSAGE', id: msgId, room: dest.name, encrypted: true,
            ciphertext: encText?.ciphertext || null, iv: encText?.iv || null,
            fileCiphertext: encFile?.ciphertext || null, fileIv: encFile?.iv || null,
            fileName: m.fileName || null, fileType: m.fileType || null, fileSize: m.fileSize || null,
            isVoice: Boolean(m.isVoice), forwarded: true,
          });
        } else {
          socket.send({
            type: 'MESSAGE', id: msgId, room: dest.name, text: m.text || '',
            file: m.file || null, fileName: m.fileName || null, fileType: m.fileType || null,
            fileSize: m.fileSize || null, isVoice: Boolean(m.isVoice), forwarded: true,
          });
        }
      }
    }
    setSelectMode(false);
    setSelectedIds([]);
    showToast(`↪ Forwarded to ${dest.type === 'dm' ? '@' + dest.peer : '#' + dest.name}`);
  };

  // Send or Edit text message (Room or E2EE DM)
  const sendMessage = async (text = input.trim()) => {
    if (!text) return;

    // Save edit if user is currently editing a message
    if (editingMsg) {
      const targetMsg = editingMsg;
      const { scope, target } = getScopeTarget();
      try {
        if (targetMsg.encrypted) {
          if (scope === 'dm') {
            const peerPubKey = await getPeerPubKey(target);
            if (!keyBundle?.privateKeyJwk || !peerPubKey) return showToast('Missing E2EE key.');
            const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
            const enc = await encryptText(sharedKey, text);
            await apiFetch('/api/messages/action', {
              method: 'POST', token,
              body: {
                scope, target, msgId: targetMsg.id, action: 'edit',
                ciphertext: enc.ciphertext, iv: enc.iv,
                senderPubKey: keyBundle.publicKeyJwk, recipientPubKey: peerPubKey,
              },
            });
            patchLocalMessage(targetMsg.id, (m) => ({
              ...m, text, ciphertext: enc.ciphertext, iv: enc.iv, edited: true, editedAt: Date.now(),
            }));
          } else {
            if (!activeRoomKey) return showToast('Unlock room first.');
            const enc = await encryptText(activeRoomKey, text);
            await apiFetch('/api/messages/action', {
              method: 'POST', token,
              body: { scope, target, msgId: targetMsg.id, action: 'edit', ciphertext: enc.ciphertext, iv: enc.iv },
            });
            patchLocalMessage(targetMsg.id, (m) => ({
              ...m, text, ciphertext: enc.ciphertext, iv: enc.iv, edited: true, editedAt: Date.now(),
            }));
          }
        } else {
          await apiFetch('/api/messages/action', {
            method: 'POST', token,
            body: { scope, target, msgId: targetMsg.id, action: 'edit', text },
          });
          patchLocalMessage(targetMsg.id, (m) => ({ ...m, text, edited: true, editedAt: Date.now() }));
        }
        showToast('Message edited');
      } catch (err) {
        showToast(err.message);
      }
      setEditingMsg(null);
      setInput('');
      return;
    }

    const replyPayload = replyTo ? { ...replyTo } : null;
    const isVo = Boolean(viewOnceMode);

    if (activeChat.type === 'dm') {
      const peer = activeChat.peer;
      const peerPubKey = await getPeerPubKey(peer);
      if (!keyBundle?.privateKeyJwk || !peerPubKey) {
        return alert('Recipient E2EE public key is not available yet. Ask them to log in once.');
      }

      const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
      const enc = await encryptText(sharedKey, text);
      const msgId = `dm-${Date.now()}-${Math.random()}`;
      const now = Date.now();
      const localMsg = {
        id: msgId,
        sender: username,
        recipient: peer,
        text,
        encrypted: true,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        replyTo: replyPayload,
        viewOnce: isVo,
        viewedBy: [],
        timestamp: now,
      };
      setDmMessages((prev) => ({ ...prev, [peer]: [...(prev[peer] || []), localMsg] }));
      bumpDmThread(peer, { timestamp: now, sender: username, unreadCount: 0 });
      socket.send({
        type: 'PRIVATE_MESSAGE',
        id: msgId,
        recipient: peer,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        replyTo: replyPayload,
        viewOnce: isVo,
        senderPubKey: keyBundle.publicKeyJwk,
        recipientPubKey: peerPubKey,
      });
      socket.send({ type: 'PRIVATE_TYPING', recipient: peer, isTyping: false });
    } else if (isPrivateRoom) {
      if (!activeRoomKey) return alert('Enter the room passphrase first to send encrypted messages.');
      const enc = await encryptText(activeRoomKey, text);
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv, replyTo: replyPayload, viewOnce: isVo, viewedBy: [], timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, room, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv, replyTo: replyPayload, viewOnce: isVo });
      socket.send({ type: 'TYPING', isTyping: false });
    } else {
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, replyTo: replyPayload, viewOnce: isVo, viewedBy: [], timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, text, room, replyTo: replyPayload, viewOnce: isVo });
      socket.send({ type: 'TYPING', isTyping: false });
    }

    if (isVo) setViewOnceMode(false);
    setReplyTo(null);
    setInput('');
    setShowEmoji(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleInputChange = (e) => {
    setInput(e.target.value);
    if (activeChat.type === 'dm') {
      socket.send({ type: 'PRIVATE_TYPING', recipient: activeChat.peer, isTyping: true });
      clearTimeout(typingTimeout.current);
      typingTimeout.current = setTimeout(
        () => socket.send({ type: 'PRIVATE_TYPING', recipient: activeChat.peer, isTyping: false }),
        2000
      );
    } else {
      socket.send({ type: 'TYPING', isTyping: true });
      clearTimeout(typingTimeout.current);
      typingTimeout.current = setTimeout(() => socket.send({ type: 'TYPING', isTyping: false }), 2000);
    }
  };

  const sendFileOrVoicePayload = async (dataUrl, fileName, fileType, fileSize, isVoice) => {
    const isVo = Boolean(viewOnceMode);
    if (activeChat.type === 'dm') {
      const peer = activeChat.peer;
      let peerPubKey = friends.find((f) => f.username === peer)?.publicKey;
      if (!peerPubKey) {
        const res = await apiFetch(`/api/users/${encodeURIComponent(peer)}/key`, { token });
        peerPubKey = res.publicKey;
      }
      if (!keyBundle?.privateKeyJwk || !peerPubKey) return alert('Missing E2EE key.');
      const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
      const encFile = await encryptText(sharedKey, dataUrl);
      let fileObjectKey = null;
      let sendCiphertext = encFile.ciphertext;
      if (storageConfiguredRef.current) {
        try {
          const up = await apiFetch('/api/storage/upload', {
            method: 'POST',
            token,
            body: { ciphertextBase64: encFile.ciphertext, scope: 'dm' },
          });
          if (up?.objectKey) {
            fileObjectKey = up.objectKey;
            sendCiphertext = null;
          }
        } catch {}
      }
      const msgId = `dm-${Date.now()}-${Math.random()}`;
      const now = Date.now();
      const localMsg = {
        id: msgId, sender: username, recipient: peer, text: '',
        file: dataUrl, fileObjectKey, fileName, fileType, fileSize, isVoice,
        viewOnce: isVo, viewedBy: [],
        encrypted: true, ciphertext: encFile.ciphertext, iv: encFile.iv, timestamp: now,
      };
      setDmMessages((prev) => ({ ...prev, [peer]: [...(prev[peer] || []), localMsg] }));
      bumpDmThread(peer, {
        timestamp: now,
        sender: username,
        isVoice: Boolean(isVoice),
        fileName: fileName || null,
        fileType: fileType || null,
        unreadCount: 0,
      });
      socket.send({
        type: 'PRIVATE_MESSAGE', id: msgId, recipient: peer,
        fileObjectKey, fileCiphertext: sendCiphertext, fileIv: encFile.iv,
        fileName, fileType, fileSize, isVoice, viewOnce: isVo,
        senderPubKey: keyBundle.publicKeyJwk, recipientPubKey: peerPubKey,
      });
    } else if (isPrivateRoom) {
      if (!activeRoomKey) return alert('Unlock private room first.');
      const encFile = await encryptText(activeRoomKey, dataUrl);
      let fileObjectKey = null;
      let sendCiphertext = encFile.ciphertext;
      if (storageConfiguredRef.current) {
        try {
          const up = await apiFetch('/api/storage/upload', {
            method: 'POST',
            token,
            body: { ciphertextBase64: encFile.ciphertext, scope: 'room' },
          });
          if (up?.objectKey) {
            fileObjectKey = up.objectKey;
            sendCiphertext = null;
          }
        } catch {}
      }
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text: '', file: dataUrl, fileObjectKey, fileName, fileType, fileSize, isVoice, viewOnce: isVo, viewedBy: [], encrypted: true, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, room, encrypted: true, fileObjectKey, fileCiphertext: sendCiphertext, fileIv: encFile.iv, fileName, fileType, fileSize, isVoice, viewOnce: isVo });
    } else {
      const msgId = `own-${Date.now()}`;
      const msg = { sender: username, text: '', timestamp: Date.now(), id: msgId, file: dataUrl, fileName, fileType, fileSize, isVoice, viewOnce: isVo, viewedBy: [] };
      setRoomMessages((p) => [...p, msg]);
      socket.send({ type: 'MESSAGE', id: msgId, file: dataUrl, fileName, fileType, fileSize, isVoice, viewOnce: isVo, room });
    }
    if (isVo) setViewOnceMode(false);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (isLikelyImage(file.type, file.name)) {
      showToast('Sending photo…');
      try {
        const compressed = await compressImageToDataUrl(file);
        await sendFileOrVoicePayload(
          compressed.dataUrl,
          compressed.fileName,
          compressed.fileType,
          compressed.fileSize,
          false
        );
      } catch (err) {
        showToast('Could not send photo: ' + (err.message || 'Unknown error'));
      }
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      return showToast('File too large (max 5 MB).');
    }
    const reader = new FileReader();
    reader.onload = () => sendFileOrVoicePayload(reader.result, file.name, file.type, file.size, false);
    reader.readAsDataURL(file);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size > 0) recChunks.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(recChunks.current, { type: 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        const reader = new FileReader();
        reader.onload = () => sendFileOrVoicePayload(reader.result, 'voice.webm', 'audio/webm', blob.size, true);
        reader.readAsDataURL(blob);
      };
      mr.start();
      mediaRec.current = mr;
      setIsRecording(true);
    } catch {
      alert('Microphone access denied.');
    }
  };

  const stopRecording = () => {
    if (mediaRec.current?.state !== 'inactive') mediaRec.current?.stop();
    setIsRecording(false);
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      const res = await apiFetch('/api/rooms', {
        method: 'POST',
        token,
        body: {
          name: newRoomName.trim(),
          isPrivate: newRoomPrivate,
          joinCode: newRoomPrivate ? newRoomJoinCode.trim() : undefined,
        },
      });
      setRoomsList(res.rooms || []);
      const created = newRoomName.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const generatedCode = res.room?.joinCode;
      setNewRoomName('');
      setNewRoomPrivate(false);
      setNewRoomJoinCode('');
      setShowNewRoom(false);
      setActiveGroup(null);
      openRoomChat(created);
      if (generatedCode) {
        showToast(`Private room #${created} created! Join Code: ${generatedCode}`);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleJoinRoomByCode = async (e) => {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setJoinCodeBusy(true);
    try {
      const res = await apiFetch('/api/rooms/join-by-code', {
        method: 'POST',
        token,
        body: { code },
      });
      setJoinCodeInput('');
      if (res.status === 'approved') {
        const refreshed = await apiFetch('/api/rooms', { token });
        setRoomsList(refreshed.rooms || []);
        setActiveGroup(null);
        openRoomChat(res.roomName);
        showToast(`Joined private room #${res.roomName}`);
      } else {
        showToast(res.message || 'Request sent to room admin for approval!');
      }
    } catch (err) {
      showToast(err.message || 'Invalid room code');
    } finally {
      setJoinCodeBusy(false);
    }
  };

  const sendFriendRequest = useCallback((targetUser) => {
    if (!targetUser) return;
    setOutgoingReqs((prev) => (prev.includes(targetUser) ? prev : [...prev, targetUser]));
    setViewProfileData((prev) => (
      prev && prev.profile?.username === targetUser
        ? { ...prev, profile: { ...prev.profile, requestedByMe: true } }
        : prev
    ));
    socket.send({ type: 'FRIEND_REQUEST', target: targetUser });
    showToast(`Friend request sent to @${targetUser}`);
  }, [showToast]);

  const acceptFriendRequest = useCallback((targetUser) => {
    if (!targetUser) return;
    setIncomingReqs((prev) => prev.filter((u) => u !== targetUser));
    setFriends((prev) => (
      prev.some((f) => f.username === targetUser)
        ? prev
        : [...prev, { username: targetUser, name: targetUser, online: false }]
    ));
    setViewProfileData((prev) => (
      prev && prev.profile?.username === targetUser
        ? {
            ...prev,
            profile: {
              ...prev.profile,
              requestedMe: false,
              isFriend: true,
              friendCount: (prev.profile.friendCount || 0) + 1,
            },
          }
        : prev
    ));
    socket.send({ type: 'FRIEND_ACCEPT', target: targetUser });
    showToast(`You and @${targetUser} are now friends`);
  }, [showToast]);

  const rejectFriendRequest = useCallback((targetUser) => {
    if (!targetUser) return;
    setIncomingReqs((prev) => prev.filter((u) => u !== targetUser));
    setViewProfileData((prev) => (
      prev && prev.profile?.username === targetUser
        ? { ...prev, profile: { ...prev.profile, requestedMe: false } }
        : prev
    ));
    socket.send({ type: 'FRIEND_REJECT', target: targetUser });
    showToast(`Ignored request from @${targetUser}`);
  }, [showToast]);

  const handleApproveRoomReq = async (roomName, targetUser) => {
    const prevRooms = roomsList;
    setRoomsList((prev) => prev.map((r) => (
      r.name === roomName
        ? { ...r, pendingMembers: (r.pendingMembers || []).filter((pm) => pm.username !== targetUser) }
        : r
    )));
    showToast(`Approved @${targetUser} for #${roomName}`);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomName)}/requests/${encodeURIComponent(targetUser)}/approve`, {
        method: 'POST',
        token,
      });
      setRoomsList(res.rooms || []);
    } catch (err) {
      setRoomsList(prevRooms);
      showToast(err.message);
    }
  };

  const handleRejectRoomReq = async (roomName, targetUser) => {
    const prevRooms = roomsList;
    setRoomsList((prev) => prev.map((r) => (
      r.name === roomName
        ? { ...r, pendingMembers: (r.pendingMembers || []).filter((pm) => pm.username !== targetUser) }
        : r
    )));
    showToast(`Rejected @${targetUser}`);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomName)}/requests/${encodeURIComponent(targetUser)}/reject`, {
        method: 'POST',
        token,
      });
      setRoomsList(res.rooms || []);
    } catch (err) {
      setRoomsList(prevRooms);
      showToast(err.message);
    }
  };

  const handleUnfriend = async (targetUser) => {
    const prevFriends = friends;
    const prevProfile = viewProfileData;
    setFriends((prev) => prev.filter((f) => f.username !== targetUser));
    setViewProfileData((prev) => (
      prev && prev.profile?.username === targetUser
        ? { ...prev, profile: { ...prev.profile, isFriend: false, friendCount: Math.max(0, (prev.profile.friendCount || 1) - 1) } }
        : prev
    ));
    showToast(`Unfriended @${targetUser}`);
    try {
      await apiFetch(`/api/friends/${encodeURIComponent(targetUser)}/unfriend`, {
        method: 'POST',
        token,
      });
    } catch (err) {
      setFriends(prevFriends);
      setViewProfileData(prevProfile);
      throw err;
    }
  };

  const openUserProfile = async (targetUsername) => {
    if (!targetUsername) return;
    if (targetUsername === username) {
      goToTab('profile');
      return;
    }
    try {
      const data = await apiFetch(`/api/users/${encodeURIComponent(targetUsername)}/profile`, { token });
      setViewProfileData(data);
    } catch (err) {
      alert(err.message || 'Could not load profile');
    }
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_800_000) {
      alert('Avatar image must be under 1.8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setProfileAvatar(reader.result);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassErr('');
    setPassMsg('');
    if (!curPass || !newPass) return setPassErr('Fill in both current and new password.');
    const pwErr = validatePassword(newPass, username);
    if (pwErr) return setPassErr(pwErr);
    if (newPass !== confirmNewPass) return setPassErr('New passwords do not match.');
    setSavingPass(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        token,
        body: { currentPassword: curPass, newPassword: newPass, confirmPassword: confirmNewPass },
      });
      setCurPass('');
      setNewPass('');
      setConfirmNewPass('');
      setPassMsg(res.message || 'Password updated!');
      showToast(res.emailAlertSent ? 'Password changed & Gmail alert sent' : 'Password changed');
    } catch (err) {
      setPassErr(err.message || 'Failed to change password.');
    } finally {
      setSavingPass(false);
    }
  };

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await apiFetch('/api/auth/sessions', { token });
      setSessions(res.sessions || []);
    } catch {} finally {
      setLoadingSessions(false);
    }
  }, [token]);

  const handleRevokeSession = async (sid) => {
    try {
      const res = await apiFetch(`/api/auth/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE', token });
      if (res.wasCurrent) {
        onLogout();
        return;
      }
      showToast('Device session logged out!');
      loadSessions();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      const res = await apiFetch('/api/auth/sessions/revoke-others', { method: 'POST', token });
      showToast(`Logged out ${res.revokedCount || 0} other device(s)!`);
      loadSessions();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSaveEmailPrefs = async (nextPrefs) => {
    setEmailPrefs(nextPrefs);
    setSavingPrefs(true);
    try {
      await apiFetch('/api/auth/email-prefs', { method: 'PUT', token, body: nextPrefs });
      showToast('Email alert preferences saved');
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const otherRoomUsers = roomUsers.filter((u) => u !== username);
  const friendNamesSet = useMemo(() => new Set(friends.map((f) => f.username)), [friends]);
  const roomFriends = otherRoomUsers.filter((u) => friendNamesSet.has(u));

  const callFriendOnly = (callType) => {
    if (activeChat.type === 'dm') {
      if (!friendNamesSet.has(activeChat.peer)) {
        return showToast('Audio and video calls are only available with friends. Please add them as a friend first.');
      }
      if (callState.status !== 'idle' && callState.callId) {
        return addParticipant(activeChat.peer);
      }
      return startCall(activeChat.peer, callType);
    }
    if (callState.status !== 'idle' && callState.callId) {
      return setShowAddModal(true);
    }
    if (!roomFriends.length) {
      return showToast('Audio and video calls are only available with friends. None of your friends are currently in this room.');
    }
    startCall(roomFriends[0], callType);
  };

  const handleVoiceCall = () => callFriendOnly('audio');
  const handleVideoCall = () => callFriendOnly('video');

  const rawMessages = activeChat.type === 'dm' ? (dmMessages[activeChat.peer] || []) : roomMessages;

  // Apply search, type filter, and client-side safe filter
  const visibleMessages = useMemo(() => {
    return rawMessages
      .map((m) => (m.system || m.encrypted ? m : { ...m, text: applyClientFilter(m.text, blockedWords, safeFilterOn) }))
      .filter((m) => {
        if (msgTypeFilter === 'text' && (m.file || m.system)) return false;
        if (msgTypeFilter === 'image' && !isLikelyImage(m.fileType, m.fileName)) return false;
        if (msgTypeFilter === 'file' && (!m.file || isLikelyImage(m.fileType, m.fileName) || m.isVoice)) return false;
        if (msgTypeFilter === 'voice' && !m.isVoice) return false;
        if (msgTypeFilter === 'encrypted' && !m.encrypted) return false;
        if (msgTypeFilter === 'starred' && !(m.starredBy || []).includes(username)) return false;
        if (msgSearch.trim()) {
          const q = msgSearch.toLowerCase();
          const inText = (m.text || '').toLowerCase().includes(q);
          const inSender = (m.sender || '').toLowerCase().includes(q);
          const inFile = (m.fileName || '').toLowerCase().includes(q);
          if (!inText && !inSender && !inFile) return false;
        }
        return true;
      });
  }, [rawMessages, blockedWords, safeFilterOn, msgTypeFilter, msgSearch, username]);

  const pinnedMsgs = useMemo(
    () => rawMessages.filter((m) => m.pinned && !m.deletedForAll).sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0)),
    [rawMessages]
  );

  const selectedMsgObjs = useMemo(() => {
    const idSet = new Set(selectedIds);
    return rawMessages.filter((m) => idSet.has(m.id));
  }, [rawMessages, selectedIds]);

  // Chats list: sorted strictly by latest message timestamp descending
  const sortedChatThreads = useMemo(() => {
    const friendByName = new Map(friends.map((f) => [f.username, f]));
    const q = chatSearch.trim().toLowerCase();
    return dmThreads
      .map((t) => {
        const f = friendByName.get(t.peer);
        return {
          ...t,
          name: f?.name || t.name || t.peer,
          avatarUrl: f?.avatarUrl || t.avatarUrl || null,
          online: f ? Boolean(f.online) : Boolean(t.online),
          publicKey: f?.publicKey || t.publicKey || null,
          unreadCount: unreadDms[t.peer] ?? t.unreadCount ?? 0,
        };
      })
      .filter((t) => {
        if (!q) return true;
        return t.peer.toLowerCase().includes(q) || (t.name || '').toLowerCase().includes(q);
      })
      .sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));
  }, [dmThreads, friends, chatSearch, unreadDms]);

  const fmtThreadTime = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const typingOthers = activeChat.type === 'dm'
    ? (dmTyping[activeChat.peer] ? [activeChat.peer] : [])
    : typers.filter((t) => t !== username);

  const totalUnreadDms = Object.values(unreadDms).reduce((a, b) => a + b, 0);
  const totalNotifBadge = Math.max(unreadNotifs, incomingReqs.length);
  const hasSelectedDm = activeChat.type === 'dm' && Boolean(activeChat.peer);
  const showActiveConversation =
    inConversation ||
    (mainTab === 'rooms' && activeChat.type === 'room') ||
    (mainTab === 'messages' && hasSelectedDm);

  return (
    <div className="chatroom notranslate" translate="no">
      <GroupCallOverlay
        myUsername={username}
        friends={friends}
        callState={callState}
        localVideoStream={localVideoStream}
        remoteStreams={remoteStreams}
        streamRev={streamRev}
        peerMedia={peerMedia}
        peerStatus={peerStatus}
        isMuted={isMuted}
        isCamOff={isCamOff}
        facingMode={facingMode}
        callTimer={callTimer}
        minimized={minimized}
        setMinimized={setMinimized}
        showAddModal={showAddModal}
        setShowAddModal={setShowAddModal}
        onAccept={acceptCall}
        onReject={rejectCall}
        onEnd={endCall}
        onToggleMute={toggleMute}
        onToggleCam={toggleCam}
        onSwitchCamera={switchCamera}
        isScreenSharing={isScreenSharing}
        onToggleScreenShare={toggleScreenShare}
        videoUpgradeRequest={videoUpgradeRequest}
        videoUpgradePending={videoUpgradePending}
        onRequestVideoUpgrade={requestVideoUpgrade}
        onAcceptVideoUpgrade={acceptVideoUpgrade}
        onDeclineVideoUpgrade={declineVideoUpgrade}
        onAddParticipant={addParticipant}
        ringBlocked={ringBlocked}
        onEnableRingSound={enableRingSound}
      />

      {showThemeModal && (
        <ChatThemeModal
          prefs={chatThemePrefs}
          onSave={setChatThemePrefs}
          onClose={() => setShowThemeModal(false)}
          showToast={showToast}
        />
      )}

      {viewOnceItem && (
        <ViewOnceModal
          item={viewOnceItem}
          onClose={closeViewOnceItem}
        />
      )}

      <CommandPalette
        open={showCmdK}
        onClose={() => setShowCmdK(false)}
        friends={friends}
        rooms={roomsList}
        groups={groups}
        isAdmin={currentUser?.role === 'admin'}
        inConversation={inConversation}
        activeChat={activeChat}
        onGoTab={goToTab}
        onOpenDm={(f) => { setActiveGroup(null); openDmWithFriend(f); }}
        onOpenRoom={(rName) => { setActiveGroup(null); openRoomChat(rName); }}
        onOpenGroup={(g) => { setActiveGroup(g); setInConversation(true); }}
        onOpenCalls={() => { setInConversation(false); setMainTab('messages'); setMsgFolder('calls'); fetchCallLogs(); }}
        onOpenCapsules={() => { setInConversation(false); setMainTab('messages'); setMsgFolder('capsules'); }}
        onOpenNotifications={() => { setShowNotifications(true); fetchNotifications(); }}
        onOpenTheme={() => setShowThemeModal(true)}
        onOpenNewRoom={() => setShowNewRoom(true)}
        onOpenNewGroup={() => setShowNewGroup(true)}
        onToggleViewOnce={() => {
          setViewOnceMode((prev) => {
            const next = !prev;
            showToast(next ? 'View once turned on for your next send' : 'View once turned off');
            return next;
          });
        }}
        onVoiceCall={handleVoiceCall}
        onVideoCall={handleVideoCall}
        onOpenSafetyNumber={openSafetyNumber}
        onOpenAdmin={onOpenAdmin}
        onLogout={onLogout}
      />

      <SafetyNumberModal
        open={showSafetyModal && activeChat.type === 'dm'}
        onClose={() => setShowSafetyModal(false)}
        myUsername={username}
        myPubKey={keyBundle?.publicKeyJwk || null}
        peerUsername={activeChat.peer}
        peerPubKey={safetyPeerKey}
        connStatus={connStatus}
        rttMs={rttMs}
        onExportTranscript={exportActiveTranscript}
        showToast={showToast}
      />

      {reportTarget && (
        <ReportModal
          target={reportTarget}
          token={token}
          onClose={() => setReportTarget(null)}
          showToast={showToast}
        />
      )}

      <LegalModal
        open={Boolean(legalTab)}
        initialTab={legalTab || 'privacy'}
        onClose={() => setLegalTab(null)}
      />

      <ChatInfoDrawer
        open={showInfoDrawer && inConversation}
        onClose={() => setShowInfoDrawer(false)}
        activeChat={activeChat}
        roomName={room}
        roomObj={roomsList.find((r) => r.name === room) || null}
        peerProfile={activeChat.type === 'dm' ? friends.find((f) => f.username === activeChat.peer) || null : null}
        messages={rawMessages}
        myUsername={username}
        onPreviewImage={setPreviewImage}
        onJumpToMsg={jumpToMessage}
        onOpenTheme={() => setShowThemeModal(true)}
        onOpenSafetyNumber={openSafetyNumber}
        onExportTranscript={exportActiveTranscript}
        onVoiceCall={handleVoiceCall}
        onVideoCall={handleVideoCall}
        onOpenProfile={openUserProfile}
        disappearingSec={disappearingSec}
        onChangeDisappearing={handleChangeDisappearing}
        showToast={showToast}
      />

      {showSessions && (
        <SessionsPanel
          token={token}
          currentUser={currentUser}
          friends={friends}
          initialJoinCode={notifJoinCode || initialJoinCode}
          onClearJoinCode={() => {
            setNotifJoinCode(null);
            if (onClearJoinCode) onClearJoinCode();
          }}
          onStartCallWithPeer={(peer, mode) => startCall(peer, mode)}
          onClose={() => { setNotifJoinCode(null); setShowSessions(false); }}
          showToast={showToast}
        />
      )}

      {ctxMenu && (
        <MessageContextMenu
          msg={ctxMenu.msg}
          isOwn={ctxMenu.msg?.sender === username}
          myUsername={username}
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          onAction={handleMessageAction}
        />
      )}

      <MessageInfoModal
        msg={infoMsg}
        myUsername={username}
        onClose={() => setInfoMsg(null)}
      />

      <ForwardModal
        messages={forwardMsgs}
        friends={friends}
        rooms={roomsList}
        onForward={handleForwardSend}
        onClose={() => setForwardMsgs([])}
      />

      <DeleteMessageModal
        messages={deleteMsgs}
        myUsername={username}
        isAdmin={currentUser.role === 'admin'}
        onDeleteMe={handleDeleteMe}
        onDeleteEveryone={handleDeleteEveryone}
        onClose={() => setDeleteMsgs([])}
      />

      {previewImage && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 450, background: 'rgba(0,0,0,0.9)', padding: 16 }}
          onClick={() => setPreviewImage(null)}
        >
          <div
            style={{ position: 'relative', maxWidth: '94vw', maxHeight: '90dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={previewImage.src}
              alt={previewImage.name}
              style={{ maxWidth: '94vw', maxHeight: '78dvh', borderRadius: 12, objectFit: 'contain', background: '#000' }}
            />
            <div style={{ display: 'flex', gap: 10 }}>
              <a
                href={previewImage.src}
                download={previewImage.name || 'photo.jpg'}
                className="btn-sm green icon-chip"
                style={{ textDecoration: 'none' }}
              >
                <IcoDownload size={14} /> Download
              </a>
              <button className="btn-sm icon-chip" onClick={() => setPreviewImage(null)}>
                <IcoX size={14} /> Close
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="chat-toast">{toast}</div>}

      {/* Live Notification Pop Banner (reactions, comments, friend requests, logins) */}
      {notifPop && (
        <div
          className="ntf-pop-banner"
          role="status"
          onClick={() => {
            setNotifPop(null);
            setShowNotifications(true);
          }}
        >
          <span className="ntf-pop-ico">
            {notifPop.type === 'login' ? <IcoLaptop size={15} /> : <IcoBell size={15} />}
          </span>
          <div className="ntf-pop-body">
            <strong>{notifPop.type === 'login' ? 'Security Alert' : 'Notification'}</strong>
            <span>{notifPop.message}</span>
          </div>
          <button
            type="button"
            className="ntf-pop-close"
            onClick={(e) => { e.stopPropagation(); setNotifPop(null); }}
            title="Dismiss"
          >
            <IcoX size={13} />
          </button>
        </div>
      )}

      {/* Notifications Sheet / Drawer */}
      <NotificationsPanel
        open={showNotifications}
        notifications={notifications}
        unreadCount={unreadNotifs}
        incomingReqs={incomingReqs}
        onClose={() => setShowNotifications(false)}
        onMarkRead={markNotifRead}
        onMarkAllRead={markAllNotifsRead}
        onClearAll={clearAllNotifs}
        onAcceptFriend={acceptFriendRequest}
        onDeclineFriend={rejectFriendRequest}
        onOpenProfile={openUserProfile}
        onOpenFeed={() => goToTab('home')}
        onOpenSessions={(code) => {
          if (code) setNotifJoinCode(code);
          setShowSessions(true);
        }}
      />

      {/* New Room Modal */}
      {showNewRoom && (
        <div className="modal-backdrop" onClick={() => setShowNewRoom(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3 className="icon-chip"><IcoMessage size={16} /> Create Room</h3>
              <button className="modal-close" onClick={() => setShowNewRoom(false)}><IcoX size={15} /></button>
            </div>
            <form onSubmit={handleCreateRoom} className="modal-form">
              <input
                className="modal-input"
                placeholder="Room name (e.g. secret-team)"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                autoFocus
              />
              <label className="modal-chk">
                <input type="checkbox" checked={newRoomPrivate} onChange={(e) => setNewRoomPrivate(e.target.checked)} />
                <span className="icon-chip"><IcoLock size={13} /> Private / Personal Room (code + admin approval required)</span>
              </label>
              {newRoomPrivate && (
                <input
                  className="modal-input"
                  style={{ marginBottom: 0, textTransform: 'uppercase', letterSpacing: '0.1em' }}
                  placeholder="Optional custom join code (auto-generated if blank)"
                  value={newRoomJoinCode}
                  onChange={(e) => setNewRoomJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))}
                  maxLength={12}
                />
              )}
              <button type="submit" className="btn-primary-full">Create &amp; Join</button>
            </form>
          </div>
        </div>
      )}

      {/* Other User / Self Profile Viewer Modal */}
      {viewProfileData?.profile && (
        <div className="modal-backdrop" onClick={() => setViewProfileData(null)}>
          <div className="modal-card modal-wide profile-viewer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3 className="icon-chip"><IcoUser size={16} /> @{viewProfileData.profile.username}</h3>
              <button className="modal-close" onClick={() => setViewProfileData(null)}><IcoX size={15} /></button>
            </div>
            <div className="user-panel-top">
              <Avatar name={viewProfileData.profile.username} size={56} src={viewProfileData.profile.avatarUrl} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="modal-uname">{viewProfileData.profile.name || viewProfileData.profile.username}</div>
                <div className={`modal-status ${viewProfileData.profile.online ? 'on' : ''}`}>
                  {viewProfileData.profile.online ? 'Online' : 'Offline'} · {viewProfileData.profile.statusText || 'Available'}
                </div>
                <div className="profile-meta-chips">
                  {viewProfileData.profile.gender && <span className="p-chip">{viewProfileData.profile.gender}</span>}
                  <button
                    type="button"
                    className="p-chip icon-chip"
                    style={{ cursor: 'pointer', borderColor: 'rgba(45, 212, 191, 0.35)', color: '#2dd4bf' }}
                    onClick={() =>
                      setFriendsModalTarget({
                        username: viewProfileData.profile.username,
                        name: viewProfileData.profile.name || viewProfileData.profile.username,
                        isSelf: Boolean(viewProfileData.profile.isSelf),
                      })
                    }
                    title="View friends list"
                  >
                    <IcoUsers size={11} /> {viewProfileData.profile.friendCount || 0} friends
                  </button>
                  <span className="p-chip icon-chip"><IcoCheck size={11} /> Verified</span>
                </div>
              </div>
            </div>
            {viewProfileData.profile.bio && <p className="profile-bio-text">{viewProfileData.profile.bio}</p>}
            <div className="profile-action-row">
              {viewProfileData.profile.isSelf ? (
                <button
                  className="btn-sm cyan icon-chip"
                  onClick={() => {
                    setViewProfileData(null);
                    goToTab('profile');
                  }}
                >
                  <IcoEdit size={13} /> Edit Profile
                </button>
              ) : viewProfileData.profile.isFriend ? (
                <>
                  <button
                    className="btn-sm cyan icon-chip"
                    onClick={() => {
                      const peer = viewProfileData.profile.username;
                      setViewProfileData(null);
                      setActiveGroup(null);
                      openDmWithFriend({ username: peer, publicKey: viewProfileData.profile.publicKey });
                    }}
                  >
                    <IcoMessage size={13} /> Message
                  </button>
                  <button className="btn-sm green icon-chip" onClick={() => { startCall(viewProfileData.profile.username, 'audio'); setViewProfileData(null); }}>
                    <IcoPhone size={13} /> Audio Call
                  </button>
                  <button className="btn-sm cyan icon-chip" onClick={() => { startCall(viewProfileData.profile.username, 'video'); setViewProfileData(null); }}>
                    <IcoVideo size={13} /> Video Call
                  </button>
                  <button
                    className="btn-sm danger-outline"
                    onClick={async () => {
                      const peer = viewProfileData.profile.username;
                      if (!window.confirm(`Unfriend @${peer}? Your chat history will stay safe.`)) return;
                      try {
                        await handleUnfriend(peer);
                      } catch (err) {
                        showToast(err.message);
                      }
                    }}
                  >
                    Unfriend
                  </button>
                </>
              ) : viewProfileData.profile.requestedMe ? (
                <button className="btn-sm green icon-chip" onClick={() => acceptFriendRequest(viewProfileData.profile.username)}>
                  <IcoCheck size={13} /> Accept Request
                </button>
              ) : viewProfileData.profile.requestedByMe ? (
                <span className="badge-pending">Friend Request Pending</span>
              ) : (
                <button className="btn-sm cyan icon-chip" onClick={() => sendFriendRequest(viewProfileData.profile.username)}>
                  <IcoUserPlus size={13} /> Add Friend
                </button>
              )}
              {!viewProfileData.profile.isSelf && (
                <>
                  <button
                    type="button"
                    className="btn-sm danger-outline"
                    onClick={async () => {
                      const targetU = viewProfileData.profile.username;
                      const prevBlocked = Boolean(viewProfileData.profile.isBlocked);
                      const nextBlocked = !prevBlocked;
                      setViewProfileData((prev) => (prev ? { ...prev, profile: { ...prev.profile, isBlocked: nextBlocked } } : prev));
                      showToast(nextBlocked ? `Blocked @${targetU}` : `Unblocked @${targetU}`);
                      try {
                        const res = await apiFetch(`/api/auth/block/${encodeURIComponent(targetU)}`, { method: 'POST', token });
                        if (res.user && onUserUpdate) onUserUpdate(res.user);
                        setViewProfileData((prev) => (prev ? { ...prev, profile: { ...prev.profile, isBlocked: Boolean(res.blocked) } } : prev));
                      } catch (err) {
                        setViewProfileData((prev) => (prev ? { ...prev, profile: { ...prev.profile, isBlocked: prevBlocked } } : prev));
                        showToast(err.message);
                      }
                    }}
                  >
                    {viewProfileData.profile.isBlocked ? 'Unblock' : 'Block'}
                  </button>
                  <button
                    type="button"
                    className="btn-sm danger-outline"
                    onClick={() => {
                      const targetU = viewProfileData.profile.username;
                      setReportTarget({
                        targetType: 'user',
                        targetId: targetU,
                        targetUsername: targetU,
                        label: `@${targetU}`,
                        snapshot: (viewProfileData.profile.bio || '').slice(0, 180),
                      });
                    }}
                  >
                    Report
                  </button>
                </>
              )}
            </div>

            <div className="profile-posts-sec">
              <div className="sidebar-title icon-chip" style={{ marginBottom: 8 }}>
                <IcoStar size={12} /> Posts &amp; Highlights ({(viewProfileData.posts || []).length})
              </div>
              {viewProfileData.profile.isSelf && (
                <PostComposer
                  compact
                  token={token}
                  showToast={showToast}
                  placeholder="Post an update to your profile…"
                  onCreated={(post) => {
                    if (!post) return;
                    setViewProfileData((prev) => (prev ? {
                      ...prev,
                      posts: [post, ...(prev.posts || []).filter((x) => x.id !== post.id)],
                    } : prev));
                    setMyPosts((prev) => [post, ...prev.filter((x) => x.id !== post.id)]);
                  }}
                />
              )}
              {viewProfileData.profile.isPrivateLocked ? (
                <div className="ntf-empty" style={{ marginTop: 10 }}>
                  <IcoLock size={22} />
                  <p>This account is private</p>
                  <span>Add @{viewProfileData.profile.username} as a friend to see their posts.</span>
                </div>
              ) : (viewProfileData.posts || []).length === 0 ? (
                <p className="modal-empty">No posts yet.</p>
              ) : (
                <div className="profile-mini-posts">
                  {viewProfileData.posts.map((p) => (
                    <PostCard
                      key={p.id}
                      compact
                      post={p}
                      token={token}
                      currentUser={currentUser}
                      onUserUpdate={onUserUpdate}
                      onOpenProfile={openUserProfile}
                      showToast={showToast}
                      onUpdated={(updated) => {
                        setViewProfileData((prev) => (prev ? {
                          ...prev,
                          posts: (prev.posts || []).map((x) => (x.id === updated.id ? updated : x)),
                        } : prev));
                        setMyPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                      }}
                      onDeleted={(id) => {
                        setViewProfileData((prev) => (prev ? {
                          ...prev,
                          posts: (prev.posts || []).filter((x) => x.id !== id),
                        } : prev));
                        setMyPosts((prev) => prev.filter((x) => x.id !== id));
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* App Shell: Desktop left rail + Content stack (Header + Slides/Chat + Mobile Bottom Nav) */}
      <div className="app-shell">
        {/* Desktop Left Vertical Rail */}
        <nav className="nav-rail" aria-label="Primary navigation">
          <div className="nav-rail-brand" onClick={() => goToTab('home')} title="KRCC">
            <KrccLogo size={40} />
          </div>

          <div className="nav-rail-items">
            <button
              type="button"
              className={`rail-btn ${mainTab === 'home' ? 'active' : ''}`}
              onClick={() => goToTab('home')}
              title="Home Feed"
            >
              <IcoHome size={20} filled={mainTab === 'home'} />
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`rail-btn ${mainTab === 'messages' ? 'active' : ''}`}
              onClick={() => goToTab('messages')}
              title="Messages & Calls"
            >
              <IcoMessage size={20} />
              {totalUnreadDms > 0 && <span className="nav-badge">{totalUnreadDms > 9 ? '9+' : totalUnreadDms}</span>}
              <span>Msgs</span>
            </button>
            <button
              type="button"
              className={`rail-btn ${mainTab === 'rooms' ? 'active' : ''}`}
              onClick={() => goToTab('rooms')}
              title="Chatrooms"
            >
              <IcoHash size={20} />
              <span>Rooms</span>
            </button>
            <button
              type="button"
              className={`rail-btn ${mainTab === 'search' ? 'active' : ''}`}
              onClick={() => goToTab('search')}
              title="Search Users"
            >
              <IcoSearch size={20} />
              <span>Search</span>
            </button>
            <button
              type="button"
              className={`rail-btn ${mainTab === 'profile' ? 'active' : ''}`}
              onClick={() => goToTab('profile')}
              title="Profile & Settings"
            >
              {profileAvatar ? (
                <img src={profileAvatar} alt={username} className={`rail-avatar ${mainTab === 'profile' ? 'active' : ''}`} />
              ) : (
                <IcoUser size={20} />
              )}
              <span>Profile</span>
            </button>
          </div>

          <div className="nav-rail-bottom">
            <button
              type="button"
              className={`rail-btn ${showSessions ? 'active' : ''}`}
              onClick={() => setShowSessions(true)}
              title="Scheduled Calls & Paid 1:1 Sessions"
            >
              <IcoVideo size={19} />
            </button>
            <button
              type="button"
              className="rail-btn rail-cmdk-btn"
              onClick={() => setShowCmdK(true)}
              title="Quick Command Palette (Ctrl+K / ⌘K)"
            >
              <span className="rail-cmdk-key">⌘K</span>
            </button>
            <button
              type="button"
              className={`rail-btn ${showNotifications ? 'active' : ''}`}
              onClick={() => { setShowNotifications(true); fetchNotifications(); }}
              title="Notifications"
            >
              <IcoBell size={19} />
              {totalNotifBadge > 0 && <span className="nav-badge">{totalNotifBadge > 9 ? '9+' : totalNotifBadge}</span>}
            </button>
            {currentUser.role === 'admin' && (
              <button type="button" className="rail-btn admin" onClick={onOpenAdmin} title="Admin Panel">
                <IcoShield size={19} />
              </button>
            )}
            <button type="button" className="rail-btn danger" onClick={onLogout} title="Logout">
              <IcoLogOut size={18} />
            </button>
          </div>
        </nav>

        {/* Right Content Column */}
        <div
          className={`app-main-col ${inConversation ? 'in-conv' : ''}`}
          onTouchStart={handleSwipeStart}
          onTouchEnd={handleSwipeEnd}
        >
          {connStatus === 'reconnecting' && (
            <div className="conn-banner" role="status" aria-live="polite">
              <span className="conn-banner-dot" />
              <span>Connection interrupted — reconnecting automatically…</span>
            </div>
          )}

          {/* Contextual Top Header */}
          <header className="chat-header">
            <div className="chat-header-left">
              {inConversation ? (
                <>
                  <button
                    type="button"
                    className="icon-btn mobile-back-btn"
                    onClick={() => { setInConversation(false); setShowFilterBar(false); }}
                    title="Back"
                  >
                    <IcoArrowLeft size={18} />
                  </button>
                  <div className="room-info">
                    {activeChat.type === 'dm' ? (
                      <>
                        <button
                          type="button"
                          className="e2ee-pill icon-chip e2ee-pill-btn"
                          onClick={openSafetyNumber}
                          title="Verify SHA-256 safety number & encryption details"
                        >
                          <IcoLock size={11} />
                          <span className="e2ee-pill-text">Encrypted</span>
                        </button>
                        <span className="room-name" style={{ cursor: 'pointer' }} onClick={() => openUserProfile(activeChat.peer)}>
                          @{activeChat.peer}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="room-hash"><IcoHash size={14} /></span>
                        <span className="room-name">{room}</span>
                        {isPrivateRoom && <span className="e2ee-pill icon-chip"><IcoLock size={11} /><span className="e2ee-pill-text">Encrypted</span></span>}
                        {roomsList.find((r) => r.name === room)?.isAnnouncement && (
                          <span className="e2ee-pill icon-chip"><IcoBell size={11} /><span className="e2ee-pill-text">Announcements</span></span>
                        )}
                        {disappearingSec > 0 && (
                          <span className="e2ee-pill icon-chip" title="Disappearing messages active">
                            ⏱ <span className="e2ee-pill-text">{disappearingSec >= 86400 ? `${Math.round(disappearingSec / 86400)}d` : disappearingSec >= 3600 ? `${Math.round(disappearingSec / 3600)}h` : `${Math.round(disappearingSec / 60)}m`}</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : mainTab === 'home' ? (
                <div key="hdr-home" className="room-info">
                  <KrccLogo size={26} />
                  <span className="ig-wordmark">KRCC</span>
                  <span className="ig-wordmark-sub">Feed</span>
                </div>
              ) : mainTab === 'messages' ? (
                <div key="hdr-messages" className="room-info">
                  <span className="room-name">Messages</span>
                </div>
              ) : mainTab === 'rooms' ? (
                <div key="hdr-rooms" className="room-info">
                  <span className="room-name">Chatrooms</span>
                </div>
              ) : mainTab === 'search' ? (
                <div key="hdr-search" className="room-info">
                  <span className="room-name">Search</span>
                </div>
              ) : (
                <div key="hdr-profile" className="room-info">
                  <span className="room-name">@{username}</span>
                </div>
              )}
            </div>

            <div className="chat-header-right">
              {inConversation ? (
                <>
                  <button
                    className={`hdr-filter-btn hdr-desktop-only icon-chip ${showFilterBar ? 'active' : ''}`}
                    onClick={() => setShowFilterBar((v) => !v)}
                    title="Search & Filter Messages"
                  >
                    <IcoSearch size={13} /> Filter
                  </button>
                  <button
                    className={`hdr-filter-btn hdr-desktop-only icon-chip ${showThemeModal ? 'active' : ''}`}
                    onClick={() => setShowThemeModal(true)}
                    title="Chat Theme & Wallpaper"
                  >
                    <IcoImage size={13} /> Theme
                  </button>
                  <button
                    className={`hdr-filter-btn hdr-desktop-only icon-chip ${showInfoDrawer ? 'active' : ''}`}
                    onClick={() => setShowInfoDrawer(true)}
                    title="Media, Files, Starred & Chat Info"
                  >
                    <IcoInfo size={13} /> Details
                  </button>
                  {activeChat.type === 'room' && (
                    <span className="online-badge hdr-desktop-only"><span className="online-dot" />{roomUsers.length}</span>
                  )}
                  <button
                    className="hdr-call-btn voice"
                    onClick={handleVoiceCall}
                    title="Friends-only Voice call"
                  >
                    <IcoPhone size={15} />
                  </button>
                  <button
                    className="hdr-call-btn video"
                    onClick={handleVideoCall}
                    title="Friends-only Video call"
                  >
                    <IcoVideo size={15} />
                  </button>
                  <div className="hdr-mobile-more-wrap" ref={moreMenuRef}>
                    <button
                      className="icon-btn"
                      onClick={() => setShowMoreMenu((v) => !v)}
                      title="More options"
                    >
                      <IcoMoreVertical size={18} />
                    </button>
                    {showMoreMenu && (
                      <div className="hdr-more-menu">
                        {activeChat.type === 'dm' && (
                          <button
                            className="hdr-more-item icon-chip"
                            onClick={() => { setShowMoreMenu(false); openUserProfile(activeChat.peer); }}
                          >
                            <IcoUser size={14} /> View Profile
                          </button>
                        )}
                        <button
                          className="hdr-more-item icon-chip"
                          onClick={() => { setShowMoreMenu(false); setShowInfoDrawer(true); }}
                        >
                          <IcoInfo size={14} /> Media, Starred &amp; Details
                        </button>
                        {activeChat.type === 'dm' && (
                          <button
                            className="hdr-more-item icon-chip"
                            onClick={() => { setShowMoreMenu(false); openSafetyNumber(); }}
                          >
                            <IcoShield size={14} /> Verify Safety Number
                          </button>
                        )}
                        <button
                          className={`hdr-more-item icon-chip ${showFilterBar ? 'active' : ''}`}
                          onClick={() => { setShowMoreMenu(false); setShowFilterBar((v) => !v); }}
                        >
                          <IcoSearch size={14} /> Search &amp; Filter
                        </button>
                        <button
                          className="hdr-more-item icon-chip"
                          onClick={() => { setShowMoreMenu(false); setShowThemeModal(true); }}
                        >
                          <IcoImage size={14} /> Chat Theme &amp; Wallpaper
                        </button>
                        <button
                          className="hdr-more-item icon-chip"
                          onClick={() => { setShowMoreMenu(false); setInConversation(false); setMainTab('messages'); setMsgFolder('calls'); fetchCallLogs(); }}
                        >
                          <IcoPhone size={14} /> Call History
                        </button>
                        <button
                          className="hdr-more-item icon-chip"
                          onClick={() => { setShowMoreMenu(false); setShowSessions(true); }}
                        >
                          <IcoVideo size={14} /> Scheduled Calls &amp; Sessions
                        </button>
                        {currentUser.role === 'admin' && (
                          <button
                            className="hdr-more-item admin icon-chip"
                            onClick={() => { setShowMoreMenu(false); onOpenAdmin(); }}
                          >
                            <IcoShield size={14} /> Admin Panel
                          </button>
                        )}
                        <div className="hdr-more-sep" />
                        <button
                          className="hdr-more-item danger icon-chip"
                          onClick={() => { setShowMoreMenu(false); onLogout(); }}
                        >
                          <IcoLogOut size={14} /> Logout
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {mainTab === 'rooms' && (
                    <button
                      type="button"
                      className="hdr-filter-btn icon-chip"
                      onClick={() => setShowNewRoom(true)}
                      title="Create new room"
                    >
                      <IcoHash size={13} /> + New
                    </button>
                  )}
                  {mainTab === 'messages' && (
                    <button
                      type="button"
                      className="hdr-icon-action"
                      onClick={() => goToTab('search')}
                      title="Find friends"
                    >
                      <IcoUserPlus size={18} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="hdr-icon-action ntf-bell-btn"
                    onClick={() => { setShowNotifications(true); fetchNotifications(); }}
                    title="Notifications"
                  >
                    <IcoBell size={19} />
                    {totalNotifBadge > 0 && (
                      <span className="ntf-bell-dot">{totalNotifBadge > 9 ? '9+' : totalNotifBadge}</span>
                    )}
                  </button>
                  {currentUser.role === 'admin' && (
                    <button
                      type="button"
                      className="hdr-admin-btn hdr-desktop-only icon-chip"
                      onClick={onOpenAdmin}
                      title="Admin Panel"
                    >
                      <IcoShield size={13} /> Admin
                    </button>
                  )}
                </>
              )}
            </div>
          </header>

          {/* Message Filter Bar (only inside conversation) */}
          {showActiveConversation && showFilterBar && (
            <div className="filter-bar">
              <input
                className="filter-search-input"
                placeholder="Search messages, senders, filenames..."
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
              />
              <div className="filter-chip-row">
                {[
                  ['all', 'All'],
                  ['text', 'Text'],
                  ['image', 'Images'],
                  ['file', 'Files'],
                  ['voice', 'Voice'],
                  ['encrypted', 'Encrypted'],
                  ['starred', 'Starred'],
                ].map(([k, lbl]) => (
                  <button
                    key={k}
                    className={`f-chip icon-chip ${msgTypeFilter === k ? 'active' : ''}`}
                    onClick={() => setMsgTypeFilter(k)}
                  >
                    {k === 'encrypted' && <IcoLock size={11} />}
                    {k === 'starred' && <IcoStar size={11} />}
                    {lbl}
                  </button>
                ))}
                <button
                  className={`f-chip icon-chip ${safeFilterOn ? 'active-green' : ''}`}
                  onClick={() => setSafeFilterOn((v) => !v)}
                  title="Toggle profanity/blocked-word masking"
                >
                  <IcoShield size={11} /> Safe Filter: {safeFilterOn ? 'ON' : 'OFF'}
                </button>
                {(msgSearch || msgTypeFilter !== 'all') && (
                  <button className="f-chip" onClick={() => { setMsgSearch(''); setMsgTypeFilter('all'); }}>
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Body: Active Slide OR Split Sidebar+Conversation */}
          <div className="chat-body">
            {/* SLIDE 1: HOME (Posts & Highlights Feed) */}
            {mainTab === 'home' && !inConversation && (
              <PostsPanel
                key="pane-home"
                token={token}
                currentUser={currentUser}
                onUserUpdate={onUserUpdate}
                onOpenProfile={openUserProfile}
                showToast={showToast}
              />
            )}

            {/* SLIDE 4: SEARCH (with Persistent Search History) */}
            {mainTab === 'search' && !inConversation && (
              <SearchPage
                key="pane-search"
                token={token}
                onOpenProfile={openUserProfile}
                onSendRequest={sendFriendRequest}
                onAcceptRequest={acceptFriendRequest}
                showToast={showToast}
              />
            )}

            {/* SLIDE 5: PROFILE (Posts + Account Settings) */}
            {mainTab === 'profile' && !inConversation && (
              <ProfilePage
                key="pane-profile"
                token={token}
                currentUser={currentUser}
                onUserUpdate={onUserUpdate}
                friends={friends}
                onSendFriendRequest={sendFriendRequest}
                profileName={profileName}
                setProfileName={setProfileName}
                profileBio={profileBio}
                setProfileBio={setProfileBio}
                profileStatus={profileStatus}
                setProfileStatus={setProfileStatus}
                profileGender={profileGender}
                setProfileGender={setProfileGender}
                profileDob={profileDob}
                setProfileDob={setProfileDob}
                profileAvatar={profileAvatar}
                handleAvatarChange={handleAvatarChange}
                keyBundle={keyBundle}
                myPosts={myPosts}
                setMyPosts={setMyPosts}
                loadingMyPosts={loadingMyPosts}
                curPass={curPass}
                setCurPass={setCurPass}
                newPass={newPass}
                setNewPass={setNewPass}
                confirmNewPass={confirmNewPass}
                setConfirmNewPass={setConfirmNewPass}
                passErr={passErr}
                setPassErr={setPassErr}
                passMsg={passMsg}
                setPassMsg={setPassMsg}
                savingPass={savingPass}
                handleChangePassword={handleChangePassword}
                sessions={sessions}
                loadingSessions={loadingSessions}
                loadSessions={loadSessions}
                handleRevokeSession={handleRevokeSession}
                handleRevokeOtherSessions={handleRevokeOtherSessions}
                emailPrefs={emailPrefs}
                savingPrefs={savingPrefs}
                handleSaveEmailPrefs={handleSaveEmailPrefs}
                onOpenProfile={openUserProfile}
                onMessageFriend={(uname) => {
                  const f = friends.find((x) => x.username === uname);
                  setActiveGroup(null);
                  openDmWithFriend({ username: uname, publicKey: f?.publicKey });
                }}
                onOpenAdmin={onOpenAdmin}
                onOpenLegal={setLegalTab}
                onLogout={onLogout}
                showToast={showToast}
              />
            )}

            {/* SLIDE 2: MESSAGES (Chats + Calls folders) */}
            {mainTab === 'messages' && (
              <aside key="pane-messages" className={`list-pane ${inConversation ? 'hide-on-mobile' : ''}`}>
                <div className="folder-tabs">
                  <button
                    type="button"
                    className={`folder-tab icon-chip ${msgFolder === 'chats' ? 'active' : ''}`}
                    onClick={() => { setMsgFolder('chats'); fetchDmThreads(); }}
                  >
                    <IcoMessage size={14} />
                    <span>Chats</span>
                    {totalUnreadDms > 0 && <span className="s-badge">{totalUnreadDms}</span>}
                  </button>
                  <button
                    type="button"
                    className={`folder-tab icon-chip ${msgFolder === 'calls' ? 'active' : ''}`}
                    onClick={() => { setMsgFolder('calls'); fetchCallLogs(); }}
                  >
                    <IcoPhone size={14} />
                    <span>Calls</span>
                  </button>
                  <button
                    type="button"
                    className={`folder-tab icon-chip ${msgFolder === 'capsules' ? 'active' : ''}`}
                    onClick={() => setMsgFolder('capsules')}
                  >
                    <IcoLock size={14} />
                    <span>Capsules</span>
                    {pendingCapsules > 0 && <span className="s-badge">{pendingCapsules}</span>}
                  </button>
                </div>

                {msgFolder === 'calls' ? (
                  <div className="calls-tab-wrap">
                    <button
                      type="button"
                      className="sessions-cta-btn"
                      onClick={() => setShowSessions(true)}
                    >
                      <span className="sessions-cta-ico"><IcoVideo size={16} /></span>
                      <span className="sessions-cta-txt">
                        <strong>Scheduled Calls &amp; Join Links</strong>
                        <small>Create link, enter code, or book paid 1:1 session</small>
                      </span>
                      <span className="sessions-cta-arrow">›</span>
                    </button>
                    <CallsHistoryTab
                      calls={callLogs}
                      myUsername={username}
                      friends={friends}
                      onCallBack={(target, type) => startCall(target, type)}
                      onDeleteOne={deleteOneCallLog}
                      onClearAll={clearCallHistory}
                      onOpenProfile={openUserProfile}
                      onOpenAddFriend={() => goToTab('search')}
                    />
                  </div>
                ) : msgFolder === 'capsules' ? (
                  <CapsulesPanel
                    token={token}
                    currentUser={currentUser}
                    friends={friends}
                    onPendingChange={setPendingCapsules}
                    showToast={showToast}
                  />
                ) : (
                  <div className="sidebar-scroll">
                    <div className="friend-filter-box" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="friend-search-inp"
                        style={{ flex: 1, minWidth: 0 }}
                        placeholder="Search chats..."
                        value={chatSearch}
                        onChange={(e) => setChatSearch(e.target.value)}
                      />
                      <button
                        type="button"
                        className="mini-add-btn"
                        style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                        onClick={() => setShowNewGroup(true)}
                        title="Create group chat"
                      >
                        + Group
                      </button>
                    </div>
                    {groups
                      .filter((g) => !chatSearch.trim() || g.name.toLowerCase().includes(chatSearch.trim().toLowerCase()))
                      .map((g) => (
                        <div
                          key={g.id}
                          className={`chat-thread-row ${activeGroup?.id === g.id ? 'active' : ''}`}
                          onClick={() => { setActiveGroup(g); setInConversation(true); }}
                        >
                          <div className="chat-thread-av">
                            <span
                              style={{
                                width: 40,
                                height: 40,
                                borderRadius: 12,
                                background: 'linear-gradient(135deg, #0f766e, #0e7490)',
                                color: '#f1f5f9',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <IcoUsers size={18} />
                            </span>
                          </div>
                          <div className="chat-thread-meta">
                            <div className="chat-thread-top">
                              <span className="chat-thread-name">{g.name}</span>
                              <span className="chat-thread-time">{(g.members || []).length} ppl</span>
                            </div>
                            <div className="chat-thread-preview">
                              {g.lastMessage ? `${g.lastSender === username ? 'You: ' : `${g.lastSender}: `}${g.lastMessage}` : 'Group chat created'}
                            </div>
                          </div>
                        </div>
                      ))}
                    {sortedChatThreads.map((t) => {
                      const isMine = t.lastSender === username;
                      let preview = 'Encrypted message';
                      if (t.lastDeletedForAll) preview = 'Message deleted';
                      else if (t.lastIsVoice) preview = 'Voice note';
                      else if (t.lastFileType && t.lastFileType.startsWith('image/')) preview = 'Photo';
                      else if (t.lastFileName) preview = t.lastFileName;
                      const previewText = t.lastDeletedForAll ? preview : `${isMine ? 'You: ' : ''}${preview}`;
                      return (
                        <div
                          key={t.peer}
                          className={`chat-thread-row ${activeChat.type === 'dm' && activeChat.peer === t.peer ? 'active' : ''}`}
                          onClick={() => openDmWithFriend({ username: t.peer, publicKey: t.publicKey })}
                        >
                          <div className="chat-thread-av">
                            <Avatar name={t.peer} size={40} src={t.avatarUrl} />
                            <span className={`chat-thread-dot ${t.online ? 'on' : ''}`} />
                          </div>
                          <div className="chat-thread-meta">
                            <div className="chat-thread-top">
                              <span className="chat-thread-name">{t.name || t.peer}</span>
                              <span className="chat-thread-time">{fmtThreadTime(t.lastTimestamp)}</span>
                            </div>
                            <div className="chat-thread-bottom">
                              <span className="chat-thread-preview icon-chip">
                                {!t.lastDeletedForAll && t.lastIsVoice && <IcoMic size={11} />}
                                {!t.lastDeletedForAll && t.lastFileType && t.lastFileType.startsWith('image/') && <IcoImage size={11} />}
                                {!t.lastDeletedForAll && t.lastFileName && !(t.lastFileType && t.lastFileType.startsWith('image/')) && !t.lastIsVoice && <IcoFile size={11} />}
                                {!t.lastDeletedForAll && !t.lastIsVoice && !t.lastFileName && <IcoLock size={10} />}
                                <span>{previewText}</span>
                              </span>
                              {t.unreadCount > 0 && <span className="unread-pill">{t.unreadCount}</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {friends.length > 0 && (
                      <div className="friends-mini-strip">
                        <div className="sidebar-title" style={{ margin: '10px 4px 6px' }}>Friends ({friends.length})</div>
                        {friends.map((f) => (
                          <div
                            key={`fm-${f.username}`}
                            className="friend-nav-item"
                            onClick={() => openUserProfile(f.username)}
                            title={`View @${f.username}'s profile`}
                          >
                            <div className="chat-thread-av">
                              <Avatar name={f.username} size={32} src={f.avatarUrl} />
                              <span className={`chat-thread-dot ${f.online ? 'on' : ''}`} />
                            </div>
                            <div className="friend-meta">
                              <span className="friend-uname">{f.name || f.username}</span>
                              <span className="friend-sub">@{f.username} · {f.online ? 'Online' : 'Offline'}</span>
                            </div>
                            <button
                              type="button"
                              className="friend-msg-icon-btn"
                              title={`Message @${f.username}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openDmWithFriend(f);
                              }}
                            >
                              <IcoMessage size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {sortedChatThreads.length === 0 && friends.length === 0 && (
                      <div className="sidebar-empty-box">
                        <p className="sidebar-empty">No conversations yet.</p>
                        <button className="btn-sm cyan icon-chip" onClick={() => goToTab('search')}>
                          <IcoSearch size={12} /> Find Friends
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </aside>
            )}

            {/* SLIDE 3: CHATROOMS */}
            {mainTab === 'rooms' && (
              <aside key="pane-rooms" className={`list-pane ${inConversation ? 'hide-on-mobile' : ''}`}>
                <div className="sidebar-scroll">
                  <div className="sidebar-title-row">
                    <span className="sidebar-title">All Rooms ({roomsList.length})</span>
                    <button className="mini-add-btn" onClick={() => setShowNewRoom(true)} title="New Room">+ New</button>
                  </div>

                  {/* Join hidden Private/Personal Room with Code */}
                  <form
                    onSubmit={handleJoinRoomByCode}
                    style={{ display: 'flex', gap: 6, marginBottom: 10 }}
                  >
                    <input
                      className="friend-search-inp"
                      style={{ flex: 1, minWidth: 0, textTransform: 'uppercase', letterSpacing: '0.08em' }}
                      placeholder="Enter private room code…"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))}
                      maxLength={12}
                    />
                    <button
                      type="submit"
                      className="mini-add-btn"
                      disabled={joinCodeBusy || !joinCodeInput.trim()}
                      style={{ flexShrink: 0 }}
                    >
                      {joinCodeBusy ? '…' : 'Join'}
                    </button>
                  </form>

                  {roomsList.map((r) => (
                    <div key={r.name} style={{ marginBottom: 6 }}>
                      <button
                        className={`room-nav-item room-card-item ${!activeGroup && activeChat.type === 'room' && room === r.name ? 'active' : ''}`}
                        onClick={() => { setActiveGroup(null); openRoomChat(r.name); }}
                        style={{ width: '100%' }}
                      >
                        <span className="room-card-ico">
                          {r.isPrivate ? <IcoLock size={15} /> : <IcoHash size={15} />}
                        </span>
                        <div className="room-card-meta">
                          <span className="room-card-name">{r.name}</span>
                          <span className="room-card-sub">
                            {r.isPrivate
                              ? (r.isRoomAdmin && r.joinCode ? `Code: ${r.joinCode}` : 'Private room')
                              : 'Public chatroom'}
                          </span>
                        </div>
                        {r.isRoomAdmin && r.joinCode && (
                          <span
                            role="button"
                            tabIndex={0}
                            className="mini-add-btn"
                            style={{ marginLeft: 'auto', fontSize: 10.5, padding: '2px 7px' }}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              navigator.clipboard?.writeText(r.joinCode).catch(() => {});
                              showToast(`Copied code ${r.joinCode}`);
                            }}
                          >
                            Copy
                          </span>
                        )}
                      </button>

                      {/* Pending Join Requests (Admin / Room Creator only) */}
                      {r.isRoomAdmin && Array.isArray(r.pendingMembers) && r.pendingMembers.length > 0 && (
                        <div style={{ margin: '4px 4px 8px', padding: '8px 10px', borderRadius: 10, background: 'rgba(251, 191, 36, 0.08)', border: '1px solid rgba(251, 191, 36, 0.28)' }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: '#fbbf24', marginBottom: 6 }}>
                            Join Requests ({r.pendingMembers.length})
                          </div>
                          {r.pendingMembers.map((pm) => (
                            <div key={pm.username} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 4 }}>
                              <span style={{ fontSize: 12, color: '#f1f3f6' }}>@{pm.username}</span>
                              <div style={{ display: 'flex', gap: 4 }}>
                                <button type="button" className="btn-sm green" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => handleApproveRoomReq(r.name, pm.username)}>
                                  Approve
                                </button>
                                <button type="button" className="btn-sm danger-outline" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => handleRejectRoomReq(r.name, pm.username)}>
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  <div className="sidebar-title" style={{ marginTop: 14 }}>Online in #{room} · {roomUsers.length}</div>
                  <div className="user-list">
                    {roomUsers.map((u) => {
                      const isFriend = friends.some((f) => f.username === u);
                      const isPending = outgoingReqs.includes(u);
                      return (
                        <div key={u} className="user-item">
                          <Avatar name={u} size={28} />
                          <span
                            className="user-name"
                            style={{ color: getColor(u), cursor: 'pointer' }}
                            onClick={() => openUserProfile(u)}
                            title="View profile"
                          >
                            {u}{u === username && <span className="you-badge"> you</span>}
                          </span>
                          {u !== username && !isFriend && !isPending && (
                            <button
                              className="quick-add-btn"
                              onClick={() => sendFriendRequest(u)}
                              title={`Add ${u} as friend`}
                            >
                              +
                            </button>
                          )}
                          <span className="user-sdot" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </aside>
            )}

            {/* EMPTY STATE (Desktop split view when no chat or room is selected) */}
            {!showActiveConversation && mainTab === 'messages' && !activeGroup && (
              <main key="pane-msgs-empty" className="msgs-empty-state hide-on-mobile">
                <div className="msgs-empty-icon"><IcoMessage size={30} /></div>
                <h3>Your Messages</h3>
                <p>Select a conversation or friend from the list to view encrypted messages, or start a new chat.</p>
                <div className="msgs-empty-actions">
                  <button type="button" className="btn-sm cyan icon-chip" onClick={() => goToTab('search')}>
                    <IcoSearch size={13} /> Find Friends
                  </button>
                  <button type="button" className="btn-sm icon-chip" onClick={() => setShowSessions(true)}>
                    <IcoVideo size={13} /> Scheduled Calls
                  </button>
                </div>
              </main>
            )}

            {!showActiveConversation && mainTab === 'rooms' && !activeGroup && (
              <main key="pane-rooms-empty" className="msgs-empty-state hide-on-mobile">
                <div className="msgs-empty-icon"><IcoHash size={30} /></div>
                <h3>Choose a Chatroom</h3>
                <p>Pick a public or private chatroom from the list on the left to join the conversation.</p>
                <div className="msgs-empty-actions">
                  <button type="button" className="btn-sm cyan icon-chip" onClick={() => setShowNewRoom(true)}>
                    <IcoHash size={13} /> Create Room
                  </button>
                </div>
              </main>
            )}

            {/* ACTIVE CONVERSATION PANE (Full-screen on mobile when inConversation; split view on desktop) */}
            {showActiveConversation && (
              <main
                key="pane-conversation"
                ref={messagesScrollRef}
                className={`chat-messages ${!inConversation ? 'hide-on-mobile' : ''}`}
                style={getChatBackgroundStyle(chatThemePrefs)}
                onScroll={handleMessagesScroll}
              >
                {isPrivateRoom && !activeRoomKey && activeChat.type === 'room' && (
                  <form className="private-room-lock-bar" onSubmit={unlockPrivateRoom}>
                    <span className="icon-chip"><IcoLock size={13} /> This room is End-to-End Encrypted. Enter passphrase to decrypt &amp; send:</span>
                    <input
                      type="password"
                      className="lock-pass-input"
                      placeholder="Room passphrase..."
                      value={roomPassInput}
                      onChange={(e) => setRoomPassInput(e.target.value)}
                    />
                    <button type="submit" className="btn-sm cyan">Unlock</button>
                  </form>
                )}

                {activeChat.type === 'dm' && (
                  <div className="e2ee-banner icon-chip">
                    <IcoLock size={13} />
                    <span>Messages, files &amp; voice notes with <strong>@{activeChat.peer}</strong> are client-side encrypted with key-vault sync for multi-device access. Call history stays in the <strong>Calls</strong> folder.</span>
                  </div>
                )}

                {pinnedMsgs.length > 0 && (
                  <div
                    className="pinned-bar"
                    onClick={() => jumpToMessage(pinnedMsgs[0].id)}
                    title="Click to jump to pinned message"
                  >
                    <IcoPin size={13} />
                    <span className="pinned-bar-text">
                      <strong>@{pinnedMsgs[0].sender}:</strong>{' '}
                      {pinnedMsgs[0].text || pinnedMsgs[0].fileName || 'Pinned message'}
                      {pinnedMsgs.length > 1 ? ` (+${pinnedMsgs.length - 1} more)` : ''}
                    </span>
                    <button
                      className="pinned-bar-close"
                      title="Unpin"
                      onClick={(e) => { e.stopPropagation(); handleMessageAction('unpin', pinnedMsgs[0]); }}
                    >
                      <IcoX size={13} />
                    </button>
                  </div>
                )}

                <div className="messages-inner">
                  {activeChat.type === 'dm' && hasMoreDms[activeChat.peer] && (
                    <button className="load-older-btn icon-chip" onClick={() => loadOlderDms(activeChat.peer)}>
                      <IcoArrowUp size={12} /> Load older messages
                    </button>
                  )}
                  {visibleMessages.length === 0 && (
                    <div className="empty-state">
                      <div className="empty-icon">{activeChat.type === 'dm' ? <IcoLock size={28} /> : <IcoMessage size={28} />}</div>
                      <p>{msgSearch || msgTypeFilter !== 'all' ? 'No messages match your filter.' : 'No messages yet — say hello.'}</p>
                    </div>
                  )}
                  {visibleMessages.map((msg, i) => {
                    const isOwn = msg.sender === username;
                    const showAvatar = !isOwn && (i === 0 || visibleMessages[i - 1]?.sender !== msg.sender);
                    return (
                      <Message
                        key={msg.id || i}
                        msg={msg}
                        isOwn={isOwn}
                        showAvatar={showAvatar}
                        myUsername={username}
                        onPreviewImage={setPreviewImage}
                        onOpenViewOnce={setViewOnceItem}
                        onOpenMenu={(m, x, y) => setCtxMenu({ msg: m, x, y })}
                        onJumpToMsg={jumpToMessage}
                        selectMode={selectMode}
                        selected={selectedIds.includes(msg.id)}
                        onToggleSelect={toggleSelectMsg}
                        highlighted={flashMsgId === msg.id}
                        onReact={handleReactMessage}
                      />
                    );
                  })}
                  {typingOthers.length > 0 && (
                    <div className="typing-indicator">
                      <div className="typing-dots"><span /><span /><span /></div>
                      <span className="typing-label">
                        {typingOthers.length === 1 ? `${typingOthers[0]} is typing` : `${typingOthers.join(', ')} are typing`}…
                      </span>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>
                {showScrollBottom && (
                  <button
                    type="button"
                    className="scroll-bottom-btn"
                    title="Jump to latest message"
                    onClick={() => {
                      const el = messagesScrollRef.current;
                      if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                    }}
                  >
                    <IcoArrowDown size={16} />
                  </button>
                )}
              </main>
            )}
          </div>

          {/* Multi-select Action Bar */}
          {showActiveConversation && selectMode && (
            <div className={`select-bar ${!inConversation ? 'hide-on-mobile' : ''}`}>
              <span className="select-bar-count">{selectedIds.length} selected</span>
              <div className="select-bar-actions">
                <button
                  className="select-bar-btn"
                  disabled={!selectedMsgObjs.length}
                  onClick={async () => {
                    const txt = selectedMsgObjs.filter((m) => m.text).map((m) => `${m.sender}: ${m.text}`).join('\n');
                    if (!txt) return showToast('No text to copy.');
                    try { await navigator.clipboard.writeText(txt); showToast('Copied selected messages'); } catch {}
                  }}
                >
                  Copy
                </button>
                <button
                  className="select-bar-btn"
                  disabled={!selectedMsgObjs.length}
                  onClick={() => setForwardMsgs(selectedMsgObjs)}
                >
                  Forward
                </button>
                <button
                  className="select-bar-btn icon-chip"
                  disabled={!selectedMsgObjs.length}
                  onClick={() => {
                    selectedMsgObjs.forEach((m) => handleMessageAction('star', m));
                    setSelectMode(false);
                    setSelectedIds([]);
                  }}
                >
                  <IcoStar size={12} /> Star
                </button>
                <button
                  className="select-bar-btn danger"
                  disabled={!selectedMsgObjs.length}
                  onClick={() => setDeleteMsgs(selectedMsgObjs)}
                >
                  Delete
                </button>
                <button
                  className="select-bar-btn"
                  onClick={() => { setSelectMode(false); setSelectedIds([]); }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Composer Footer (shown only inside an active chat) */}
          {showActiveConversation && !selectMode && (
            activeChat.type === 'room' &&
            roomsList.find((r) => r.name === room)?.isAnnouncement &&
            currentUser.role !== 'admin' ? (
              <footer className={`chat-footer ${!inConversation ? 'hide-on-mobile' : ''}`}>
                <div className="announcement-readonly-bar icon-chip">
                  <IcoBell size={14} />
                  <span>Only admins can post in this announcement channel. You can still react to messages.</span>
                </div>
              </footer>
            ) : (
            <footer className={`chat-footer ${!inConversation ? 'hide-on-mobile' : ''}`}>
              {editingMsg && (
                <div className="compose-context-bar edit">
                  <div className="compose-context-meta">
                    <div className="compose-context-title icon-chip"><IcoEdit size={12} /> Editing message</div>
                    <div className="compose-context-text">{editingMsg.text}</div>
                  </div>
                  <button className="pinned-bar-close" onClick={() => { setEditingMsg(null); setInput(''); }}><IcoX size={13} /></button>
                </div>
              )}
              {!editingMsg && replyTo && (
                <div className="compose-context-bar">
                  <div className="compose-context-meta">
                    <div className="compose-context-title icon-chip"><IcoReply size={12} /> Replying to @{replyTo.sender}</div>
                    <div className="compose-context-text">{replyTo.snippet || (replyTo.fileName ? `Attachment: ${replyTo.fileName}` : 'Message')}</div>
                  </div>
                  <button className="pinned-bar-close" onClick={() => setReplyTo(null)}><IcoX size={13} /></button>
                </div>
              )}
              {showEmoji && (
                <div ref={emojiRef} className="emoji-picker-wrap">
                  <EmojiPicker onPick={(e) => { setInput((p) => p + e); inputRef.current?.focus(); }} />
                </div>
              )}
              {isRecording && (
                <div className="recording-bar">
                  <span className="rec-dot" /><span>Recording…</span>
                  <button className="rec-send icon-chip" onClick={stopRecording}><IcoCheck size={12} /> Send</button>
                </div>
              )}
              {viewOnceMode && (
                <div className="vo-compose-hint">
                  <span className="vo-compose-badge">1</span>
                  <span>View once enabled — your next message, photo, video, or voice note can only be opened once.</span>
                  <button type="button" className="pinned-bar-close" onClick={() => setViewOnceMode(false)} aria-label="Turn off view once">
                    <IcoX size={13} />
                  </button>
                </div>
              )}
              <div className="input-row">
                <div className="input-tools-left">
                  <button className={`tool-btn ${showEmoji ? 'active' : ''}`} onClick={() => setShowEmoji((v) => !v)} title="Emoji">
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
                  </button>
                  <button className="tool-btn" onClick={() => fileInputRef.current?.click()} title="Attach photo, video, or file">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                    <input ref={fileInputRef} type="file" accept="image/*,video/*,*/*" style={{ display: 'none' }} onChange={handleFileChange} />
                  </button>
                  <button
                    className={`tool-btn mic-btn ${isRecording ? 'recording' : ''}`}
                    onMouseDown={startRecording} onMouseUp={stopRecording}
                    onTouchStart={startRecording} onTouchEnd={stopRecording}
                    title="Hold to record voice message"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
                  </button>
                  <button
                    type="button"
                    className={`tool-btn vo-toggle-btn ${viewOnceMode ? 'active' : ''}`}
                    onClick={() => {
                      setViewOnceMode((prev) => {
                        const next = !prev;
                        showToast(next ? 'View once turned on for your next send' : 'View once turned off');
                        return next;
                      });
                    }}
                    title={viewOnceMode ? 'View once enabled (tap to disable)' : 'Send as view once'}
                    aria-pressed={viewOnceMode}
                    aria-label="Toggle view once"
                  >
                    <span className="vo-toggle-circle">1</span>
                  </button>
                </div>
                <div className="input-wrap">
                  <textarea
                    ref={inputRef}
                    className="chat-input"
                    placeholder={
                      activeChat.type === 'dm'
                        ? `Message @${activeChat.peer}`
                        : isPrivateRoom
                          ? `Encrypted message #${room}`
                          : `Message #${room}`
                    }
                    value={input}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    rows={1}
                  />
                </div>
                <button className={`send-btn ${input.trim() ? 'active' : ''}`} onClick={() => sendMessage()} disabled={!input.trim()}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                </button>
              </div>
            </footer>
            )
          )}

          {/* Instagram-style Mobile Bottom Navigation Bar (hidden while typing inside an active chat) */}
          {!inConversation && (
            <nav className="bottom-nav" aria-label="Bottom navigation">
              <button
                type="button"
                className={`bnav-btn ${mainTab === 'home' ? 'active' : ''}`}
                onClick={() => goToTab('home')}
                aria-label="Home"
              >
                <IcoHome size={22} filled={mainTab === 'home'} />
              </button>
              <button
                type="button"
                className={`bnav-btn ${mainTab === 'messages' ? 'active' : ''}`}
                onClick={() => goToTab('messages')}
                aria-label="Messages"
              >
                <span className="bnav-ico-wrap">
                  <IcoMessage size={22} />
                  {totalUnreadDms > 0 && <span className="bnav-badge">{totalUnreadDms > 9 ? '9+' : totalUnreadDms}</span>}
                </span>
              </button>
              <button
                type="button"
                className={`bnav-btn ${mainTab === 'rooms' ? 'active' : ''}`}
                onClick={() => goToTab('rooms')}
                aria-label="Chatrooms"
              >
                <IcoHash size={22} />
              </button>
              <button
                type="button"
                className={`bnav-btn ${mainTab === 'search' ? 'active' : ''}`}
                onClick={() => goToTab('search')}
                aria-label="Search"
              >
                <IcoSearch size={22} />
              </button>
              <button
                type="button"
                className={`bnav-btn ${mainTab === 'profile' ? 'active' : ''}`}
                onClick={() => goToTab('profile')}
                aria-label="Profile"
              >
                <span className="bnav-ico-wrap">
                  {profileAvatar ? (
                    <img src={profileAvatar} alt={username} className={`bnav-avatar ${mainTab === 'profile' ? 'active' : ''}`} />
                  ) : (
                    <IcoUser size={22} />
                  )}
                  {totalNotifBadge > 0 && <span className="bnav-dot" />}
                </span>
              </button>
            </nav>
          )}
        </div>
      </div>

      {activeGroup && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: '#0e1014', display: 'flex', flexDirection: 'column' }}>
          <GroupChatView
            group={activeGroup}
            token={token}
            currentUser={currentUser}
            friends={friends}
            onBack={() => { setActiveGroup(null); setInConversation(false); }}
            onOpenProfile={(uname) => openUserProfile(uname)}
            onGroupUpdated={(g) => {
              setActiveGroup(g);
              setGroups((prev) => prev.map((x) => (x.id === g.id ? g : x)));
            }}
            onGroupLeft={(gid) => {
              setActiveGroup(null);
              setInConversation(false);
              setGroups((prev) => prev.filter((x) => x.id !== gid));
            }}
            showToast={showToast}
          />
        </div>
      )}

      {friendsModalTarget && (
        <FriendsListModal
          targetUsername={friendsModalTarget.username}
          targetName={friendsModalTarget.name}
          token={token}
          isSelf={Boolean(friendsModalTarget.isSelf)}
          onClose={() => setFriendsModalTarget(null)}
          onOpenProfile={(uname) => openUserProfile(uname)}
          onMessage={(uname) => {
            const f = friends.find((x) => x.username === uname);
            setActiveGroup(null);
            openDmWithFriend({ username: uname, publicKey: f?.publicKey });
          }}
          onUnfriend={handleUnfriend}
          showToast={showToast}
        />
      )}

      {showNewGroup && (
        <CreateGroupModal
          token={token}
          friends={friends}
          onClose={() => setShowNewGroup(false)}
          onCreated={(grp) => {
            setGroups((prev) => [grp, ...prev.filter((x) => x.id !== grp.id)]);
            setActiveGroup(grp);
            setInConversation(true);
          }}
          showToast={showToast}
        />
      )}
    </div>
  );
}
