import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { deriveSharedKey, deriveRoomKey, encryptText, decryptText, getLocalPrivateKeys } from './crypto';
import PostsPanel from './PostsPanel';
import { PostComposer, PostCard } from './PostCard';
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
  IcoKey,
  IcoLaptop,
  IcoBell,
  IcoRefresh,
  IcoDownload,
  IcoX,
  IcoCheck,
  IcoHash,
  IcoMenu,
  IcoMoreVertical,
  IcoArrowDown,
  IcoArrowUp,
  IcoUserPlus,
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
  onOpenMenu,
  onJumpToMsg,
  selectMode,
  selected,
  onToggleSelect,
  highlighted,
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
          {!selectMode && (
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
              {msg.file && !isImage && !isAudio && (
                <a className="msg-file" href={msg.file} download={msg.fileName} target="_blank" rel="noreferrer">
                  <div className="msg-file-icon"><IcoFile size={18} /></div>
                  <div className="msg-file-info">
                    <span className="msg-file-name">{msg.fileName}</span>
                    {msg.fileSize && <span className="msg-file-size">{fmtSize(msg.fileSize)}</span>}
                  </div>
                  <IcoDownload size={15} />
                </a>
              )}
              {msg.text && <span className="msg-text">{msg.text}</span>}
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
                title="End-to-End Encrypted (click to inspect ciphertext)"
              >
                <IcoLock size={10} /> E2EE
              </button>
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
  onSwitchRoom,
  onOpenAdmin,
  onLogout,
}) {
  const username = currentUser.username;

  // Active target: { type: 'room', name: room } OR { type: 'dm', peer: friendName }
  const [activeChat, setActiveChat] = useState({ type: 'room', name: room });
  const [roomsList, setRoomsList] = useState(initialRooms || []);
  const [blockedWords, setBlockedWords] = useState(initialBlockedWords || []);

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
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState('rooms'); // 'rooms' | 'chats' | 'friends' | 'calls'
  const [dmThreads, setDmThreads] = useState([]);
  const [chatSearch, setChatSearch] = useState('');
  const [myPosts, setMyPosts] = useState([]);
  const [loadingMyPosts, setLoadingMyPosts] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [toast, setToast] = useState('');

  // Filters
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [msgSearch, setMsgSearch] = useState('');
  const [msgTypeFilter, setMsgTypeFilter] = useState('all'); // all | text | image | file | voice | encrypted
  const [safeFilterOn, setSafeFilterOn] = useState(true);
  const [friendSearch, setFriendSearch] = useState('');
  const [friendOnlineOnly, setFriendOnlineOnly] = useState(false);

  // Modals: Add Friend & Create Room
  const [showAddFriend, setShowAddFriend] = useState(false);
  const [userSearchQ, setUserSearchQ] = useState('');
  const [userSearchResults, setUserSearchResults] = useState([]);
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPrivate, setNewRoomPrivate] = useState(false);

  // User Panel & Profile Viewing
  const [showUserPanel, setShowUserPanel] = useState(false);
  const [userPanelTab, setUserPanelTab] = useState('profile'); // 'profile' | 'password' | 'sessions' | 'alerts'
  const [profileName, setProfileName] = useState(currentUser.name || currentUser.username);
  const [profileBio, setProfileBio] = useState(currentUser.bio || '');
  const [profileStatus, setProfileStatus] = useState(currentUser.statusText || 'Available');
  const [profileGender, setProfileGender] = useState(currentUser.gender || 'Prefer not to say');
  const [profileDob, setProfileDob] = useState(currentUser.dob || '');
  const [profileAvatar, setProfileAvatar] = useState(currentUser.avatarUrl || null);
  const [savingProfile, setSavingProfile] = useState(false);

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
  const avatarInputRef = useRef(null);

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
    isScreenSharing, toggleScreenShare, ringBlocked, enableRingSound,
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
            if (d.fileCiphertext && d.fileIv) {
              f = await decryptText(sharedKey, d.fileCiphertext, d.fileIv);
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
        plainText = '[Old encrypted message — different device key]';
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

  // Helper to decrypt a Private Room message if passkey is unlocked
  const decryptRoomItem = useCallback(async (m) => {
    if (!m.encrypted) return m;
    const rKey = roomPasskeys[m.room || room];
    if (!rKey) {
      return { ...m, text: '[Locked Private Room — enter passphrase above to decrypt]', file: null };
    }
    const text = m.ciphertext && m.iv ? (await decryptText(rKey, m.ciphertext, m.iv)) || '[Wrong passphrase]' : '';
    const file = m.fileCiphertext && m.fileIv ? await decryptText(rKey, m.fileCiphertext, m.fileIv) : null;
    return { ...m, text, file };
  }, [roomPasskeys, room]);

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
      socket.on('POSTS_UPDATE', () => {
        // Keep open profile modal & User Panel My Posts live with reactions/comments!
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
    ];
    return () => offs.forEach((o) => o());
  }, [room, username, token, decryptDmItem, decryptRoomItem, onSwitchRoom, showToast]);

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
  }, [fetchCallLogs, fetchDmThreads]);

  const clearCallHistory = async () => {
    try {
      await apiFetch('/api/calls', { method: 'DELETE', token });
      setCallLogs([]);
      showToast('Call history cleared — chats safe hain');
    } catch (err) {
      showToast(err.message);
    }
  };

  const deleteOneCallLog = async (callId) => {
    try {
      await apiFetch(`/api/calls/${encodeURIComponent(callId)}`, { method: 'DELETE', token });
      setCallLogs((prev) => prev.filter((c) => c.id !== callId));
    } catch {}
  };

  // Load full persistent DM history when opening a friend chat (survives unlimited logouts/logins!)
  const openDmWithFriend = async (friendObj) => {
    const peer = friendObj.username;
    setActiveChat({ type: 'dm', peer });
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
    setActiveChat({ type: 'room', name: roomName });
    setReplyTo(null);
    setEditingMsg(null);
    setSelectMode(false);
    setSelectedIds([]);
    if (roomName !== room) {
      setRoomMessages([]);
      onSwitchRoom(roomName);
    }
  };

  // Search users for Add Friend modal
  useEffect(() => {
    if (!showAddFriend) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/users/search?q=${encodeURIComponent(userSearchQ)}`, { token });
        if (active) setUserSearchResults(res.users || []);
      } catch {}
    })();
    return () => { active = false; };
  }, [showAddFriend, userSearchQ, token, friends, incomingReqs, outgoingReqs]);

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

  const handleMessageAction = async (action, msg) => {
    const { scope, target } = getScopeTarget();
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
        senderPubKey: keyBundle.publicKeyJwk,
        recipientPubKey: peerPubKey,
      });
      socket.send({ type: 'PRIVATE_TYPING', recipient: peer, isTyping: false });
    } else if (isPrivateRoom) {
      if (!activeRoomKey) return alert('Enter the room passphrase first to send encrypted messages.');
      const enc = await encryptText(activeRoomKey, text);
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv, replyTo: replyPayload, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, room, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv, replyTo: replyPayload });
      socket.send({ type: 'TYPING', isTyping: false });
    } else {
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, replyTo: replyPayload, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, text, room, replyTo: replyPayload });
      socket.send({ type: 'TYPING', isTyping: false });
    }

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
      const msgId = `dm-${Date.now()}-${Math.random()}`;
      const now = Date.now();
      const localMsg = {
        id: msgId, sender: username, recipient: peer, text: '',
        file: dataUrl, fileName, fileType, fileSize, isVoice,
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
        fileCiphertext: encFile.ciphertext, fileIv: encFile.iv,
        fileName, fileType, fileSize, isVoice,
        senderPubKey: keyBundle.publicKeyJwk, recipientPubKey: peerPubKey,
      });
    } else if (isPrivateRoom) {
      if (!activeRoomKey) return alert('Unlock private room first.');
      const encFile = await encryptText(activeRoomKey, dataUrl);
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text: '', file: dataUrl, fileName, fileType, fileSize, isVoice, encrypted: true, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, room, encrypted: true, fileCiphertext: encFile.ciphertext, fileIv: encFile.iv, fileName, fileType, fileSize, isVoice });
    } else {
      const msg = { sender: username, text: '', timestamp: Date.now(), id: `own-${Date.now()}`, file: dataUrl, fileName, fileType, fileSize, isVoice };
      setRoomMessages((p) => [...p, msg]);
      socket.send({ type: 'MESSAGE', file: dataUrl, fileName, fileType, fileSize, isVoice, room });
    }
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
        body: { name: newRoomName.trim(), isPrivate: newRoomPrivate },
      });
      setRoomsList(res.rooms || []);
      const created = newRoomName.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      setNewRoomName('');
      setNewRoomPrivate(false);
      setShowNewRoom(false);
      openRoomChat(created);
    } catch (err) {
      alert(err.message);
    }
  };

  const openUserProfile = async (targetUsername) => {
    if (!targetUsername) return;
    if (targetUsername === username) {
      setUserPanelTab('profile');
      setShowUserPanel(true);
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
    if (newPass.length < 6) return setPassErr('New password must be at least 6 characters.');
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
        return showToast('Audio/Video call sirf friends ke saath allowed hai! Pehle friend banayein.');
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
      return showToast('Audio/Video call sirf friends ke saath allowed hai! Room me abhi koi friend nahi hai.');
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

  const filteredFriends = friends.filter((f) => {
    if (friendOnlineOnly && !f.online) return false;
    if (friendSearch.trim()) {
      const q = friendSearch.trim().toLowerCase();
      return f.username.toLowerCase().includes(q) || (f.name || '').toLowerCase().includes(q);
    }
    return true;
  });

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

  return (
    <div className="chatroom">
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
        onAddParticipant={addParticipant}
        ringBlocked={ringBlocked}
        onEnableRingSound={enableRingSound}
      />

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

      {/* Add Friend Modal */}
      {showAddFriend && (
        <div className="modal-backdrop" onClick={() => setShowAddFriend(false)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3 className="icon-chip"><IcoUserPlus size={16} /> Find Users &amp; Add Friend</h3>
              <button className="modal-close" onClick={() => setShowAddFriend(false)}><IcoX size={15} /></button>
            </div>
            <input
              className="modal-input"
              placeholder="Search by full name, username, or Gmail..."
              value={userSearchQ}
              onChange={(e) => setUserSearchQ(e.target.value)}
              autoFocus
            />
            <div className="modal-list">
              {userSearchResults.map((u) => (
                <div key={u.username} className="modal-user-row">
                  <div style={{ cursor: 'pointer' }} onClick={() => { setShowAddFriend(false); openUserProfile(u.username); }}>
                    <Avatar name={u.username} size={34} src={u.avatarUrl} />
                  </div>
                  <div className="modal-user-info" style={{ cursor: 'pointer' }} onClick={() => { setShowAddFriend(false); openUserProfile(u.username); }}>
                    <span className="modal-uname">{u.name || u.username} <span className="muted-txt">@{u.username}</span></span>
                    <span className={`modal-status ${u.online ? 'on' : ''}`}>
                      {u.online ? 'Online' : 'Offline'}{u.bio ? ` · ${u.bio.slice(0, 32)}` : ''}
                    </span>
                  </div>
                  {u.isFriend ? (
                    <button
                      className="btn-sm green"
                      onClick={() => { setShowAddFriend(false); openUserProfile(u.username); }}
                    >
                      Profile
                    </button>
                  ) : u.requestedMe ? (
                    <button className="btn-sm green" onClick={() => socket.send({ type: 'FRIEND_ACCEPT', target: u.username })}>
                      Accept
                    </button>
                  ) : u.requestedByMe ? (
                    <span className="badge-pending">Requested</span>
                  ) : (
                    <button className="btn-sm cyan icon-chip" onClick={() => socket.send({ type: 'FRIEND_REQUEST', target: u.username })}>
                      <IcoUserPlus size={13} /> Add
                    </button>
                  )}
                </div>
              ))}
              {userSearchResults.length === 0 && <p className="modal-empty">No verified users found.</p>}
            </div>
          </div>
        </div>
      )}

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
                <span className="icon-chip"><IcoLock size={13} /> Make this a Private Encrypted Room (passphrase E2EE)</span>
              </label>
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
                  <span className="p-chip icon-chip"><IcoUsers size={11} /> {viewProfileData.profile.friendCount || 0} friends</span>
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
                    setUserPanelTab('profile');
                    setShowUserPanel(true);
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
                </>
              ) : viewProfileData.profile.requestedMe ? (
                <button className="btn-sm green icon-chip" onClick={() => { socket.send({ type: 'FRIEND_ACCEPT', target: viewProfileData.profile.username }); setViewProfileData(null); }}>
                  <IcoCheck size={13} /> Accept Request
                </button>
              ) : viewProfileData.profile.requestedByMe ? (
                <span className="badge-pending">Friend Request Pending</span>
              ) : (
                <button className="btn-sm cyan icon-chip" onClick={() => { socket.send({ type: 'FRIEND_REQUEST', target: viewProfileData.profile.username }); showToast(`Request sent to ${viewProfileData.profile.username}`); }}>
                  <IcoUserPlus size={13} /> Add Friend
                </button>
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
              {(viewProfileData.posts || []).length === 0 ? (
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

      {/* User Panel Modal (Profile + Posts + Change Password + Sessions + Alerts) */}
      {showUserPanel && (
        <div className="modal-backdrop" onClick={() => setShowUserPanel(false)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3 className="icon-chip"><IcoUser size={16} /> User Panel</h3>
              <button className="modal-close" onClick={() => setShowUserPanel(false)}><IcoX size={15} /></button>
            </div>

            <div className="user-panel-tabs five-tabs">
              <button className={`s-tab ${userPanelTab === 'profile' ? 'active' : ''}`} onClick={() => setUserPanelTab('profile')}>
                <IcoUser size={12} /> Profile
              </button>
              <button className={`s-tab ${userPanelTab === 'posts' ? 'active' : ''}`} onClick={() => { setUserPanelTab('posts'); fetchMyPosts(); }}>
                <IcoStar size={12} /> Posts
              </button>
              <button className={`s-tab ${userPanelTab === 'password' ? 'active' : ''}`} onClick={() => { setUserPanelTab('password'); setPassErr(''); setPassMsg(''); }}>
                <IcoLock size={12} /> Password
              </button>
              <button className={`s-tab ${userPanelTab === 'sessions' ? 'active' : ''}`} onClick={() => { setUserPanelTab('sessions'); loadSessions(); }}>
                <IcoLaptop size={12} /> Sessions
              </button>
              <button className={`s-tab ${userPanelTab === 'alerts' ? 'active' : ''}`} onClick={() => setUserPanelTab('alerts')}>
                <IcoBell size={12} /> Alerts
              </button>
            </div>

            {userPanelTab === 'profile' && (
              <>
                <div className="user-panel-top">
                  <div style={{ position: 'relative', cursor: 'pointer' }} onClick={() => avatarInputRef.current?.click()} title="Click to change avatar">
                    <Avatar name={username} size={54} src={profileAvatar} />
                    <input ref={avatarInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleAvatarChange} />
                  </div>
                  <div>
                    <div className="modal-uname">{profileName || username} <span className="muted-txt">@{username}</span></div>
                    <div className="modal-status on">
                      {currentUser.emailVerified !== false ? 'Gmail Verified' : 'Unverified'} · {friends.length} Friends
                    </div>
                    <div style={{ fontSize: 11, color: '#949eb0', marginTop: 2 }}>{currentUser.email || ''}</div>
                  </div>
                </div>
                <div className="e2ee-key-box">
                  <span className="icon-chip"><IcoKey size={13} /> E2EE Identity Key:</span>
                  <code>{keyBundle?.publicKeyJwk?.x ? `${keyBundle.publicKeyJwk.x.slice(0, 18)}...` : 'Active'}</code>
                </div>
                <form
                  className="modal-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingProfile(true);
                    try {
                      await apiFetch('/api/auth/profile', {
                        method: 'PUT',
                        token,
                        body: {
                          name: profileName,
                          bio: profileBio,
                          statusText: profileStatus,
                          gender: profileGender,
                          dob: profileDob,
                          avatarUrl: profileAvatar,
                        },
                      });
                      showToast('Profile saved & email alert sent');
                      setShowUserPanel(false);
                    } catch (err) {
                      alert(err.message);
                    } finally {
                      setSavingProfile(false);
                    }
                  }}
                >
                  <div className="field-row-2">
                    <div>
                      <label className="field-label">Full Name</label>
                      <input className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileName} onChange={(e) => setProfileName(e.target.value)} maxLength={50} />
                    </div>
                    <div>
                      <label className="field-label">Status</label>
                      <input className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileStatus} onChange={(e) => setProfileStatus(e.target.value)} maxLength={40} />
                    </div>
                  </div>
                  <div className="field-row-2">
                    <div>
                      <label className="field-label">Date of Birth</label>
                      <input type="date" className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileDob} onChange={(e) => setProfileDob(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label">Gender</label>
                      <select className="modal-input" style={{ marginBottom: 0, marginTop: 4 }} value={profileGender} onChange={(e) => setProfileGender(e.target.value)}>
                        {['Male', 'Female', 'Other', 'Prefer not to say'].map((g) => (
                          <option key={g} value={g} style={{ background: '#111318', color: '#e8eaf0' }}>{g}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="field-label">Bio</label>
                    <textarea
                      className="modal-input"
                      style={{ marginBottom: 0, marginTop: 4, resize: 'vertical' }}
                      rows={2}
                      value={profileBio}
                      onChange={(e) => setProfileBio(e.target.value)}
                      placeholder="Write your bio..."
                      maxLength={300}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="submit" className="btn-primary-full" style={{ flex: 1 }} disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Profile'}
                    </button>
                    <button type="button" className="leave-btn" onClick={onLogout}>Logout</button>
                  </div>
                </form>
              </>
            )}

            {userPanelTab === 'posts' && (
              <div className="modal-form">
                <PostComposer
                  compact
                  token={token}
                  showToast={showToast}
                  placeholder="Share an update with your friends…"
                  onCreated={(post) => {
                    if (!post) return;
                    setMyPosts((prev) => [post, ...prev.filter((x) => x.id !== post.id)]);
                  }}
                />
                <div className="profile-mini-posts" style={{ maxHeight: 320 }}>
                  {loadingMyPosts ? (
                    <p className="modal-empty">Loading your posts…</p>
                  ) : myPosts.length === 0 ? (
                    <p className="modal-empty">You haven&apos;t posted anything yet.</p>
                  ) : (
                    myPosts.map((p) => (
                      <PostCard
                        key={p.id}
                        compact
                        post={p}
                        token={token}
                        currentUser={currentUser}
                        onOpenProfile={(u) => { setShowUserPanel(false); openUserProfile(u); }}
                        showToast={showToast}
                        onUpdated={(updated) => setMyPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
                        onDeleted={(id) => setMyPosts((prev) => prev.filter((x) => x.id !== id))}
                      />
                    ))
                  )}
                </div>
              </div>
            )}

            {userPanelTab === 'password' && (
              <form className="modal-form" onSubmit={handleChangePassword}>
                <p style={{ fontSize: 12, color: '#949eb0' }}>
                  Password change hone par aapke Gmail (<strong>{currentUser.email || ''}</strong>) par security alert + <strong>&quot;If not you, click here to reset&quot;</strong> link jayega aur baaki devices logout ho jayenge.
                </p>
                <label className="field-label">Current Password</label>
                <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="Current password" />
                <label className="field-label">New Password</label>
                <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Min 6 characters" />
                <label className="field-label">Re-enter New Password</label>
                <input type="password" className="modal-input" style={{ marginBottom: 0 }} value={confirmNewPass} onChange={(e) => setConfirmNewPass(e.target.value)} placeholder="Confirm new password" />
                {passErr && <p className="field-error">{passErr}</p>}
                {passMsg && <p className="field-info">{passMsg}</p>}
                <button type="submit" className="btn-primary-full" disabled={savingPass}>
                  {savingPass ? 'Updating...' : 'Update Password & Send Alert'}
                </button>
              </form>
            )}

            {userPanelTab === 'sessions' && (
              <div className="modal-form">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#949eb0' }}>Active logged-in devices ({sessions.length})</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="f-chip icon-chip" onClick={loadSessions}>
                      <IcoRefresh size={12} /> Refresh
                    </button>
                    {sessions.length > 1 && (
                      <button type="button" className="btn-sm warn-btn" onClick={handleRevokeOtherSessions}>
                        Logout All Others
                      </button>
                    )}
                  </div>
                </div>
                {loadingSessions ? (
                  <p className="modal-empty">Loading sessions...</p>
                ) : sessions.length === 0 ? (
                  <p className="modal-empty">No tracked sessions found.</p>
                ) : (
                  <div className="sessions-list">
                    {sessions.map((s) => (
                      <div key={s.sid} className={`session-row ${s.isCurrent ? 'current' : ''}`}>
                        <div className="session-meta">
                          <div className="session-device">
                            <IcoLaptop size={14} /> {s.device || 'Browser'}
                            {s.isCurrent && <span className="session-curr-badge">This Device</span>}
                          </div>
                          <div className="session-sub">
                            IP: {s.ip} · Active: {new Date(s.lastActiveAt).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="tbl-btn danger"
                          onClick={() => handleRevokeSession(s.sid)}
                        >
                          {s.isCurrent ? 'Logout' : 'Revoke'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {userPanelTab === 'alerts' && (
              <div className="modal-form">
                <p style={{ fontSize: 12, color: '#949eb0' }}>
                  Gmail alerts sent to: <strong>{currentUser.email || '—'}</strong>
                </p>
                <label className="alert-pref-row">
                  <input type="checkbox" checked disabled />
                  <div>
                    <strong>Security &amp; Password Alerts</strong>
                    <span>Password change + reset link, account bans/role updates (always ON)</span>
                  </div>
                </label>
                <label className="alert-pref-row">
                  <input
                    type="checkbox"
                    checked={emailPrefs.friends !== false}
                    disabled={savingPrefs}
                    onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, friends: e.target.checked })}
                  />
                  <div>
                    <strong>Friend Requests &amp; Accepts</strong>
                    <span>Email jab koi friend request bheje ya accept kare</span>
                  </div>
                </label>
                <label className="alert-pref-row">
                  <input
                    type="checkbox"
                    checked={emailPrefs.messages !== false}
                    disabled={savingPrefs}
                    onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, messages: e.target.checked })}
                  />
                  <div>
                    <strong>Private Encrypted Messages (DMs)</strong>
                    <span>Max 1 email per 5 min per sender (message content kabhi email me nahi jaata)</span>
                  </div>
                </label>
                <label className="alert-pref-row">
                  <input
                    type="checkbox"
                    checked={emailPrefs.profile !== false}
                    disabled={savingPrefs}
                    onChange={(e) => handleSaveEmailPrefs({ ...emailPrefs, profile: e.target.checked })}
                  />
                  <div>
                    <strong>Profile Updates</strong>
                    <span>Email jab aapka naam, bio, status, DOB, gender, ya avatar change ho</span>
                  </div>
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="chat-header">
        <div className="chat-header-left">
          <button className="icon-btn" onClick={() => setSidebarOpen((v) => !v)} title="Toggle sidebar">
            <IcoMenu size={17} />
          </button>
          <div className="room-info">
            {activeChat.type === 'posts' ? (
              <>
                <span className="e2ee-pill icon-chip"><IcoStar size={11} filled /><span className="e2ee-pill-text">Feed</span></span>
                <span className="room-name">Posts &amp; Highlights</span>
              </>
            ) : activeChat.type === 'dm' ? (
              <>
                <span className="e2ee-pill icon-chip"><IcoLock size={11} /><span className="e2ee-pill-text">E2EE Private</span></span>
                <span className="room-name" style={{ cursor: 'pointer' }} onClick={() => openUserProfile(activeChat.peer)}>
                  @{activeChat.peer}
                </span>
              </>
            ) : (
              <>
                <span className="room-hash"><IcoHash size={14} /></span>
                <span className="room-name">{room}</span>
                {isPrivateRoom && <span className="e2ee-pill icon-chip"><IcoLock size={11} /><span className="e2ee-pill-text">Encrypted</span></span>}
              </>
            )}
          </div>
        </div>

        <div className="chat-header-right">
          <button
            className={`hdr-filter-btn hdr-desktop-only icon-chip ${activeChat.type === 'posts' ? 'active' : ''}`}
            onClick={() => setActiveChat((prev) => (prev.type === 'posts' ? { type: 'room', name: room } : { type: 'posts' }))}
            title="Posts & Highlights"
          >
            <IcoStar size={13} /> Posts
          </button>
          <button
            className="hdr-filter-btn hdr-desktop-only icon-chip"
            onClick={() => setShowAddFriend(true)}
            title="Search & Find Users"
          >
            <IcoUsers size={13} /> Find
          </button>
          {activeChat.type !== 'posts' && (
            <button
              className={`hdr-filter-btn hdr-desktop-only icon-chip ${showFilterBar ? 'active' : ''}`}
              onClick={() => setShowFilterBar((v) => !v)}
              title="Search & Filter Messages"
            >
              <IcoSearch size={13} /> Filter
            </button>
          )}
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
          <button className="hdr-filter-btn hdr-desktop-only icon-chip" onClick={() => { setUserPanelTab('profile'); setShowUserPanel(true); }} title="User Panel & Profile">
            <IcoUser size={13} /> Profile
          </button>
          {currentUser.role === 'admin' && (
            <button className="hdr-admin-btn hdr-desktop-only icon-chip" onClick={onOpenAdmin} title="Open Admin Panel">
              <IcoShield size={13} /> Admin
            </button>
          )}
          <button className="leave-btn hdr-desktop-only" onClick={onLogout} title="Logout">Logout</button>

          {/* Mobile ⋮ overflow menu */}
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
                <button
                  className={`hdr-more-item icon-chip ${activeChat.type === 'posts' ? 'active' : ''}`}
                  onClick={() => { setShowMoreMenu(false); setActiveChat((prev) => (prev.type === 'posts' ? { type: 'room', name: room } : { type: 'posts' })); }}
                >
                  <IcoStar size={14} /> Posts &amp; Highlights
                </button>
                <button
                  className="hdr-more-item icon-chip"
                  onClick={() => { setShowMoreMenu(false); setShowAddFriend(true); }}
                >
                  <IcoUserPlus size={14} /> Find &amp; Add Friend
                </button>
                {activeChat.type !== 'posts' && (
                  <button
                    className={`hdr-more-item icon-chip ${showFilterBar ? 'active' : ''}`}
                    onClick={() => { setShowMoreMenu(false); setShowFilterBar((v) => !v); }}
                  >
                    <IcoSearch size={14} /> Search &amp; Filter
                  </button>
                )}
                <button
                  className="hdr-more-item icon-chip"
                  onClick={() => { setShowMoreMenu(false); setSidebarOpen(true); setSidebarTab('chats'); fetchDmThreads(); }}
                >
                  <IcoMessage size={14} /> Messages
                </button>
                <button
                  className="hdr-more-item icon-chip"
                  onClick={() => { setShowMoreMenu(false); setSidebarOpen(true); setSidebarTab('calls'); fetchCallLogs(); }}
                >
                  <IcoPhone size={14} /> Calls &amp; History
                </button>
                <button
                  className="hdr-more-item icon-chip"
                  onClick={() => { setShowMoreMenu(false); setUserPanelTab('profile'); setShowUserPanel(true); }}
                >
                  <IcoUser size={14} /> Profile &amp; Settings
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
        </div>
      </header>

      {/* Message Filter Bar */}
      {showFilterBar && (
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

      {/* Body */}
      <div className="chat-body">
        <aside className={`chat-sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
          <div className="sidebar-user-card clickable" onClick={() => { setUserPanelTab('profile'); setShowUserPanel(true); }} title="Open User Panel">
            <Avatar name={username} size={30} src={profileAvatar} />
            <div className="sidebar-user-meta">
              <span className="sidebar-uname">{username}</span>
              <span className="sidebar-urole icon-chip">
                {currentUser.role === 'admin' ? <><IcoShield size={10} /> Admin</> : profileStatus}
              </span>
            </div>
          </div>

          <div className="sidebar-tabs four-tabs">
            <button className={`s-tab ${sidebarTab === 'rooms' ? 'active' : ''}`} onClick={() => setSidebarTab('rooms')}>
              Rooms
            </button>
            <button className={`s-tab ${sidebarTab === 'chats' ? 'active' : ''}`} onClick={() => { setSidebarTab('chats'); fetchDmThreads(); }}>
              Chats {totalUnreadDms > 0 && <span className="s-badge">{totalUnreadDms}</span>}
            </button>
            <button className={`s-tab ${sidebarTab === 'friends' ? 'active' : ''}`} onClick={() => setSidebarTab('friends')}>
              Friends {incomingReqs.length > 0 && <span className="s-badge">{incomingReqs.length}</span>}
            </button>
            <button className={`s-tab ${sidebarTab === 'calls' ? 'active' : ''}`} onClick={() => { setSidebarTab('calls'); fetchCallLogs(); }}>
              Calls
            </button>
          </div>

          {sidebarTab === 'calls' ? (
            <CallsHistoryTab
              calls={callLogs}
              myUsername={username}
              friends={friends}
              onCallBack={(target, type) => startCall(target, type)}
              onDeleteOne={deleteOneCallLog}
              onClearAll={clearCallHistory}
              onOpenProfile={openUserProfile}
              onOpenAddFriend={() => setShowAddFriend(true)}
            />
          ) : sidebarTab === 'chats' ? (
            <div className="sidebar-scroll">
              <div className="sidebar-title-row">
                <span className="sidebar-title">Messages ({sortedChatThreads.length})</span>
                <button className="mini-add-btn" onClick={() => setSidebarTab('friends')} title="Message a friend">New</button>
              </div>
              <div className="friend-filter-box">
                <input
                  className="friend-search-inp"
                  placeholder="Search conversations..."
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                />
              </div>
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
                      <Avatar name={t.peer} size={34} src={t.avatarUrl} />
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
              {sortedChatThreads.length === 0 && (
                <div className="sidebar-empty-box">
                  <p className="sidebar-empty">No conversations yet.</p>
                  <button className="btn-sm cyan" onClick={() => setSidebarTab('friends')}>
                    Open Friends
                  </button>
                </div>
              )}
            </div>
          ) : sidebarTab === 'rooms' ? (
            <div className="sidebar-scroll">
              <div className="sidebar-title-row">
                <span className="sidebar-title">Channels</span>
                <button className="mini-add-btn" onClick={() => setShowNewRoom(true)} title="New Room">+</button>
              </div>
              {roomsList.map((r) => (
                <button
                  key={r.name}
                  className={`room-nav-item ${activeChat.type === 'room' && room === r.name ? 'active' : ''}`}
                  onClick={() => openRoomChat(r.name)}
                >
                  <span className="icon-chip">{r.isPrivate ? <IcoLock size={13} /> : <IcoHash size={13} />} {r.name}</span>
                </button>
              ))}

              <div className="sidebar-title" style={{ marginTop: 12 }}>Members · {roomUsers.length}</div>
              <div className="user-list">
                {roomUsers.map((u) => {
                  const isFriend = friends.some((f) => f.username === u);
                  const isPending = outgoingReqs.includes(u);
                  return (
                    <div key={u} className="user-item">
                      <Avatar name={u} size={26} />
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
                          onClick={() => socket.send({ type: 'FRIEND_REQUEST', target: u })}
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
          ) : (
            <div className="sidebar-scroll">
              <div className="sidebar-title-row">
                <span className="sidebar-title">Friends ({friends.length})</span>
                <button className="mini-add-btn" onClick={() => setShowAddFriend(true)} title="Add Friend">+ Add</button>
              </div>

              <div className="friend-filter-box">
                <input
                  className="friend-search-inp"
                  placeholder="Filter friends..."
                  value={friendSearch}
                  onChange={(e) => setFriendSearch(e.target.value)}
                />
                <button
                  className={`online-only-btn ${friendOnlineOnly ? 'active' : ''}`}
                  onClick={() => setFriendOnlineOnly((v) => !v)}
                  title="Show online friends only"
                >
                  ●
                </button>
              </div>

              {incomingReqs.length > 0 && (
                <div className="req-box">
                  <div className="sidebar-title">Requests ({incomingReqs.length})</div>
                  {incomingReqs.map((reqUser) => (
                    <div key={reqUser} className="req-item">
                      <span className="req-name" style={{ cursor: 'pointer' }} onClick={() => openUserProfile(reqUser)}>{reqUser}</span>
                      <div className="req-actions">
                        <button className="req-btn acc" onClick={() => socket.send({ type: 'FRIEND_ACCEPT', target: reqUser })} title="Accept"><IcoCheck size={12} strokeWidth={2.5} /></button>
                        <button className="req-btn rej" onClick={() => socket.send({ type: 'FRIEND_REJECT', target: reqUser })} title="Decline"><IcoX size={12} strokeWidth={2.5} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {filteredFriends.map((f) => (
                <div
                  key={f.username}
                  className="friend-nav-item"
                  onClick={() => openUserProfile(f.username)}
                  title={`View @${f.username}'s profile`}
                >
                  <div className="chat-thread-av">
                    <Avatar name={f.username} size={30} src={f.avatarUrl} />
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
              {filteredFriends.length === 0 && (
                <p className="sidebar-empty">No friends yet. Click &quot;+ Add&quot; to find users.</p>
              )}
            </div>
          )}
        </aside>

        {activeChat.type === 'posts' ? (
          <PostsPanel
            token={token}
            currentUser={currentUser}
            onOpenProfile={openUserProfile}
            showToast={showToast}
          />
        ) : (
        <main ref={messagesScrollRef} className="chat-messages" onScroll={handleMessagesScroll}>
          {isPrivateRoom && !activeRoomKey && (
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
              <span>Messages, files &amp; voice notes with <strong>@{activeChat.peer}</strong> are End-to-End Encrypted and permanently saved. Call history stays separate in <strong>Calls</strong>.</span>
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
                  onOpenMenu={(m, x, y) => setCtxMenu({ msg: m, x, y })}
                  onJumpToMsg={jumpToMessage}
                  selectMode={selectMode}
                  selected={selectedIds.includes(msg.id)}
                  onToggleSelect={toggleSelectMsg}
                  highlighted={flashMsgId === msg.id}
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
      {activeChat.type !== 'posts' && selectMode && (
        <div className="select-bar">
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

      {/* Footer (hidden on Posts feed & during multi-select) */}
      {activeChat.type !== 'posts' && !selectMode && (
      <footer className="chat-footer">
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
        <div className="input-row">
          <div className="input-tools-left">
            <button className={`tool-btn ${showEmoji ? 'active' : ''}`} onClick={() => setShowEmoji((v) => !v)} title="Emoji">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>
            </button>
            <button className="tool-btn" onClick={() => fileInputRef.current?.click()} title="Attach file">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              <input ref={fileInputRef} type="file" accept="*/*" style={{ display: 'none' }} onChange={handleFileChange} />
            </button>
            <button
              className={`tool-btn mic-btn ${isRecording ? 'recording' : ''}`}
              onMouseDown={startRecording} onMouseUp={stopRecording}
              onTouchStart={startRecording} onTouchEnd={stopRecording}
              title="Hold to record voice message"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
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
      )}
    </div>
  );
}
