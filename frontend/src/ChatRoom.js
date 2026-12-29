import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { deriveSharedKey, deriveRoomKey, encryptText, decryptText } from './crypto';
import PostsPanel from './PostsPanel';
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
const COLORS = ['#00d4ff','#ff6b6b','#ffd93d','#6bcb77','#c77dff','#ff9f43','#48dbfb','#ff6b81','#a8edea'];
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
// WebRTC Hook
// ─────────────────────────────────────────────
const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
  ],
  iceCandidatePoolSize: 10,
};

function useWebRTC(room) {
  const pc             = useRef(null);
  const localStream    = useRef(null);
  const pendingOffer   = useRef(null);
  const iceBuf         = useRef([]);
  const remoteSet      = useRef(false);
  const timerRef       = useRef(null);
  const targetRef      = useRef(null);

  const [callState,       setCallState]       = useState({ status:'idle' });
  const [localVideoStream,setLocalVideoStream] = useState(null);
  const [remoteStream,    setRemoteStream]     = useState(null);
  const [isMuted,         setIsMuted]          = useState(false);
  const [isCamOff,        setIsCamOff]         = useState(false);
  const [callTimer,       setCallTimer]        = useState(0);

  const cleanup = useCallback(() => {
    clearInterval(timerRef.current);
    setCallTimer(0);
    if (localStream.current) {
      localStream.current.getTracks().forEach(t => t.stop());
      localStream.current = null;
    }
    if (pc.current) { pc.current.close(); pc.current = null; }
    iceBuf.current = [];
    remoteSet.current = false;
    targetRef.current = null;
    setLocalVideoStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCamOff(false);
    setCallState({ status:'idle' });
    pendingOffer.current = null;
  }, []);

  const flushIce = useCallback(async () => {
    if (!pc.current) return;
    for (const c of iceBuf.current) {
      try { await pc.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
    }
    iceBuf.current = [];
  }, []);

  const createPC = useCallback((target) => {
    if (pc.current) { pc.current.close(); }
    const conn = new RTCPeerConnection(ICE_CONFIG);

    conn.onicecandidate = (e) => {
      if (e.candidate) {
        socket.send({ type:'ICE_CANDIDATE', target, candidate: e.candidate.toJSON(), room });
      }
    };

    const remoteMediaStream = new MediaStream();
    conn.ontrack = (e) => {
      e.streams[0].getTracks().forEach(t => remoteMediaStream.addTrack(t));
      setRemoteStream(remoteMediaStream);
    };

    conn.onconnectionstatechange = () => {
      if (['failed','disconnected'].includes(conn.connectionState)) cleanup();
    };

    pc.current = conn;
    return conn;
  }, [cleanup, room]);

  const startCall = useCallback(async (target, callType) => {
    try {
      targetRef.current = target;
      const constraints = {
        audio: { echoCancellation:true, noiseSuppression:true, sampleRate:48000 },
        video: callType === 'video' ? { width:640, height:480, frameRate:24 } : false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStream.current = stream;
      setLocalVideoStream(stream);

      const conn = createPC(target);
      stream.getTracks().forEach(t => conn.addTrack(t, stream));

      const offer = await conn.createOffer({ offerToReceiveAudio:true, offerToReceiveVideo: callType==='video' });
      await conn.setLocalDescription(offer);

      socket.send({ type:'CALL_OFFER', target, offer: conn.localDescription.toJSON(), callType, room });
      setCallState({ status:'calling', type:callType, target });
    } catch (err) {
      alert('Cannot access mic/camera: ' + err.message);
      cleanup();
    }
  }, [createPC, cleanup, room]);

  const acceptCall = useCallback(async () => {
    const { from, offer, callType } = pendingOffer.current;
    try {
      targetRef.current = from;
      const constraints = {
        audio: { echoCancellation:true, noiseSuppression:true, sampleRate:48000 },
        video: callType === 'video' ? { width:640, height:480, frameRate:24 } : false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStream.current = stream;
      setLocalVideoStream(stream);

      const conn = createPC(from);
      stream.getTracks().forEach(t => conn.addTrack(t, stream));

      await conn.setRemoteDescription(new RTCSessionDescription(offer));
      remoteSet.current = true;
      await flushIce();

      const answer = await conn.createAnswer();
      await conn.setLocalDescription(answer);

      socket.send({ type:'CALL_ANSWER', target:from, answer: conn.localDescription.toJSON(), room });
      setCallState({ status:'active', type:callType, target:from });
      timerRef.current = setInterval(() => setCallTimer(t => t+1), 1000);
    } catch (err) {
      alert('Cannot access mic/camera: ' + err.message);
      if (pendingOffer.current) socket.send({ type:'CALL_REJECT', target:pendingOffer.current.from, room });
      cleanup();
    }
  }, [createPC, flushIce, cleanup, room]);

  const rejectCall = useCallback(() => {
    if (pendingOffer.current) socket.send({ type:'CALL_REJECT', target:pendingOffer.current.from, room });
    cleanup();
  }, [cleanup, room]);

  const endCall = useCallback(() => {
    const t = targetRef.current || (callState && callState.target);
    if (t) socket.send({ type:'CALL_END', target:t, room });
    cleanup();
  }, [callState, cleanup, room]);

  const toggleMute = useCallback(() => {
    if (!localStream.current) return;
    localStream.current.getAudioTracks().forEach(t => { t.enabled = !t.enabled; });
    setIsMuted(m => !m);
  }, []);

  const toggleCam = useCallback(() => {
    if (!localStream.current) return;
    localStream.current.getVideoTracks().forEach(t => { t.enabled = !t.enabled; });
    setIsCamOff(c => !c);
  }, []);

  useEffect(() => {
    const offs = [
      socket.on('CALL_OFFER', (data) => {
        pendingOffer.current = { from:data.from, offer:data.offer, callType:data.callType };
        setCallState({ status:'incoming', type:data.callType, from:data.from });
      }),
      socket.on('CALL_ANSWER', async (data) => {
        if (!pc.current) return;
        try {
          await pc.current.setRemoteDescription(new RTCSessionDescription(data.answer));
          remoteSet.current = true;
          await flushIce();
          setCallState(prev => ({ ...prev, status:'active' }));
          timerRef.current = setInterval(() => setCallTimer(t => t+1), 1000);
        } catch {}
      }),
      socket.on('ICE_CANDIDATE', async (data) => {
        if (!data.candidate) return;
        if (pc.current && remoteSet.current) {
          try { await pc.current.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
        } else {
          iceBuf.current.push(data.candidate);
        }
      }),
      socket.on('CALL_REJECT', () => { alert('Call was declined.'); cleanup(); }),
      socket.on('CALL_ERROR', (d) => { alert(d.message || 'Calls are only allowed between friends.'); cleanup(); }),
      socket.on('CALL_END', () => cleanup()),
    ];
    return () => offs.forEach(o => o());
  }, [cleanup, flushIce]);

  return { callState, localVideoStream, remoteStream, isMuted, isCamOff, callTimer, startCall, acceptCall, rejectCall, endCall, toggleMute, toggleCam };
}

// ─────────────────────────────────────────────
// Call Modal
// ─────────────────────────────────────────────
function CallModal({ callState, localVideoStream, remoteStream, isMuted, isCamOff, callTimer, onAccept, onReject, onEnd, onToggleMute, onToggleCam }) {
  const localRef  = useRef(null);
  const remoteRef = useRef(null);
  const audioRef  = useRef(null);

  useEffect(() => {
    if (localRef.current && localVideoStream) {
      localRef.current.srcObject = localVideoStream;
      localRef.current.play().catch(() => {});
    }
  }, [localVideoStream, callState.status]);

  useEffect(() => {
    if (!remoteStream) return;
    if (audioRef.current) { audioRef.current.srcObject = remoteStream; audioRef.current.play().catch(() => {}); }
    if (remoteRef.current) { remoteRef.current.srcObject = remoteStream; remoteRef.current.play().catch(() => {}); }
  }, [remoteStream, callState.status]);

  if (callState.status === 'idle') return null;
  const isVideo  = callState.type === 'video';
  const isActive = callState.status === 'active';
  const showVideo = isVideo && isActive;

  return (
    <div className="call-modal">
      <div className={`call-inner ${showVideo ? 'video-mode' : ''}`}>
        <audio ref={audioRef} autoPlay playsInline style={{ display:'none' }} />
        <div className="video-stage" style={{ display: showVideo ? 'block' : 'none' }}>
          <video ref={remoteRef} autoPlay playsInline className="video-remote"
            style={{ width:'100%', height:'100%', objectFit:'cover', background:'#000' }} />
          <video ref={localRef} autoPlay playsInline muted className="video-local"
            style={{ display: localVideoStream ? 'block' : 'none' }} />
        </div>
        {!showVideo && (
          <div className="call-info">
            <div className="call-avatar-ring">
              <Avatar name={callState.target || callState.from} size={72} />
              {callState.status !== 'active' && (
                <><div className="ring r1" /><div className="ring r2" /><div className="ring r3" /></>
              )}
            </div>
            <p className="call-name">{callState.target || callState.from}</p>
            <p className="call-status">
              {callState.status === 'calling'  && `Calling… ${isVideo ? '📹' : '📞'}`}
              {callState.status === 'incoming' && `Incoming ${isVideo ? 'video' : 'voice'} call`}
              {callState.status === 'active'   && <span className="call-timer-text">{fmtDuration(callTimer)}</span>}
            </p>
          </div>
        )}
        {showVideo && (
          <div className="call-overlay-info">
            <span className="call-timer-badge">{fmtDuration(callTimer)}</span>
          </div>
        )}
        <div className="call-controls">
          {callState.status === 'incoming' ? (
            <>
              <button className="call-ctrl reject" onClick={onReject} title="Decline">✕</button>
              <button className="call-ctrl accept" onClick={onAccept} title="Accept">✓</button>
            </>
          ) : (
            <>
              <button className={`call-ctrl mute-btn ${isMuted?'active':''}`} onClick={onToggleMute} title={isMuted?'Unmute':'Mute'}>
                {isMuted ? '🔇' : '🎙️'}
              </button>
              {isVideo && (
                <button className={`call-ctrl cam-btn ${isCamOff?'active':''}`} onClick={onToggleCam} title={isCamOff?'Cam on':'Cam off'}>
                  {isCamOff ? '📷✕' : '📹'}
                </button>
              )}
              <button className="call-ctrl end" onClick={onEnd} title="End call">📵</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Message Bubble
// ─────────────────────────────────────────────
function Message({ msg, isOwn, showAvatar }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [dur, setDur]         = useState(0);
  const [prog, setProg]       = useState(0);
  const [showCipher, setShowCipher] = useState(false);

  if (msg.system) {
    return (
      <div className={`sys-msg ${msg.isAnnouncement ? 'announcement' : ''}`}>
        {msg.text}
      </div>
    );
  }

  const isImage = msg.fileType?.startsWith('image/');
  const isAudio = msg.isVoice || msg.fileType?.startsWith('audio/');

  return (
    <div className={`msg-row ${isOwn?'own':'other'}`}>
      {!isOwn && showAvatar ? <Avatar name={msg.sender} /> : !isOwn && <div style={{width:36}} />}
      <div className="msg-bubble-wrap">
        {!isOwn && showAvatar && (
          <span className="msg-sender" style={{color:getColor(msg.sender)}}>{msg.sender}</span>
        )}
        <div className={`msg-bubble ${isOwn?'bubble-own':'bubble-other'} ${msg.encrypted ? 'bubble-e2ee' : ''}`}>
          {isAudio && msg.file && (
            <div className="voice-msg">
              <button className="voice-play" onClick={() => { if(!audioRef.current)return; if(playing){audioRef.current.pause();setPlaying(false);}else{audioRef.current.play();setPlaying(true);} }}>
                {playing ? '❚❚' : '▶'}
              </button>
              <div className="voice-waveform">
                {Array.from({length:26},(_,i) => <div key={i} className="voice-bar" style={{height:4+Math.abs(Math.sin(i*0.9))*10+'px', opacity:prog>(i/26)?1:0.3}} />)}
              </div>
              <span className="voice-dur">{fmtDuration(dur)}</span>
              <audio ref={audioRef} src={msg.file}
                onEnded={()=>{setPlaying(false);setProg(0);}}
                onTimeUpdate={()=>{ if(audioRef.current){setDur(Math.round(audioRef.current.duration)||0);setProg(audioRef.current.currentTime/(audioRef.current.duration||1));}}}
                onLoadedMetadata={()=>{ if(audioRef.current) setDur(Math.round(audioRef.current.duration)||0);}}
              />
            </div>
          )}
          {isImage && msg.file && (
            <img className="msg-image" src={msg.file} alt={msg.fileName||'image'} onClick={()=>window.open(msg.file,'_blank')} />
          )}
          {msg.file && !isImage && !isAudio && (
            <a className="msg-file" href={msg.file} download={msg.fileName} target="_blank" rel="noreferrer">
              <div className="msg-file-icon">📄</div>
              <div className="msg-file-info">
                <span className="msg-file-name">{msg.fileName}</span>
                {msg.fileSize && <span className="msg-file-size">{fmtSize(msg.fileSize)}</span>}
              </div>
              <span>⬇</span>
            </a>
          )}
          {msg.text && <span className="msg-text">{msg.text}</span>}
          {showCipher && msg.ciphertext && (
            <div className="cipher-preview">
              <div><strong>IV:</strong> {msg.iv}</div>
              <div><strong>Ciphertext:</strong> {msg.ciphertext.slice(0, 64)}...</div>
            </div>
          )}
          <div className="msg-meta-row">
            {msg.encrypted && (
              <button
                className="e2ee-msg-badge"
                onClick={() => setShowCipher((v) => !v)}
                title="End-to-End Encrypted (click to inspect ciphertext)"
              >
                🔒 E2EE
              </button>
            )}
            <span className="msg-time">{fmtTime(msg.timestamp)}</span>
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
  const [sidebarTab, setSidebarTab] = useState('rooms'); // 'rooms' | 'friends'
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
  const typingTimeout = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRec = useRef(null);
  const recChunks = useRef([]);
  const inputRef = useRef(null);
  const emojiRef = useRef(null);
  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  }, []);

  const {
    callState, localVideoStream, remoteStream, isMuted, isCamOff, callTimer,
    startCall, acceptCall, rejectCall, endCall, toggleMute, toggleCam,
  } = useWebRTC(room);

  // Helper to decrypt a DM payload
  const decryptDmItem = useCallback(async (d, peerUsername) => {
    let peerPubKey = null;
    if (d.sender === username) {
      peerPubKey = d.recipientPubKey;
    } else {
      peerPubKey = d.senderPubKey;
    }
    if (!peerPubKey) {
      const f = friends.find((fr) => fr.username === peerUsername);
      peerPubKey = f?.publicKey || null;
    }
    if (!peerPubKey) {
      try {
        const res = await apiFetch(`/api/users/${encodeURIComponent(peerUsername)}/key`, { token });
        peerPubKey = res.publicKey;
      } catch {}
    }

    let plainText = '';
    let plainFile = null;
    if (keyBundle?.privateKeyJwk && peerPubKey) {
      const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
      if (d.ciphertext && d.iv) {
        plainText = (await decryptText(sharedKey, d.ciphertext, d.iv)) || '🔒 [Encrypted — unable to decrypt with current key]';
      }
      if (d.fileCiphertext && d.fileIv) {
        plainFile = await decryptText(sharedKey, d.fileCiphertext, d.fileIv);
      }
    } else {
      plainText = '🔒 [Encrypted message — key unavailable]';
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
      return { ...m, text: '🔒 [Locked Private Room — enter passphrase above to decrypt]', file: null };
    }
    const text = m.ciphertext && m.iv ? (await decryptText(rKey, m.ciphertext, m.iv)) || '🔒 [Wrong passphrase]' : '';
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
        showToast('🛡️ Content filter masked a blocked word.');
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
        setFriends((prev) => prev.map((f) => (f.username === d.username ? { ...f, online: d.online } : f)));
      }),
      socket.on('FRIEND_NOTIFICATION', (d) => {
        if (d.action === 'request') showToast(`👋 ${d.from} sent you a friend request!`);
        if (d.action === 'accepted') showToast(`✅ ${d.from} accepted your friend request!`);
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
        if (!(cur.type === 'dm' && cur.peer === peer) && d.sender !== username) {
          setUnreadDms((prev) => ({ ...prev, [peer]: (prev[peer] || 0) + 1 }));
          showToast(`🔒 Encrypted DM from ${peer}`);
        }
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [room, username, decryptDmItem, decryptRoomItem, onSwitchRoom, showToast]);

  // Load DM history when opening a friend chat
  const openDmWithFriend = async (friendObj) => {
    const peer = friendObj.username;
    setActiveChat({ type: 'dm', peer });
    setUnreadDms((prev) => ({ ...prev, [peer]: 0 }));
    try {
      const res = await apiFetch(`/api/dm/${encodeURIComponent(peer)}`, { token });
      const decryptedList = await Promise.all((res.messages || []).map((m) => decryptDmItem(m, peer)));
      setDmMessages((prev) => ({ ...prev, [peer]: decryptedList }));
    } catch {}
  };

  const openRoomChat = (roomName) => {
    setActiveChat({ type: 'room', name: roomName });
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomMessages, dmMessages, activeChat, typers]);

  useEffect(() => {
    const h = (e) => { if (emojiRef.current && !emojiRef.current.contains(e.target)) setShowEmoji(false); };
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
        const text = m.ciphertext && m.iv ? (await decryptText(derived, m.ciphertext, m.iv)) || '🔒 [Wrong passphrase]' : '';
        const file = m.fileCiphertext && m.fileIv ? await decryptText(derived, m.fileCiphertext, m.fileIv) : null;
        return { ...m, text, file };
      })).then ? prev : prev
    );
    // Trigger async re-decrypt cleanly
    const updated = await Promise.all(
      roomMessages.map(async (m) => {
        if (!m.encrypted) return m;
        const text = m.ciphertext && m.iv ? (await decryptText(derived, m.ciphertext, m.iv)) || '🔒 [Wrong passphrase]' : '';
        const file = m.fileCiphertext && m.fileIv ? await decryptText(derived, m.fileCiphertext, m.fileIv) : null;
        return { ...m, text, file };
      })
    );
    setRoomMessages(updated);
    showToast(`🔓 Unlocked #${room}`);
  };

  // Send text message (Room or E2EE DM)
  const sendMessage = async (text = input.trim()) => {
    if (!text) return;

    if (activeChat.type === 'dm') {
      const peer = activeChat.peer;
      let peerPubKey = friends.find((f) => f.username === peer)?.publicKey;
      if (!peerPubKey) {
        try {
          const res = await apiFetch(`/api/users/${encodeURIComponent(peer)}/key`, { token });
          peerPubKey = res.publicKey;
        } catch {}
      }
      if (!keyBundle?.privateKeyJwk || !peerPubKey) {
        return alert('Recipient E2EE public key is not available yet. Ask them to log in once.');
      }

      const sharedKey = await deriveSharedKey(keyBundle.privateKeyJwk, peerPubKey);
      const enc = await encryptText(sharedKey, text);
      const msgId = `dm-${Date.now()}-${Math.random()}`;
      const localMsg = {
        id: msgId,
        sender: username,
        recipient: peer,
        text,
        encrypted: true,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        timestamp: Date.now(),
      };
      setDmMessages((prev) => ({ ...prev, [peer]: [...(prev[peer] || []), localMsg] }));
      socket.send({
        type: 'PRIVATE_MESSAGE',
        id: msgId,
        recipient: peer,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        senderPubKey: keyBundle.publicKeyJwk,
        recipientPubKey: peerPubKey,
      });
      socket.send({ type: 'PRIVATE_TYPING', recipient: peer, isTyping: false });
    } else if (isPrivateRoom) {
      if (!activeRoomKey) return alert('Enter the room passphrase first to send encrypted messages.');
      const enc = await encryptText(activeRoomKey, text);
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, room, encrypted: true, ciphertext: enc.ciphertext, iv: enc.iv });
      socket.send({ type: 'TYPING', isTyping: false });
    } else {
      const msgId = `own-${Date.now()}`;
      setRoomMessages((p) => [...p, { id: msgId, sender: username, text, timestamp: Date.now() }]);
      socket.send({ type: 'MESSAGE', id: msgId, text, room });
      socket.send({ type: 'TYPING', isTyping: false });
    }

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
      const localMsg = {
        id: msgId, sender: username, recipient: peer, text: '',
        file: dataUrl, fileName, fileType, fileSize, isVoice,
        encrypted: true, ciphertext: encFile.ciphertext, iv: encFile.iv, timestamp: Date.now(),
      };
      setDmMessages((prev) => ({ ...prev, [peer]: [...(prev[peer] || []), localMsg] }));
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

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => sendFileOrVoicePayload(reader.result, file.name, file.type, file.size, false);
    reader.readAsDataURL(file);
    e.target.value = '';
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
      showToast(res.emailAlertSent ? '📧 Password changed & Gmail alert sent!' : 'Password changed!');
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
      showToast('📧 Email alert preferences saved!');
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
        return showToast('📞 Audio/Video call sirf friends ke saath allowed hai! Pehle friend banayein.');
      }
      return startCall(activeChat.peer, callType);
    }
    if (!roomFriends.length) {
      return showToast('📞 Audio/Video call sirf friends ke saath allowed hai! Room me abhi koi friend nahi hai.');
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
        if (msgTypeFilter === 'image' && !m.fileType?.startsWith('image/')) return false;
        if (msgTypeFilter === 'file' && (!m.file || m.fileType?.startsWith('image/') || m.isVoice)) return false;
        if (msgTypeFilter === 'voice' && !m.isVoice) return false;
        if (msgTypeFilter === 'encrypted' && !m.encrypted) return false;
        if (msgSearch.trim()) {
          const q = msgSearch.toLowerCase();
          const inText = (m.text || '').toLowerCase().includes(q);
          const inSender = (m.sender || '').toLowerCase().includes(q);
          const inFile = (m.fileName || '').toLowerCase().includes(q);
          if (!inText && !inSender && !inFile) return false;
        }
        return true;
      });
  }, [rawMessages, blockedWords, safeFilterOn, msgTypeFilter, msgSearch]);

  const filteredFriends = friends.filter((f) => {
    if (friendOnlineOnly && !f.online) return false;
    if (friendSearch.trim() && !f.username.toLowerCase().includes(friendSearch.trim().toLowerCase())) return false;
    return true;
  });

  const typingOthers = activeChat.type === 'dm'
    ? (dmTyping[activeChat.peer] ? [activeChat.peer] : [])
    : typers.filter((t) => t !== username);

  const totalUnreadDms = Object.values(unreadDms).reduce((a, b) => a + b, 0);

  return (
    <div className="chatroom">
      <CallModal
        callState={callState} localVideoStream={localVideoStream} remoteStream={remoteStream}
        isMuted={isMuted} isCamOff={isCamOff} callTimer={callTimer}
        onAccept={acceptCall} onReject={rejectCall} onEnd={endCall} onToggleMute={toggleMute} onToggleCam={toggleCam}
      />

      {toast && <div className="chat-toast">{toast}</div>}

      {/* Add Friend Modal */}
      {showAddFriend && (
        <div className="modal-backdrop" onClick={() => setShowAddFriend(false)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3>👥 Find Users &amp; Add Friend</h3>
              <button className="modal-close" onClick={() => setShowAddFriend(false)}>✕</button>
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
                      {u.online ? '● Online' : '○ Offline'}{u.bio ? ` · ${u.bio.slice(0, 32)}` : ''}
                    </span>
                  </div>
                  {u.isFriend ? (
                    <button
                      className="btn-sm green"
                      onClick={() => { setShowAddFriend(false); openDmWithFriend(u); }}
                    >
                      Chat
                    </button>
                  ) : u.requestedMe ? (
                    <button className="btn-sm green" onClick={() => socket.send({ type: 'FRIEND_ACCEPT', target: u.username })}>
                      Accept
                    </button>
                  ) : u.requestedByMe ? (
                    <span className="badge-pending">Requested</span>
                  ) : (
                    <button className="btn-sm cyan" onClick={() => socket.send({ type: 'FRIEND_REQUEST', target: u.username })}>
                      + Add Friend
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
              <h3>💬 Create Room</h3>
              <button className="modal-close" onClick={() => setShowNewRoom(false)}>✕</button>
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
                <span>🔒 Make this a Private Encrypted Room (passphrase E2EE)</span>
              </label>
              <button type="submit" className="btn-primary-full">Create &amp; Join</button>
            </form>
          </div>
        </div>
      )}

      {/* Other User Profile Viewer Modal */}
      {viewProfileData?.profile && (
        <div className="modal-backdrop" onClick={() => setViewProfileData(null)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3>👤 @{viewProfileData.profile.username}</h3>
              <button className="modal-close" onClick={() => setViewProfileData(null)}>✕</button>
            </div>
            <div className="user-panel-top">
              <Avatar name={viewProfileData.profile.username} size={56} src={viewProfileData.profile.avatarUrl} />
              <div style={{ flex: 1 }}>
                <div className="modal-uname">{viewProfileData.profile.name || viewProfileData.profile.username}</div>
                <div className={`modal-status ${viewProfileData.profile.online ? 'on' : ''}`}>
                  {viewProfileData.profile.online ? '● Online' : '○ Offline'} · {viewProfileData.profile.statusText || 'Available'}
                </div>
                <div className="profile-meta-chips">
                  {viewProfileData.profile.gender && <span className="p-chip">{viewProfileData.profile.gender}</span>}
                  <span className="p-chip">👥 {viewProfileData.profile.friendCount || 0} friends</span>
                  <span className="p-chip">✓ Verified</span>
                </div>
              </div>
            </div>
            {viewProfileData.profile.bio && <p className="profile-bio-text">{viewProfileData.profile.bio}</p>}
            <div className="profile-action-row">
              {viewProfileData.profile.isFriend ? (
                <>
                  <button
                    className="btn-sm cyan"
                    onClick={() => {
                      const peer = viewProfileData.profile.username;
                      setViewProfileData(null);
                      openDmWithFriend({ username: peer, publicKey: viewProfileData.profile.publicKey });
                    }}
                  >
                    🔒 E2EE Chat
                  </button>
                  <button className="btn-sm green" onClick={() => { startCall(viewProfileData.profile.username, 'audio'); setViewProfileData(null); }}>
                    📞 Audio Call
                  </button>
                  <button className="btn-sm cyan" onClick={() => { startCall(viewProfileData.profile.username, 'video'); setViewProfileData(null); }}>
                    📹 Video Call
                  </button>
                </>
              ) : viewProfileData.profile.requestedMe ? (
                <button className="btn-sm green" onClick={() => { socket.send({ type: 'FRIEND_ACCEPT', target: viewProfileData.profile.username }); setViewProfileData(null); }}>
                  ✓ Accept Friend Request
                </button>
              ) : viewProfileData.profile.requestedByMe ? (
                <span className="badge-pending">Friend Request Pending</span>
              ) : (
                <button className="btn-sm cyan" onClick={() => { socket.send({ type: 'FRIEND_REQUEST', target: viewProfileData.profile.username }); showToast(`Request sent to ${viewProfileData.profile.username}`); }}>
                  + Add Friend (unlocks calls)
                </button>
              )}
            </div>

            <div className="profile-posts-sec">
              <div className="sidebar-title">
                ⭐ Posts &amp; Highlights ({(viewProfileData.posts || []).length})
              </div>
              {(viewProfileData.posts || []).length === 0 ? (
                <p className="modal-empty">No posts yet.</p>
              ) : (
                <div className="profile-mini-posts">
                  {viewProfileData.posts.map((p) => (
                    <div key={p.id} className={`profile-mini-post ${p.highlighted ? 'highlighted' : ''}`}>
                      {p.highlighted && <span className="hl-badge" style={{ marginBottom: 4, display: 'inline-block' }}>⭐ Highlighted</span>}
                      {p.text && <p style={{ fontSize: 13 }}>{p.text}</p>}
                      {p.image && <img src={p.image} alt="post" className="post-image" style={{ maxHeight: 160, marginTop: 6 }} />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Panel Modal (Profile + Bio + Avatar + Change Password) */}
      {showUserPanel && (
        <div className="modal-backdrop" onClick={() => setShowUserPanel(false)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-hdr">
              <h3>👤 User Panel</h3>
              <button className="modal-close" onClick={() => setShowUserPanel(false)}>✕</button>
            </div>

            <div className="user-panel-tabs">
              <button className={`s-tab ${userPanelTab === 'profile' ? 'active' : ''}`} onClick={() => setUserPanelTab('profile')}>
                Profile
              </button>
              <button className={`s-tab ${userPanelTab === 'password' ? 'active' : ''}`} onClick={() => { setUserPanelTab('password'); setPassErr(''); setPassMsg(''); }}>
                🔒 Password
              </button>
              <button className={`s-tab ${userPanelTab === 'sessions' ? 'active' : ''}`} onClick={() => { setUserPanelTab('sessions'); loadSessions(); }}>
                🖥️ Sessions
              </button>
              <button className={`s-tab ${userPanelTab === 'alerts' ? 'active' : ''}`} onClick={() => setUserPanelTab('alerts')}>
                🔔 Alerts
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
                      {currentUser.emailVerified !== false ? '✓ Gmail Verified' : 'Unverified'} · {friends.length} Friends
                    </div>
                    <div style={{ fontSize: 11, color: '#7c8299', marginTop: 2 }}>{currentUser.email || ''}</div>
                  </div>
                </div>
                <div className="e2ee-key-box">
                  <span>🔒 E2EE Identity Key:</span>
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
                      showToast('✅ Profile saved & email alert sent!');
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

            {userPanelTab === 'password' && (
              <form className="modal-form" onSubmit={handleChangePassword}>
                <p style={{ fontSize: 12, color: '#7c8299' }}>
                  Password change hone par aapke Gmail (<strong>{currentUser.email || ''}</strong>) par security alert + <strong>"If not you, click here to reset"</strong> link jayega aur baaki devices logout ho jayenge.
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
                  <span style={{ fontSize: 12, color: '#7c8299' }}>Active logged-in devices ({sessions.length})</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="f-chip" onClick={loadSessions}>↻ Refresh</button>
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
                            🖥️ {s.device || 'Browser'}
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
                <p style={{ fontSize: 12, color: '#7c8299' }}>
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
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <div className="room-info">
            {activeChat.type === 'posts' ? (
              <>
                <span className="e2ee-pill">⭐ Feed</span>
                <span className="room-name">Posts &amp; Highlights</span>
              </>
            ) : activeChat.type === 'dm' ? (
              <>
                <span className="e2ee-pill">🔒 E2EE Private</span>
                <span className="room-name" style={{ cursor: 'pointer' }} onClick={() => openUserProfile(activeChat.peer)}>
                  @{activeChat.peer}
                </span>
              </>
            ) : (
              <>
                <span className="room-hash">#</span>
                <span className="room-name">{room}</span>
                {isPrivateRoom && <span className="e2ee-pill">🔒 Encrypted</span>}
              </>
            )}
          </div>
        </div>

        <div className="chat-header-right">
          <button
            className={`hdr-filter-btn ${activeChat.type === 'posts' ? 'active' : ''}`}
            onClick={() => setActiveChat((prev) => (prev.type === 'posts' ? { type: 'room', name: room } : { type: 'posts' }))}
            title="Posts & Highlights"
          >
            ⭐ Posts
          </button>
          <button
            className="hdr-filter-btn"
            onClick={() => setShowAddFriend(true)}
            title="Search & Find Users"
          >
            👥 Find
          </button>
          {activeChat.type !== 'posts' && (
            <button
              className={`hdr-filter-btn ${showFilterBar ? 'active' : ''}`}
              onClick={() => setShowFilterBar((v) => !v)}
              title="Search & Filter Messages"
            >
              🔍 Filter
            </button>
          )}
          {activeChat.type === 'room' && (
            <span className="online-badge"><span className="online-dot" />{roomUsers.length}</span>
          )}
          <button
            className="hdr-call-btn voice"
            onClick={handleVoiceCall}
            title="Friends-only Voice call"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 1 5.18 2 2 0 0 1 3 3h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 10.96a16 16 0 0 0 6.29 6.29l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          </button>
          <button
            className="hdr-call-btn video"
            onClick={handleVideoCall}
            title="Friends-only Video call"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
          </button>
          <button className="hdr-filter-btn" onClick={() => { setUserPanelTab('profile'); setShowUserPanel(true); }} title="User Panel & Profile">
            👤 Profile
          </button>
          {currentUser.role === 'admin' && (
            <button className="hdr-admin-btn" onClick={onOpenAdmin} title="Open Admin Panel">
              🛡️ Admin
            </button>
          )}
          <button className="leave-btn" onClick={onLogout} title="Logout">Logout</button>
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
              ['encrypted', '🔒 Encrypted'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                className={`f-chip ${msgTypeFilter === k ? 'active' : ''}`}
                onClick={() => setMsgTypeFilter(k)}
              >
                {lbl}
              </button>
            ))}
            <button
              className={`f-chip ${safeFilterOn ? 'active-green' : ''}`}
              onClick={() => setSafeFilterOn((v) => !v)}
              title="Toggle profanity/blocked-word masking"
            >
              🛡️ Safe Filter: {safeFilterOn ? 'ON' : 'OFF'}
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
          <div className="sidebar-user-card clickable" onClick={() => setShowUserPanel(true)} title="Open User Panel">
            <Avatar name={username} size={30} />
            <div className="sidebar-user-meta">
              <span className="sidebar-uname">{username}</span>
              <span className="sidebar-urole">{currentUser.role === 'admin' ? '🛡️ Admin' : `● ${profileStatus}`}</span>
            </div>
          </div>

          <div className="sidebar-tabs">
            <button className={`s-tab ${sidebarTab === 'rooms' ? 'active' : ''}`} onClick={() => setSidebarTab('rooms')}>
              Rooms
            </button>
            <button className={`s-tab ${sidebarTab === 'friends' ? 'active' : ''}`} onClick={() => setSidebarTab('friends')}>
              Friends {totalUnreadDms + incomingReqs.length > 0 && <span className="s-badge">{totalUnreadDms + incomingReqs.length}</span>}
            </button>
          </div>

          {sidebarTab === 'rooms' ? (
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
                  <span>{r.isPrivate ? '🔒' : '#'} {r.name}</span>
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
                        <button className="req-btn acc" onClick={() => socket.send({ type: 'FRIEND_ACCEPT', target: reqUser })}>✓</button>
                        <button className="req-btn rej" onClick={() => socket.send({ type: 'FRIEND_REJECT', target: reqUser })}>✕</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {filteredFriends.map((f) => (
                <div
                  key={f.username}
                  className={`friend-nav-item ${activeChat.type === 'dm' && activeChat.peer === f.username ? 'active' : ''}`}
                  onClick={() => openDmWithFriend(f)}
                >
                  <Avatar name={f.username} size={28} src={f.avatarUrl} />
                  <div className="friend-meta">
                    <span className="friend-uname">{f.name || f.username}</span>
                    <span className="friend-sub">{f.online ? '● Online · 🔒 E2EE' : '○ Offline · 🔒 E2EE'}</span>
                  </div>
                  {unreadDms[f.username] > 0 && <span className="unread-pill">{unreadDms[f.username]}</span>}
                </div>
              ))}
              {filteredFriends.length === 0 && (
                <p className="sidebar-empty">No friends yet. Click "+ Add" to find users!</p>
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
        <main className="chat-messages">
          {isPrivateRoom && !activeRoomKey && (
            <form className="private-room-lock-bar" onSubmit={unlockPrivateRoom}>
              <span>🔒 This room is End-to-End Encrypted. Enter passphrase to decrypt &amp; send:</span>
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
            <div className="e2ee-banner">
              🔒 Messages, files &amp; voice notes with <strong>@{activeChat.peer}</strong> are End-to-End Encrypted with ECDH + AES-256-GCM. Only you and {activeChat.peer} can read them.
            </div>
          )}

          <div className="messages-inner">
            {visibleMessages.length === 0 && (
              <div className="empty-state">
                <div className="empty-icon">{activeChat.type === 'dm' ? '🔒' : '💬'}</div>
                <p>{msgSearch || msgTypeFilter !== 'all' ? 'No messages match your filter.' : 'No messages yet — say hello!'}</p>
              </div>
            )}
            {visibleMessages.map((msg, i) => {
              const isOwn = msg.sender === username;
              const showAvatar = !isOwn && (i === 0 || visibleMessages[i - 1]?.sender !== msg.sender);
              return <Message key={msg.id || i} msg={msg} isOwn={isOwn} showAvatar={showAvatar} />;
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
        </main>
        )}
      </div>

      {/* Footer (hidden on Posts feed) */}
      {activeChat.type !== 'posts' && (
      <footer className="chat-footer">
        {showEmoji && (
          <div ref={emojiRef} className="emoji-picker-wrap">
            <EmojiPicker onPick={(e) => { setInput((p) => p + e); inputRef.current?.focus(); }} />
          </div>
        )}
        {isRecording && (
          <div className="recording-bar">
            <span className="rec-dot" /><span>Recording…</span>
            <button className="rec-send" onClick={stopRecording}>✓ Send</button>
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
                  ? `🔒 Encrypted message to @${activeChat.peer}`
                  : isPrivateRoom
                    ? `🔒 Encrypted message in #${room}`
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
