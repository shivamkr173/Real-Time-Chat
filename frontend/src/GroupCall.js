import React, { useState, useEffect, useRef, useCallback } from 'react';
import socket from './socket';
import { apiFetch } from './api';
import { IcoMonitor, IcoVolumeOff, IcoX, IcoBell } from './Icons';
import { SharedWhiteboard, CallPollsPanel } from './CallCollabTools';
import './GroupCall.css';

// Fast reachable STUN defaults (removed dead openrelay.metered.ca which caused 10s+ hangs & black screens)
const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function iceListHasTurn(list = []) {
  return list.some((s) => {
    const u = s?.urls;
    if (Array.isArray(u)) return u.some((x) => /^turns?:/i.test(String(x || '').trim()));
    return /^turns?:/i.test(String(u || '').trim());
  });
}

function buildRtcConfig(iceServers, forceRelay = false) {
  const list = Array.isArray(iceServers) && iceServers.length ? iceServers : DEFAULT_ICE_SERVERS;
  const hasTurn = iceListHasTurn(list);
  const cfg = {
    iceServers: list,
    iceCandidatePoolSize: hasTurn ? 8 : 4,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
  if (forceRelay && hasTurn) {
    cfg.iceTransportPolicy = 'relay';
  }
  return cfg;
}

// ─────────────────────────────────────────────
// Instagram / WhatsApp-style Synthesized Ringtone & Vibration
// (Zero external audio files needed — works on web & mobile!)
// ─────────────────────────────────────────────
let ringAudioCtx = null;

function getRingAudioCtx() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ringAudioCtx || ringAudioCtx.state === 'closed') {
      ringAudioCtx = new AudioCtx();
    }
    if (ringAudioCtx.state === 'suspended') {
      ringAudioCtx.resume().catch(() => {});
    }
    return ringAudioCtx;
  } catch {
    return null;
  }
}

function playTone(ctx, freq, startOffset, duration, gainPeak = 0.14, type = 'sine') {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + startOffset);
    osc.stop(ctx.currentTime + startOffset + duration + 0.02);
  } catch {}
}

function playIncomingBurst() {
  const ctx = getRingAudioCtx();
  if (!ctx || ctx.state !== 'running') return false;
  // Warm pleasant double-chime arpeggio (Instagram/WhatsApp feel)
  playTone(ctx, 587.33, 0.0, 0.24, 0.16, 'triangle');
  playTone(ctx, 880.0, 0.16, 0.26, 0.14, 'sine');
  playTone(ctx, 1174.66, 0.34, 0.42, 0.12, 'sine');
  playTone(ctx, 880.0, 0.92, 0.24, 0.13, 'triangle');
  playTone(ctx, 1174.66, 1.08, 0.38, 0.14, 'sine');
  return true;
}

function playOutgoingRingbackBurst() {
  const ctx = getRingAudioCtx();
  if (!ctx || ctx.state !== 'running') return false;
  // Gentle standard ringback (440 + 480 Hz)
  playTone(ctx, 440, 0.0, 1.05, 0.06, 'sine');
  playTone(ctx, 480, 0.0, 1.05, 0.06, 'sine');
  return true;
}

function triggerCallVibration() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([450, 200, 450, 200, 400]);
    }
  } catch {}
}

function stopCallVibration() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);
    }
  } catch {}
}

function requestNotificationPermissionSafe() {
  try {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  } catch {}
}

const BellRingIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

const COLORS = ['#2dd4bf', '#60a5fa', '#fbbf24', '#34d399', '#fb923c', '#38bdf8', '#fb7185', '#a3e635', '#94a3b8'];
function getColor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}
function fmtDuration(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function CallAvatar({ name = '?', size = 64, src = null }) {
  const c = getColor(name);
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className="gc-avatar"
        style={{ width: size, height: size, border: `2.5px solid ${c}`, objectFit: 'cover' }}
      />
    );
  }
  return (
    <div
      className="gc-avatar"
      style={{
        width: size,
        height: size,
        background: c + '28',
        border: `2.5px solid ${c}`,
        color: c,
        fontSize: Math.max(14, size * 0.4),
      }}
    >
      {(name[0] || '?').toUpperCase()}
    </div>
  );
}

// ─────────────────────────────────────────────
// SVG Icons (WhatsApp-style crisp icons)
// ─────────────────────────────────────────────
const MicIcon = ({ muted }) => muted ? (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="1" y1="1" x2="23" y2="23" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
    <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
) : (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
);

const CamIcon = ({ off }) => off ? (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
) : (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="23 7 16 12 23 17 23 7" />
    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
  </svg>
);

const FlipCamIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
    <path d="M9 13a3 3 0 0 1 5.2-2" />
    <polyline points="14 8 15 11 12 11" />
    <path d="M15 13a3 3 0 0 1-5.2 2" />
    <polyline points="10 18 9 15 12 15" />
  </svg>
);

const ScreenShareIcon = ({ active }) => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
    {active ? (
      <path d="M9 9l6 6M15 9l-6 6" />
    ) : (
      <>
        <polyline points="9 10 12 7 15 10" />
        <line x1="12" y1="7" x2="12" y2="14" />
      </>
    )}
  </svg>
);

const PhoneOffIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
    <line x1="23" y1="1" x2="1" y2="23" />
  </svg>
);

const PhoneAcceptIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);

const AddPersonIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <line x1="20" y1="8" x2="20" y2="14" />
    <line x1="23" y1="11" x2="17" y2="11" />
  </svg>
);

const MinimizeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" y1="10" x2="21" y2="3" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const ExpandIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const ChatBubbleIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

// ─────────────────────────────────────────────
// Group WebRTC Hook (WhatsApp-style Mesh)
// ─────────────────────────────────────────────
export function useGroupWebRTC(room, myUsername, showToast, token = null) {
  const pcsRef = useRef(new Map());          // Map<peerUsername, RTCPeerConnection>
  const iceBufRef = useRef(new Map());       // Map<peerUsername, RTCIceCandidateInit[]>
  const remoteSetRef = useRef(new Map());    // Map<peerUsername, boolean>
  const remoteStreamsRef = useRef(new Map());// Map<peerUsername, MediaStream> (stable per peer!)
  const iceRestartedRef = useRef(new Map()); // Map<peerUsername, boolean>
  const iceServersRef = useRef(DEFAULT_ICE_SERVERS);
  const hasTurnRef = useRef(false);
  const localStreamRef = useRef(null);
  const pendingIncomingRef = useRef(null);
  const acceptingRef = useRef(false);
  const callIdRef = useRef(null);
  const callTypeRef = useRef('audio');
  const timerRef = useRef(null);
  const mutedRef = useRef(false);
  const camOffRef = useRef(false);
  const facingModeRef = useRef('user');
  const switchingCamRef = useRef(false);
  const screenStreamRef = useRef(null);
  const screenSharingRef = useRef(false);
  const cameraTrackBackupRef = useRef(null);
  const toastRef = useRef(showToast);
  toastRef.current = showToast;
  const myUsernameRef = useRef(myUsername);
  myUsernameRef.current = myUsername;

  const [callState, setCallState] = useState({
    status: 'idle', // idle | calling | incoming | active
    callId: null,
    type: 'audio',
    from: null,
    target: null,
    participants: [],
    invited: [],
    participantProfiles: {},
    isGroupAdd: false,
  });
  const [localVideoStream, setLocalVideoStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({}); // { [peer]: MediaStream }
  const [streamRev, setStreamRev] = useState({});         // { [peer]: number } triggers track-aware UI update without replacing MediaStream
  const [peerMedia, setPeerMedia] = useState({});         // { [peer]: { muted, camOff, screenSharing } }
  const [peerStatus, setPeerStatus] = useState({});       // { [peer]: 'connecting' | 'connected' | 'reconnecting' | 'failed' }
  const [isMuted, setIsMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [callTimer, setCallTimer] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [ringBlocked, setRingBlocked] = useState(false);
  const [videoUpgradeRequest, setVideoUpgradeRequest] = useState(null); // { callId, from }
  const [videoUpgradePending, setVideoUpgradePending] = useState(false);
  const origTitleRef = useRef(typeof document !== 'undefined' ? document.title : 'KRCC Chat');
  const browserNotifRef = useRef(null);

  const fetchIceServers = useCallback(async (timeoutMs = 3000) => {
    if (!token) return iceServersRef.current;
    try {
      const res = await Promise.race([
        apiFetch('/api/ice-servers', { token }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('ice-timeout')), timeoutMs)),
      ]);
      if (Array.isArray(res?.iceServers) && res.iceServers.length) {
        iceServersRef.current = res.iceServers;
        hasTurnRef.current = Boolean(res.hasTurn) || iceListHasTurn(res.iceServers);
      }
    } catch {}
    return iceServersRef.current;
  }, [token]);

  // Pre-fetch & refresh ICE/TURN config in background so starting/accepting a call has zero HTTP delay
  useEffect(() => {
    if (!token) return undefined;
    fetchIceServers(5000);
    const interval = setInterval(() => fetchIceServers(5000), 8 * 60 * 1000);
    return () => clearInterval(interval);
  }, [token, fetchIceServers]);

  // Unlock Web Audio context on first user tap/click so incoming ringtones play cleanly on mobile
  useEffect(() => {
    const unlock = () => {
      const ctx = getRingAudioCtx();
      if (ctx && ctx.state === 'running') setRingBlocked(false);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Instagram/WhatsApp-style ringing audio, mobile vibration, tab title pulse & browser Notification
  useEffect(() => {
    const status = callState.status;
    let ringIv = null;
    let titleIv = null;
    let flip = false;

    const clearNotif = () => {
      if (browserNotifRef.current) {
        try { browserNotifRef.current.close(); } catch {}
        browserNotifRef.current = null;
      }
    };

    if (status === 'incoming') {
      const fromName = callState.participantProfiles?.[callState.from]?.displayName || callState.from || 'Someone';
      const label = callState.type === 'video' ? 'video' : 'voice';

      const ok = playIncomingBurst();
      setRingBlocked(!ok);
      triggerCallVibration();

      ringIv = setInterval(() => {
        const played = playIncomingBurst();
        if (played) setRingBlocked(false);
        triggerCallVibration();
      }, 2400);

      // Flash browser tab title so user notices even if looking at another tab
      titleIv = setInterval(() => {
        flip = !flip;
        document.title = flip ? `Incoming call · ${fromName}` : origTitleRef.current;
      }, 900);

      // Show native browser notification if granted (especially helpful when tab is hidden)
      try {
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          clearNotif();
          const n = new Notification(`Incoming ${label} call`, {
            body: `${fromName} is calling you on KRCC Chat`,
            tag: `krcc-call-${callState.callId || fromName}`,
            requireInteraction: true,
          });
          n.onclick = () => {
            try { window.focus(); } catch {}
            n.close();
          };
          browserNotifRef.current = n;
        }
      } catch {}
    } else if (status === 'calling') {
      setRingBlocked(false);
      playOutgoingRingbackBurst();
      ringIv = setInterval(() => {
        playOutgoingRingbackBurst();
      }, 3400);
    } else {
      setRingBlocked(false);
      stopCallVibration();
      clearNotif();
      if (typeof document !== 'undefined') document.title = origTitleRef.current;
    }

    return () => {
      if (ringIv) clearInterval(ringIv);
      if (titleIv) clearInterval(titleIv);
      stopCallVibration();
      clearNotif();
      if (typeof document !== 'undefined') document.title = origTitleRef.current;
    };
  }, [callState.status, callState.callId, callState.from, callState.type, callState.participantProfiles]);

  const notify = useCallback((msg) => {
    if (toastRef.current) toastRef.current(msg);
  }, []);

  const ensureTimerRunning = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setInterval(() => setCallTimer((t) => t + 1), 1000);
  }, []);

  const closePeer = useCallback((peer) => {
    const conn = pcsRef.current.get(peer);
    if (conn) {
      try {
        conn.onicecandidate = null;
        conn.ontrack = null;
        conn.onconnectionstatechange = null;
        conn.oniceconnectionstatechange = null;
        conn.close();
      } catch {}
      pcsRef.current.delete(peer);
    }
    iceBufRef.current.delete(peer);
    remoteSetRef.current.delete(peer);
    remoteStreamsRef.current.delete(peer);
    iceRestartedRef.current.delete(peer);
    setRemoteStreams((prev) => {
      if (!(peer in prev)) return prev;
      const next = { ...prev };
      delete next[peer];
      return next;
    });
    setStreamRev((prev) => {
      if (!(peer in prev)) return prev;
      const next = { ...prev };
      delete next[peer];
      return next;
    });
    setPeerMedia((prev) => {
      if (!(peer in prev)) return prev;
      const next = { ...prev };
      delete next[peer];
      return next;
    });
    setPeerStatus((prev) => {
      if (!(peer in prev)) return prev;
      const next = { ...prev };
      delete next[peer];
      return next;
    });
  }, []);

  const cleanup = useCallback(() => {
    clearInterval(timerRef.current);
    timerRef.current = null;
    setCallTimer(0);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      screenStreamRef.current = null;
    }
    cameraTrackBackupRef.current = null;
    screenSharingRef.current = false;
    setIsScreenSharing(false);
    for (const [, conn] of pcsRef.current.entries()) {
      try {
        conn.onicecandidate = null;
        conn.ontrack = null;
        conn.onconnectionstatechange = null;
        conn.oniceconnectionstatechange = null;
        conn.close();
      } catch {}
    }
    pcsRef.current.clear();
    iceBufRef.current.clear();
    remoteSetRef.current.clear();
    remoteStreamsRef.current.clear();
    iceRestartedRef.current.clear();
    pendingIncomingRef.current = null;
    callIdRef.current = null;
    mutedRef.current = false;
    camOffRef.current = false;
    facingModeRef.current = 'user';
    setFacingMode('user');
    setLocalVideoStream(null);
    setRemoteStreams({});
    setStreamRev({});
    setPeerMedia({});
    setPeerStatus({});
    setIsMuted(false);
    setIsCamOff(false);
    setMinimized(false);
    setShowAddModal(false);
    setVideoUpgradeRequest(null);
    setVideoUpgradePending(false);
    setCallState({
      status: 'idle',
      callId: null,
      type: 'audio',
      from: null,
      target: null,
      participants: [],
      invited: [],
      participantProfiles: {},
      isGroupAdd: false,
    });
  }, []);

  const flushIceFor = useCallback(async (peer) => {
    const conn = pcsRef.current.get(peer);
    const list = iceBufRef.current.get(peer) || [];
    if (!conn || !list.length) return;
    iceBufRef.current.set(peer, []);
    for (const c of list) {
      try { await conn.addIceCandidate(new RTCIceCandidate(c)); } catch {}
    }
  }, []);

  const triggerIceRestart = useCallback(async (peer, conn, callId) => {
    if (!conn || iceRestartedRef.current.get(peer)) return;
    iceRestartedRef.current.set(peer, true);
    setPeerStatus((prev) => ({ ...prev, [peer]: 'reconnecting' }));
    try {
      // On stubborn 5G / symmetric NATs, switch ICE restart to TURN relay when available
      if (hasTurnRef.current && typeof conn.setConfiguration === 'function') {
        try {
          conn.setConfiguration(buildRtcConfig(iceServersRef.current, true));
        } catch {}
      }
      const offer = await conn.createOffer({ iceRestart: true });
      await conn.setLocalDescription(offer);
      socket.send({
        type: 'CALL_OFFER',
        callId: callId || callIdRef.current,
        target: peer,
        offer: conn.localDescription.toJSON(),
        callType: callTypeRef.current,
        iceRestart: true,
      });
    } catch {}
  }, []);

  const getOrCreatePC = useCallback((peer, callId) => {
    let conn = pcsRef.current.get(peer);
    if (conn) return conn;

    conn = new RTCPeerConnection(buildRtcConfig(iceServersRef.current));
    setPeerStatus((prev) => ({ ...prev, [peer]: 'connecting' }));

    conn.onicecandidate = (e) => {
      if (e.candidate) {
        socket.send({
          type: 'ICE_CANDIDATE',
          callId: callId || callIdRef.current,
          target: peer,
          candidate: e.candidate.toJSON(),
          room,
        });
      }
    };

    // Keep ONE stable MediaStream per peer so mobile hardware video decoder never resets!
    conn.ontrack = (e) => {
      let stream = remoteStreamsRef.current.get(peer);
      if (!stream) {
        stream = new MediaStream();
        remoteStreamsRef.current.set(peer, stream);
      }
      const incomingTracks = e.streams?.[0]?.getTracks?.()?.length
        ? e.streams[0].getTracks()
        : (e.track ? [e.track] : []);
      let added = false;
      for (const t of incomingTracks) {
        if (!stream.getTracks().some((x) => x.id === t.id)) {
          stream.addTrack(t);
          added = true;
          // Re-notify UI when mobile track finishes unmuting / receiving frames
          t.onunmute = () => {
            setStreamRev((prev) => ({ ...prev, [peer]: (prev[peer] || 0) + 1 }));
          };
        }
      }
      setRemoteStreams((prev) => (prev[peer] === stream ? prev : { ...prev, [peer]: stream }));
      if (added) {
        setStreamRev((prev) => ({ ...prev, [peer]: (prev[peer] || 0) + 1 }));
      }
    };

    conn.oniceconnectionstatechange = () => {
      const s = conn.iceConnectionState;
      if (s === 'connected' || s === 'completed') {
        iceRestartedRef.current.set(peer, false);
        setPeerStatus((prev) => ({ ...prev, [peer]: 'connected' }));
        ensureTimerRunning();
      } else if (s === 'checking' || s === 'new') {
        setPeerStatus((prev) => (prev[peer] === 'connected' ? prev : { ...prev, [peer]: 'connecting' }));
      } else if (s === 'disconnected') {
        setPeerStatus((prev) => ({ ...prev, [peer]: 'reconnecting' }));
        setTimeout(() => {
          if (conn.iceConnectionState === 'disconnected' && pcsRef.current.get(peer) === conn) {
            triggerIceRestart(peer, conn, callId);
          }
        }, 1100);
      } else if (s === 'failed') {
        if (!iceRestartedRef.current.get(peer)) {
          triggerIceRestart(peer, conn, callId);
        } else {
          setPeerStatus((prev) => ({ ...prev, [peer]: 'failed' }));
          if (!hasTurnRef.current) {
            notify(`Could not establish a direct video connection with ${peer}. Try Wi-Fi or a relay connection.`);
          }
        }
      }
    };

    conn.onconnectionstatechange = () => {
      if (conn.connectionState === 'connected') {
        setPeerStatus((prev) => ({ ...prev, [peer]: 'connected' }));
        ensureTimerRunning();
      } else if (conn.connectionState === 'failed') {
        if (!iceRestartedRef.current.get(peer)) {
          triggerIceRestart(peer, conn, callId);
        } else {
          setPeerStatus((prev) => ({ ...prev, [peer]: 'failed' }));
        }
      }
    };

    if (localStreamRef.current) {
      const existingTrackIds = new Set(conn.getSenders().map((s) => s.track?.id).filter(Boolean));
      const activeScreenTrack = screenSharingRef.current
        ? screenStreamRef.current?.getVideoTracks?.().find((t) => t.readyState === 'live')
        : null;
      localStreamRef.current.getTracks().forEach((t) => {
        if (t.kind === 'video' && activeScreenTrack) return;
        if (!existingTrackIds.has(t.id)) {
          conn.addTrack(t, localStreamRef.current);
        }
      });
      if (activeScreenTrack && !existingTrackIds.has(activeScreenTrack.id)) {
        conn.addTrack(activeScreenTrack, screenStreamRef.current);
      }
    }

    pcsRef.current.set(peer, conn);
    return conn;
  }, [ensureTimerRunning, notify, room, triggerIceRestart]);

  const sendMediaState = useCallback((muted, camOff, sharing = screenSharingRef.current) => {
    if (!callIdRef.current) return;
    socket.send({
      type: 'CALL_MEDIA_STATE',
      callId: callIdRef.current,
      muted,
      camOff,
      screenSharing: Boolean(sharing),
    });
  }, []);

  // Fast mobile- & laptop-friendly media constraints with automatic fallbacks
  const acquireMedia = useCallback(async (callType, facing = 'user', allowEmpty = false) => {
    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (allowEmpty) {
        notify('Microphone and camera are unavailable on this device — joining in listen-only mode.');
        return { stream: new MediaStream(), actualType: 'audio', noMic: true };
      }
      throw new Error('Media devices unavailable');
    }
    if (callType !== 'video') {
      try {
        return { stream: await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false }), actualType: 'audio' };
      } catch (audErr) {
        if (allowEmpty) {
          notify('Microphone access was denied — joining in listen-only mode.');
          return { stream: new MediaStream(), actualType: 'audio', noMic: true };
        }
        throw audErr;
      }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 20, max: 30 },
        },
      });
      return { stream, actualType: 'video' };
    } catch {
      // Laptop webcams sometimes reject constraints — try plain { video: true, audio: true }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        return { stream, actualType: 'video' };
      } catch {
        // Fall back to audio-only so call still connects even if camera is busy/denied
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
          notify('Camera access was denied — connecting in audio mode.');
          return { stream, actualType: 'audio' };
        } catch (micErr) {
          if (allowEmpty) {
            notify('Microphone and camera access were denied — joining in listen-only mode.');
            return { stream: new MediaStream(), actualType: 'audio', noMic: true };
          }
          throw micErr;
        }
      }
    }
  }, [notify]);

  const addParticipant = useCallback((target) => {
    if (!target) return;
    if (!callIdRef.current) {
      notify('Wait for the call to start before adding more friends.');
      return;
    }
    socket.send({
      type: 'CALL_INVITE',
      callId: callIdRef.current,
      target,
      callType: callTypeRef.current,
      room,
    });
    notify(`Calling ${target} to join...`);
  }, [notify, room]);

  const startCall = useCallback(async (target, callType = 'audio') => {
    if (!target) return;
    if (callIdRef.current) {
      addParticipant(target);
      return;
    }
    getRingAudioCtx();
    requestNotificationPermissionSafe();
    try {
      const reqType = callType === 'video' ? 'video' : 'audio';
      const startToken = `call-start-${Date.now()}`;
      pendingIncomingRef.current = { __outgoingToken: startToken };
      setCallState({
        status: 'calling',
        callId: null,
        type: reqType,
        from: myUsernameRef.current,
        target,
        participants: [myUsernameRef.current],
        invited: [target],
        participantProfiles: {},
        isGroupAdd: false,
      });

      const icePromise = hasTurnRef.current ? Promise.resolve() : fetchIceServers(900);
      const [{ stream }] = await Promise.all([
        acquireMedia(reqType, 'user', false),
        icePromise,
      ]);
      // If user hung up or another call took over during permission prompt, stop tracks immediately!
      if (pendingIncomingRef.current?.__outgoingToken !== startToken) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        return;
      }
      pendingIncomingRef.current = null;
      callTypeRef.current = reqType;
      localStreamRef.current = stream;
      setLocalVideoStream(stream);
      const hasCam = stream.getVideoTracks().length > 0;
      setIsMuted(false);
      setIsCamOff(reqType === 'video' && !hasCam);
      mutedRef.current = false;
      camOffRef.current = reqType === 'video' && !hasCam;
      facingModeRef.current = 'user';
      setFacingMode('user');
      setMinimized(false);

      socket.send({
        type: 'CALL_INVITE',
        target,
        callType: reqType,
        room,
      });
    } catch (err) {
      notify('Mic/Camera access failed: ' + err.message);
      cleanup();
    }
  }, [acquireMedia, addParticipant, cleanup, fetchIceServers, notify, room]);

  const acceptCall = useCallback(async () => {
    const incoming = pendingIncomingRef.current;
    if (!incoming || !incoming.callId || acceptingRef.current) return;
    acceptingRef.current = true;
    const expectedCallId = incoming.callId;
    const reqType = incoming.callType === 'video' ? 'video' : 'audio';
    getRingAudioCtx();
    requestNotificationPermissionSafe();

    // Immediately switch UI out of ringing banner so accept feels instant!
    callTypeRef.current = reqType;
    callIdRef.current = expectedCallId;
    setMinimized(false);
    setCallState((prev) => ({
      ...prev,
      status: 'active',
      callId: expectedCallId,
      type: reqType,
      participants: incoming.participants || prev.participants || [],
    }));

    try {
      const icePromise = hasTurnRef.current ? Promise.resolve() : fetchIceServers(900);
      // NEVER auto-decline on Accept if mic/cam is busy on laptop — join listen-only instead!
      const [{ stream, noMic }] = await Promise.all([
        acquireMedia(reqType, 'user', true),
        icePromise,
      ]);
      // If caller cancelled or call timed out while user answered permission prompt, release hardware immediately!
      if (pendingIncomingRef.current?.callId !== expectedCallId || callIdRef.current !== expectedCallId) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        return;
      }
      localStreamRef.current = stream;
      setLocalVideoStream(stream.getTracks().length ? stream : null);
      const hasCam = stream.getVideoTracks().length > 0;
      const startMuted = Boolean(noMic || stream.getAudioTracks().length === 0);
      setIsMuted(startMuted);
      setIsCamOff(reqType === 'video' && !hasCam);
      mutedRef.current = startMuted;
      camOffRef.current = reqType === 'video' && !hasCam;
      facingModeRef.current = 'user';
      setFacingMode('user');

      socket.send({ type: 'CALL_JOIN', callId: expectedCallId });
    } catch (err) {
      notify('Call join error: ' + err.message);
      cleanup();
    } finally {
      acceptingRef.current = false;
    }
  }, [acquireMedia, cleanup, fetchIceServers, notify]);

  const rejectCall = useCallback(() => {
    const incoming = pendingIncomingRef.current;
    if (incoming?.callId) {
      socket.send({ type: 'CALL_DECLINE', callId: incoming.callId });
    }
    cleanup();
  }, [cleanup]);

  const endCall = useCallback(() => {
    if (callIdRef.current) {
      socket.send({ type: 'CALL_LEAVE', callId: callIdRef.current });
    } else if (pendingIncomingRef.current?.callId) {
      socket.send({ type: 'CALL_DECLINE', callId: pendingIncomingRef.current.callId });
    }
    cleanup();
  }, [cleanup]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const nextMuted = !mutedRef.current;
    localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = !nextMuted; });
    mutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    sendMediaState(nextMuted, camOffRef.current);
  }, [sendMediaState]);

  const toggleCam = useCallback(() => {
    if (!localStreamRef.current) return;
    const nextCamOff = !camOffRef.current;
    localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = !nextCamOff; });
    camOffRef.current = nextCamOff;
    setIsCamOff(nextCamOff);
    sendMediaState(mutedRef.current, nextCamOff);
  }, [sendMediaState]);

  // Switch between front and rear cameras safely on Android/Samsung/iOS without stalling
  const switchCamera = useCallback(async () => {
    if (!localStreamRef.current || callTypeRef.current !== 'video') return;
    if (screenSharingRef.current) {
      notify('Stop screen sharing first, then switch the camera.');
      return;
    }
    if (switchingCamRef.current) return;
    switchingCamRef.current = true;

    const activeCallId = callIdRef.current;
    const prevFacing = facingModeRef.current;
    const nextFacing = prevFacing === 'user' ? 'environment' : 'user';
    const prevTrack = localStreamRef.current.getVideoTracks()[0] || null;
    const prevDeviceId = prevTrack?.getSettings?.()?.deviceId || null;

    const openCameraTrack = async (targetFacing, avoidDeviceId = null) => {
      // 1) Preferred exact facingMode (no hard max:640 so rear multi-lens cameras never reject)
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: targetFacing },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 20, max: 30 },
          },
          audio: false,
        });
        const t = s.getVideoTracks()[0];
        if (t) return t;
      } catch {}

      // 2) Relaxed ideal facingMode
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        const t = s.getVideoTracks()[0];
        const newId = t?.getSettings?.()?.deviceId || null;
        if (t && (!avoidDeviceId || !newId || newId !== avoidDeviceId)) return t;
        if (t) {
          t.stop();
        }
      } catch {}

      // 3) Explicit deviceId fallback (handles Samsung / Oppo / Vivo multi-camera HAL quirks)
      try {
        if (navigator.mediaDevices.enumerateDevices) {
          const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
          if (devices.length >= 2) {
            const wantBack = targetFacing === 'environment';
            const badLens = (lbl) => /ultra|macro|depth|tele|bokeh|ir\b|virtual|obs/i.test(lbl);
            const candidates = devices.filter((d) => {
              const lbl = (d.label || '').toLowerCase();
              if (badLens(lbl)) return false;
              return wantBack
                ? (lbl.includes('back') || lbl.includes('rear') || lbl.includes('environment'))
                : (lbl.includes('front') || lbl.includes('user') || lbl.includes('selfie'));
            });
            // Prefer primary rear lens ("camera2 0" / "main" / first matching non-avoided lens)
            const preferredBack = wantBack
              ? candidates.find((d) => /camera2?\s*0\b|main|wide/i.test(d.label || '') && d.deviceId !== avoidDeviceId)
              : null;
            const pick = preferredBack
              || candidates.find((d) => d.deviceId && d.deviceId !== avoidDeviceId)
              || devices.find((d) => d.deviceId && d.deviceId !== avoidDeviceId && !badLens(d.label || ''))
              || devices.find((d) => d.deviceId && d.deviceId !== avoidDeviceId)
              || devices[0];
            if (pick?.deviceId) {
              const s = await navigator.mediaDevices.getUserMedia({
                video: { deviceId: { exact: pick.deviceId } },
                audio: false,
              });
              const t = s.getVideoTracks()[0];
              if (t && t.readyState === 'live') return t;
              if (t) t.stop();
            }
          }
        }
      } catch {}

      // 4) Last-resort plain video stream
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const t = s.getVideoTracks()[0];
      if (!t) throw new Error('No video track');
      return t;
    };

    const applyVideoTrack = async (newTrack, facing) => {
      // If call ended while waiting for camera HAL, immediately release hardware!
      if (!localStreamRef.current || callIdRef.current !== activeCallId) {
        try { newTrack.stop(); } catch {}
        return;
      }
      newTrack.enabled = !camOffRef.current;

      // Replace video track across ALL peers (use transceivers so even null/ended tracks match!)
      for (const [, conn] of pcsRef.current.entries()) {
        const videoTransceiver = conn.getTransceivers?.().find(
          (tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video'
        );
        const sender = videoTransceiver?.sender || conn.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          try { await sender.replaceTrack(newTrack); } catch {}
        }
      }

      if (!localStreamRef.current || callIdRef.current !== activeCallId) {
        try { newTrack.stop(); } catch {}
        return;
      }
      const audioTracks = localStreamRef.current.getAudioTracks();
      localStreamRef.current = new MediaStream([...audioTracks, newTrack]);
      facingModeRef.current = facing;
      setFacingMode(facing);
      setLocalVideoStream(localStreamRef.current);
    };

    try {
      // CRITICAL FOR ANDROID / SAMSUNG: Release the active camera lens FIRST before opening the other lens!
      const oldTracks = localStreamRef.current.getVideoTracks();
      oldTracks.forEach((t) => {
        try { localStreamRef.current.removeTrack(t); } catch {}
        try { t.stop(); } catch {}
      });
      // Give mobile camera HAL a brief moment to fully release hardware
      await new Promise((r) => setTimeout(r, 180));
      if (!localStreamRef.current || callIdRef.current !== activeCallId) return;

      let nextTrack = null;
      try {
        nextTrack = await openCameraTrack(nextFacing, prevDeviceId);
        await applyVideoTrack(nextTrack, nextFacing);
      } catch {
        if (!localStreamRef.current || callIdRef.current !== activeCallId) return;
        // Recover previous camera so user is NEVER stuck on "Starting camera…"
        try {
          const recovered = await openCameraTrack(prevFacing, null);
          await applyVideoTrack(recovered, prevFacing);
          notify('Could not switch to the other camera on this device — restored the previous camera.');
        } catch {
          notify('Camera is busy — please turn the camera off and on again in a moment.');
        }
      }
    } finally {
      switchingCamRef.current = false;
    }
  }, [notify]);

  const stopScreenShare = useCallback(async () => {
    if (!screenSharingRef.current && !screenStreamRef.current) return;
    screenSharingRef.current = false;
    setIsScreenSharing(false);

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        try { t.stop(); } catch {}
      });
      screenStreamRef.current = null;
    }

    const camTrack = cameraTrackBackupRef.current;
    cameraTrackBackupRef.current = null;
    const hasLiveCam = Boolean(camTrack && camTrack.readyState === 'live');
    if (hasLiveCam) {
      camTrack.enabled = !camOffRef.current;
    } else {
      camOffRef.current = true;
      setIsCamOff(true);
    }

    // Restore camera OR clear sender track (null) so peers don't freeze on the last shared frame!
    for (const [, conn] of pcsRef.current.entries()) {
      const videoTransceiver = conn.getTransceivers?.().find(
        (tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video'
      );
      const sender = videoTransceiver?.sender || conn.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        try { await sender.replaceTrack(hasLiveCam ? camTrack : null); } catch {}
      }
    }

    if (localStreamRef.current) {
      const audioTracks = localStreamRef.current.getAudioTracks();
      setLocalVideoStream(new MediaStream(hasLiveCam ? [...audioTracks, camTrack] : audioTracks));
    }
    sendMediaState(mutedRef.current, hasLiveCam ? camOffRef.current : true, false);
    notify('Screen share stopped');
  }, [notify, sendMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      notify('Mobile browsers (Samsung Internet, Chrome, Safari) block screen sharing. Please share your screen from a desktop browser.');
      return;
    }
    const activeCallId = callIdRef.current;
    if (!activeCallId) return;
    try {
      let displayStream = null;
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 15, max: 30 } },
          audio: false,
        });
      } catch (firstErr) {
        // If user cancelled the picker, don't retry
        if (firstErr?.name === 'NotAllowedError' || firstErr?.name === 'AbortError') {
          throw firstErr;
        }
        // Fallback to plain video: true for browsers rejecting frameRate constraints
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      }
      if (!callIdRef.current || callIdRef.current !== activeCallId) {
        displayStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        return;
      }
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      // Backup current camera track so we can restore cleanly on stop
      const curCamTrack = localStreamRef.current?.getVideoTracks?.()?.[0] || null;
      cameraTrackBackupRef.current = curCamTrack;
      screenStreamRef.current = displayStream;
      screenSharingRef.current = true;
      setIsScreenSharing(true);

      // Replace video track across ALL peers in the call (1-on-1 & group!)
      for (const [peer, conn] of pcsRef.current.entries()) {
        const videoTransceiver = conn.getTransceivers?.().find(
          (tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video'
        );
        const sender = videoTransceiver?.sender || conn.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(screenTrack);
        } else {
          conn.addTrack(screenTrack, displayStream);
          try {
            const offer = await conn.createOffer();
            await conn.setLocalDescription(offer);
            socket.send({
              type: 'CALL_OFFER',
              callId: callIdRef.current,
              target: peer,
              offer: conn.localDescription.toJSON(),
              callType: callTypeRef.current,
            });
          } catch {}
        }
      }

      // Show screen share in local preview tile (unmirrored!)
      const audioTracks = localStreamRef.current?.getAudioTracks?.() || [];
      setLocalVideoStream(new MediaStream([...audioTracks, screenTrack]));

      // Auto-restore camera when user clicks browser's native "Stop sharing" button
      screenTrack.onended = () => {
        stopScreenShare();
      };

      sendMediaState(mutedRef.current, false, true);
      notify('Screen share started');
    } catch (err) {
      if (err?.name === 'NotSupportedError') {
        notify('Screen sharing is not supported on this mobile browser. Please share from a laptop or desktop browser.');
      } else if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
        notify('Screen share failed: ' + (err.message || 'Unknown error'));
      }
    }
  }, [notify, sendMediaState, stopScreenShare]);

  // Seamlessly upgrade an active voice call to video without disconnecting audio
  const performVideoUpgrade = useCallback(async () => {
    const activeCallId = callIdRef.current;
    if (!activeCallId) return;
    callTypeRef.current = 'video';
    setVideoUpgradeRequest(null);
    setVideoUpgradePending(false);
    setCallState((prev) => ({ ...prev, type: 'video' }));

    let videoTrack = null;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingModeRef.current || 'user' },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 20, max: 30 },
          },
          audio: false,
        });
        videoTrack = camStream.getVideoTracks()[0] || null;
      } catch {
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          videoTrack = fallbackStream.getVideoTracks()[0] || null;
        } catch {
          videoTrack = null;
        }
      }
    }

    if (!callIdRef.current || callIdRef.current !== activeCallId) {
      if (videoTrack) { try { videoTrack.stop(); } catch {} }
      return;
    }

    if (!videoTrack) {
      camOffRef.current = true;
      setIsCamOff(true);
      sendMediaState(mutedRef.current, true, false);
      notify('Camera access was denied — staying on audio while viewing video.');
      return;
    }

    if (!localStreamRef.current) {
      localStreamRef.current = new MediaStream();
    }
    // Keep existing audio tracks completely untouched so voice never drops
    localStreamRef.current.getVideoTracks().forEach((old) => {
      try {
        localStreamRef.current.removeTrack(old);
        old.stop();
      } catch {}
    });
    localStreamRef.current.addTrack(videoTrack);
    camOffRef.current = false;
    setIsCamOff(false);
    setLocalVideoStream(new MediaStream(localStreamRef.current.getTracks()));
    sendMediaState(mutedRef.current, false, false);

    // Attach video track to every active peer connection and renegotiate cleanly
    for (const [peer, conn] of pcsRef.current.entries()) {
      try {
        const videoTransceiver = conn.getTransceivers?.().find(
          (tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video'
        );
        const sender = videoTransceiver?.sender || conn.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && sender.track) {
          await sender.replaceTrack(videoTrack);
        } else if (sender) {
          await sender.replaceTrack(videoTrack);
          if (videoTransceiver && (videoTransceiver.direction === 'recvonly' || videoTransceiver.direction === 'inactive')) {
            videoTransceiver.direction = 'sendrecv';
          }
        } else {
          conn.addTrack(videoTrack, localStreamRef.current);
        }
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        socket.send({
          type: 'CALL_OFFER',
          callId: activeCallId,
          target: peer,
          offer: conn.localDescription.toJSON(),
          callType: 'video',
        });
      } catch {}
    }
    notify('Switched to video call');
  }, [notify, sendMediaState]);

  const requestVideoUpgrade = useCallback(() => {
    const activeCallId = callIdRef.current;
    if (!activeCallId || callTypeRef.current === 'video') return;
    setVideoUpgradePending(true);
    socket.send({
      type: 'CALL_VIDEO_UPGRADE_REQUEST',
      callId: activeCallId,
    });
    notify('Request sent to switch to a video call.');
  }, [notify]);

  const acceptVideoUpgrade = useCallback(() => {
    const req = videoUpgradeRequest;
    const activeCallId = req?.callId || callIdRef.current;
    if (!activeCallId) return;
    setVideoUpgradeRequest(null);
    socket.send({
      type: 'CALL_VIDEO_UPGRADE_ACCEPT',
      callId: activeCallId,
      target: req?.from || null,
    });
  }, [videoUpgradeRequest]);

  const declineVideoUpgrade = useCallback(() => {
    const req = videoUpgradeRequest;
    const activeCallId = req?.callId || callIdRef.current;
    setVideoUpgradeRequest(null);
    if (!activeCallId) return;
    socket.send({
      type: 'CALL_VIDEO_UPGRADE_DECLINE',
      callId: activeCallId,
      target: req?.from || null,
    });
  }, [videoUpgradeRequest]);

  useEffect(() => {
    const offs = [
      socket.on('CALL_CREATED', (data) => {
        callIdRef.current = data.callId;
        callTypeRef.current = data.callType;
        setCallState((prev) => ({
          ...prev,
          status: 'calling',
          callId: data.callId,
          type: data.callType,
          participants: data.participants || [],
          invited: data.invited || [],
          participantProfiles: { ...(prev.participantProfiles || {}), ...(data.participantProfiles || {}) },
        }));
      }),

      socket.on('CALL_INVITED', (data) => {
        if (callIdRef.current && data.callId !== callIdRef.current) return;
        setCallState((prev) => ({
          ...prev,
          participants: data.participants || prev.participants,
          invited: data.invited || prev.invited,
          participantProfiles: { ...(prev.participantProfiles || {}), ...(data.participantProfiles || {}) },
        }));
        if (data.by && data.by !== myUsernameRef.current) {
          notify(`${data.by} is adding ${data.target} to the call...`);
        }
      }),

      socket.on('CALL_INCOMING', (data) => {
        // NEVER auto-send CALL_DECLINE here — another tab/device with a stale callId would kill the real call!
        if (callIdRef.current && callIdRef.current !== data.callId) {
          notify(`Incoming ${data.callType === 'video' ? 'video' : 'voice'} call from ${data.from}`);
          return;
        }
        // Pre-warm TURN/ICE credentials while phone is ringing so Accept connects immediately
        if (!hasTurnRef.current) fetchIceServers(2000);
        pendingIncomingRef.current = data;
        setMinimized(false);
        setCallState({
          status: 'incoming',
          callId: data.callId,
          type: data.callType === 'video' ? 'video' : 'audio',
          from: data.from,
          target: null,
          participants: data.participants || [data.from],
          invited: data.invited || [],
          participantProfiles: data.participantProfiles || {},
          isGroupAdd: Boolean(data.isGroupAdd),
        });
      }),

      socket.on('CALL_JOINED', async (data) => {
        callIdRef.current = data.callId;
        callTypeRef.current = data.callType;
        pendingIncomingRef.current = null;
        setCallState({
          status: 'active',
          callId: data.callId,
          type: data.callType,
          from: null,
          target: null,
          participants: data.participants || [],
          invited: data.invited || [],
          participantProfiles: data.participantProfiles || {},
          isGroupAdd: (data.participants || []).length > 2,
        });
        ensureTimerRunning();
        sendMediaState(mutedRef.current, camOffRef.current);

        // Newly joined peer sends CALL_OFFER to ALL existing participants in parallel (fast & collision-free!)
        await Promise.all((data.existingParticipants || []).map(async (peer) => {
          try {
            const conn = getOrCreatePC(peer, data.callId);
            const offer = await conn.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: data.callType === 'video',
            });
            await conn.setLocalDescription(offer);
            socket.send({
              type: 'CALL_OFFER',
              callId: data.callId,
              target: peer,
              offer: conn.localDescription.toJSON(),
              callType: data.callType,
            });
          } catch {
            notify(`Failed connecting to ${peer}`);
          }
        }));
      }),

      socket.on('CALL_PARTICIPANT_JOINED', (data) => {
        if (callIdRef.current && data.callId !== callIdRef.current) return;
        setCallState((prev) => ({
          ...prev,
          status: 'active',
          participants: data.participants || prev.participants,
          invited: data.invited || prev.invited,
          participantProfiles: { ...(prev.participantProfiles || {}), ...(data.participantProfiles || {}) },
        }));
        ensureTimerRunning();
        if (data.username !== myUsernameRef.current) {
          notify(`${data.username} joined the call`);
        }
      }),

      socket.on('CALL_OFFER', async (data) => {
        if (!data.from || !data.offer) return;
        if (data.callId && callIdRef.current && data.callId !== callIdRef.current) return;
        try {
          const cid = data.callId || callIdRef.current;
          const conn = getOrCreatePC(data.from, cid);
          if (conn.signalingState !== 'stable') {
            try { await conn.setLocalDescription({ type: 'rollback' }); } catch {}
          }
          await conn.setRemoteDescription(new RTCSessionDescription(data.offer));
          remoteSetRef.current.set(data.from, true);
          await flushIceFor(data.from);
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          socket.send({
            type: 'CALL_ANSWER',
            callId: cid,
            target: data.from,
            answer: conn.localDescription.toJSON(),
          });
          setCallState((prev) => (prev.status === 'idle' ? prev : { ...prev, status: 'active' }));
          ensureTimerRunning();
          sendMediaState(mutedRef.current, camOffRef.current);
        } catch {
          notify(`Could not answer peer ${data.from}`);
        }
      }),

      socket.on('CALL_ANSWER', async (data) => {
        if (!data.from || !data.answer) return;
        if (data.callId && callIdRef.current && data.callId !== callIdRef.current) return;
        const conn = pcsRef.current.get(data.from);
        if (!conn || conn.signalingState !== 'have-local-offer') return;
        try {
          await conn.setRemoteDescription(new RTCSessionDescription(data.answer));
          remoteSetRef.current.set(data.from, true);
          await flushIceFor(data.from);
          setCallState((prev) => ({ ...prev, status: 'active' }));
          ensureTimerRunning();
          sendMediaState(mutedRef.current, camOffRef.current);
        } catch {}
      }),

      socket.on('ICE_CANDIDATE', async (data) => {
        if (!data.candidate || !data.from) return;
        if (data.callId && callIdRef.current && data.callId !== callIdRef.current) return;
        const conn = pcsRef.current.get(data.from);
        if (conn && remoteSetRef.current.get(data.from)) {
          try { await conn.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
        } else {
          const arr = iceBufRef.current.get(data.from) || [];
          arr.push(data.candidate);
          iceBufRef.current.set(data.from, arr);
        }
      }),

      socket.on('CALL_MEDIA_STATE', (data) => {
        if (!data.username) return;
        if (data.callId && callIdRef.current && data.callId !== callIdRef.current) return;
        setPeerMedia((prev) => ({
          ...prev,
          [data.username]: {
            muted: Boolean(data.muted),
            camOff: Boolean(data.camOff),
            screenSharing: Boolean(data.screenSharing),
          },
        }));
      }),

      socket.on('CALL_VIDEO_UPGRADE_REQUEST', (data) => {
        if (!data.callId || (callIdRef.current && data.callId !== callIdRef.current)) return;
        if (callTypeRef.current === 'video') return;
        setVideoUpgradeRequest({ callId: data.callId, from: data.from });
        notify(`${data.from} wants to switch this voice call to video.`);
      }),

      socket.on('CALL_VIDEO_UPGRADE_ACCEPTED', (data) => {
        if (!data.callId || (callIdRef.current && data.callId !== callIdRef.current)) return;
        setVideoUpgradeRequest(null);
        setVideoUpgradePending(false);
        performVideoUpgrade();
      }),

      socket.on('CALL_VIDEO_UPGRADE_DECLINED', (data) => {
        if (!data.callId || (callIdRef.current && data.callId !== callIdRef.current)) return;
        setVideoUpgradePending(false);
        notify(`${data.from || 'Participant'} declined the video call request.`);
      }),

      socket.on('CALL_PARTICIPANT_LEFT', (data) => {
        if (callIdRef.current && data.callId !== callIdRef.current) return;
        closePeer(data.username);
        setCallState((prev) => ({
          ...prev,
          participants: data.participants || prev.participants.filter((u) => u !== data.username),
          invited: data.invited || prev.invited,
        }));
        notify(`${data.username} left the call`);
      }),

      socket.on('CALL_DECLINED', (data) => {
        if (callIdRef.current && data.callId !== callIdRef.current) return;
        setCallState((prev) => ({
          ...prev,
          invited: data.invited || prev.invited.filter((u) => u !== data.username),
          participants: data.participants || prev.participants,
        }));
        if (data.reason === 'no_answer') {
          notify(`${data.username} didn't answer`);
        } else if (data.reason === 'disconnected') {
          notify(`${data.username} went offline`);
        } else {
          notify(`${data.username} declined the call`);
        }
      }),

      socket.on('CALL_CANCELLED', (data) => {
        if (pendingIncomingRef.current?.callId === data.callId || callIdRef.current === data.callId) {
          acceptingRef.current = false;
          if (data.reason === 'missed') notify('Missed call');
          else if (data.reason === 'answered_elsewhere') notify('Call answered on another tab/device');
          cleanup();
        }
      }),

      socket.on('CALL_ENDED', (data) => {
        if (!data.callId || (!callIdRef.current && !pendingIncomingRef.current)) return;
        if (callIdRef.current && data.callId !== callIdRef.current) return;
        acceptingRef.current = false;
        if (data.reason === 'declined') notify('Call was declined');
        else if (data.reason === 'no_answer') notify('No answer');
        else notify('Call ended');
        cleanup();
      }),

      socket.on('CALL_ERROR', (data) => {
        notify(data.message || 'Call error');
        if (data.fatal) cleanup();
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [cleanup, closePeer, ensureTimerRunning, fetchIceServers, flushIceFor, getOrCreatePC, notify, performVideoUpgrade, sendMediaState]);

  return {
    callState,
    localVideoStream,
    remoteStreams,
    streamRev,
    peerMedia,
    peerStatus,
    isMuted,
    isCamOff,
    facingMode,
    callTimer,
    minimized,
    setMinimized,
    showAddModal,
    setShowAddModal,
    startCall,
    addParticipant,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCam,
    switchCamera,
    isScreenSharing,
    toggleScreenShare,
    videoUpgradeRequest,
    videoUpgradePending,
    requestVideoUpgrade,
    acceptVideoUpgrade,
    declineVideoUpgrade,
    ringBlocked,
    enableRingSound: () => {
      getRingAudioCtx();
      requestNotificationPermissionSafe();
      const ok = playIncomingBurst();
      if (ok) setRingBlocked(false);
    },
  };
}

// ─────────────────────────────────────────────
// Individual Video / Audio Tile (No black screen!)
// ─────────────────────────────────────────────
function VideoTile({
  name,
  profile,
  stream,
  streamRev = 0,
  connStatus = 'connected',
  isLocal = false,
  mirror = false,
  screenSharing = false,
  isVideoCall = true,
  muted = false,
  camOff = false,
  mini = false,
}) {
  const videoRef = useRef(null);
  const [hasFrames, setHasFrames] = useState(false);

  const hasVideoTrack = Boolean(
    stream &&
    stream.getVideoTracks &&
    stream.getVideoTracks().some((t) => t.readyState !== 'ended') &&
    !camOff
  );
  const shouldShowVideoEl = isVideoCall && hasVideoTrack;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (!shouldShowVideoEl || !stream) {
      if (el.srcObject) el.srcObject = null;
      setHasFrames(false);
      return;
    }
    // Only reassign srcObject when stream instance actually changes (prevents mobile decoder black flash)
    if (el.srcObject !== stream) {
      el.srcObject = stream;
      setHasFrames(false);
    }
    let alive = true;
    const markLive = () => {
      if (alive && el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFrames(true);
      }
    };
    el.onloadedmetadata = () => {
      el.play().catch(() => {});
      markLive();
    };
    el.onloadeddata = markLive;
    el.onplaying = markLive;
    el.onresize = markLive;
    el.play().catch(() => {});
    markLive();

    // Safety poll for Samsung Internet / Android WebView where onplaying can fire late after camera flip
    let checks = 0;
    const pollIv = setInterval(() => {
      checks += 1;
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFrames(true);
        clearInterval(pollIv);
      } else if (checks >= 20) {
        clearInterval(pollIv);
      }
    }, 150);

    return () => {
      alive = false;
      clearInterval(pollIv);
      el.onloadedmetadata = null;
      el.onloadeddata = null;
      el.onplaying = null;
      el.onresize = null;
    };
  }, [stream, streamRev, shouldShowVideoEl, mini]);

  // Reset frame indicator when camera turns off
  useEffect(() => {
    if (!shouldShowVideoEl) setHasFrames(false);
  }, [shouldShowVideoEl]);

  const label = isLocal ? 'You' : (profile?.displayName || name);
  const statusText = (() => {
    if (camOff) return 'Camera off';
    if (isLocal) return 'Starting camera…';
    if (connStatus === 'failed') return 'Network blocked — try Wi-Fi or reconnect';
    if (connStatus === 'reconnecting') return 'Trying relay server…';
    return 'Connecting video…';
  })();

  return (
    <div
      className={`gc-tile ${isLocal ? 'is-local' : ''} ${mini ? 'is-mini' : ''}`}
      onClick={() => {
        // Mobile tap-to-play safety unlock
        if (videoRef.current && videoRef.current.paused && shouldShowVideoEl) {
          videoRef.current.play().catch(() => {});
        }
      }}
    >
      {shouldShowVideoEl && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          webkit-playsinline="true"
          muted
          className={`gc-video ${mirror && !screenSharing ? 'mirror' : ''} ${screenSharing ? 'screen' : ''} ${hasFrames ? 'ready' : 'loading'}`}
        />
      )}
      {(!shouldShowVideoEl || !hasFrames) && (
        <div className="gc-tile-fallback">
          <CallAvatar name={name} src={profile?.avatar} size={mini ? 38 : 68} />
          {!mini && (
            <span className={`gc-cam-off-tag ${connStatus === 'failed' ? 'err' : ''}`}>
              {statusText}
            </span>
          )}
        </div>
      )}
      <div className="gc-tile-label">
        <span>{label}</span>
        {screenSharing && <span className="gc-muted-dot" title="Sharing screen"><IcoMonitor size={12} /></span>}
        {muted && <span className="gc-muted-dot" title="Muted"><IcoVolumeOff size={12} /></span>}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Persistent Hidden Audio Track Player
// ─────────────────────────────────────────────
function PeerAudioElement({ stream, streamRev = 0 }) {
  const audioRef = useRef(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return undefined;
    if (!stream) {
      if (el.srcObject) el.srcObject = null;
      return undefined;
    }
    if (el.srcObject !== stream) el.srcObject = stream;
    let cancelled = false;
    let cleanup = null;
    el.play().catch(() => {
      if (cancelled) return;
      const retry = () => {
        el.play().catch(() => {});
        if (cleanup) cleanup();
      };
      cleanup = () => {
        window.removeEventListener('pointerdown', retry);
        window.removeEventListener('click', retry);
        cleanup = null;
      };
      window.addEventListener('pointerdown', retry, { passive: true });
      window.addEventListener('click', retry, { passive: true });
    });
    return () => {
      cancelled = true;
      if (cleanup) cleanup();
    };
  }, [stream, streamRev]);
  return <audio ref={audioRef} autoPlay playsInline style={{ display: 'none' }} />;
}

// ─────────────────────────────────────────────
// Add Friend To Ongoing Call Modal
// ─────────────────────────────────────────────
function AddToCallModal({ friends = [], participants = [], invited = [], onInvite, onClose }) {
  const [query, setQuery] = useState('');
  const inCallSet = new Set(participants);
  const invitedSet = new Set(invited);

  const filtered = friends
    .filter((f) => {
      if (!query.trim()) return true;
      const q = query.trim().toLowerCase();
      return (
        (f.username || '').toLowerCase().includes(q) ||
        (f.name || f.displayName || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => Number(Boolean(b.online)) - Number(Boolean(a.online)));

  return (
    <div className="gc-add-backdrop" onClick={onClose}>
      <div className="gc-add-card" onClick={(e) => e.stopPropagation()}>
        <div className="gc-add-hdr">
          <div>
            <h3>Add Friend to Call</h3>
            <p>Add any of your online friends — they do not need to be friends with other members in the call.</p>
          </div>
          <button className="gc-add-close" onClick={onClose} title="Close"><IcoX size={15} /></button>
        </div>

        <input
          className="gc-add-search"
          placeholder="Search your friends..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />

        <div className="gc-add-list">
          {filtered.length === 0 && (
            <div className="gc-add-empty">No friends found. Add friends first from the Friends tab!</div>
          )}
          {filtered.map((f) => {
            const isIn = inCallSet.has(f.username);
            const isRinging = invitedSet.has(f.username);
            return (
              <div key={f.username} className="gc-add-item">
                <div className="gc-add-user">
                  <div className="gc-add-avatar-wrap">
                    <CallAvatar name={f.username} src={f.avatarUrl || f.avatar} size={38} />
                    <span className={`gc-presence-dot ${f.online ? 'on' : ''}`} />
                  </div>
                  <div>
                    <div className="gc-add-name">{f.name || f.displayName || f.username}</div>
                    <div className="gc-add-sub">
                      @{f.username} · {f.online ? 'Online' : 'Offline'}
                    </div>
                  </div>
                </div>
                {isIn ? (
                  <span className="gc-status-pill in">In call</span>
                ) : isRinging ? (
                  <span className="gc-status-pill ring">Ringing…</span>
                ) : (
                  <button
                    className="gc-add-btn"
                    disabled={!f.online}
                    onClick={() => onInvite(f.username)}
                  >
                    + Add
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Main Group Call Overlay (Full + Minimized PiP)
// ─────────────────────────────────────────────
export function GroupCallOverlay({
  myUsername,
  friends,
  callState,
  localVideoStream,
  remoteStreams,
  streamRev = {},
  peerMedia,
  peerStatus = {},
  isMuted,
  isCamOff,
  facingMode = 'user',
  callTimer,
  minimized,
  setMinimized,
  showAddModal,
  setShowAddModal,
  onAccept,
  onReject,
  onEnd,
  onToggleMute,
  onToggleCam,
  onSwitchCamera,
  isScreenSharing = false,
  onToggleScreenShare,
  videoUpgradeRequest = null,
  videoUpgradePending = false,
  onRequestVideoUpgrade,
  onAcceptVideoUpgrade,
  onDeclineVideoUpgrade,
  onAddParticipant,
  ringBlocked = false,
  onEnableRingSound,
}) {
  const [pipPos, setPipPos] = useState(null);
  const [collabPanel, setCollabPanel] = useState(null); // null | 'whiteboard' | 'polls'
  const [polls, setPolls] = useState([]);
  const dragRef = useRef(null);

  useEffect(() => {
    if (callState.status === 'idle') {
      setCollabPanel(null);
      setPolls([]);
    }
  }, [callState.status]);

  useEffect(() => {
    const cid = callState.callId;
    if (!cid) return undefined;
    const offCreate = socket.on('CALL_POLL_CREATE', (d) => {
      if (d?.callId !== cid || !d.poll) return;
      setPolls((prev) => (prev.some((p) => p.id === d.poll.id) ? prev : [d.poll, ...prev]));
    });
    const offVote = socket.on('CALL_POLL_VOTE', (d) => {
      if (d?.callId !== cid || !d.pollId || !d.from) return;
      setPolls((prev) => prev.map((p) => (
        p.id === d.pollId ? { ...p, votes: { ...(p.votes || {}), [d.from]: d.optionId } } : p
      )));
    });
    const offClose = socket.on('CALL_POLL_CLOSE', (d) => {
      if (d?.callId !== cid || !d.pollId) return;
      setPolls((prev) => prev.map((p) => (p.id === d.pollId ? { ...p, closed: true } : p)));
    });
    return () => {
      offCreate();
      offVote();
      offClose();
    };
  }, [callState.callId]);

  const onPipPointerDown = (e) => {
    if (e.target.closest('button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: window.innerWidth - rect.right,
      origBottom: window.innerHeight - rect.bottom,
    };
    const onMove = (ev) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      const nextRight = Math.max(10, Math.min(window.innerWidth - rect.width - 10, dragRef.current.origRight - dx));
      const nextBottom = Math.max(10, Math.min(window.innerHeight - rect.height - 10, dragRef.current.origBottom - dy));
      setPipPos({ right: nextRight, bottom: nextBottom });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (callState.status === 'idle') return null;

  const isVideo = callState.type === 'video';
  const isActive = callState.status === 'active';
  const isIncoming = callState.status === 'incoming';
  const profiles = callState.participantProfiles || {};
  const remotePeers = (callState.participants || []).filter((u) => u !== myUsername);
  const invitedList = callState.invited || [];
  const totalCount = Math.max(1, (callState.participants || []).length);
  const isGroup = remotePeers.length >= 2 || (isIncoming && (callState.participants || []).length >= 2);
  const gridCount = 1 + remotePeers.length;

  const callTitle = (() => {
    if (isIncoming) {
      const fromName = profiles[callState.from]?.displayName || callState.from;
      if (callState.isGroupAdd && (callState.participants || []).length > 1) {
        return `${fromName} invited you to a group call`;
      }
      return fromName;
    }
    if (remotePeers.length === 0) {
      const firstInv = invitedList[0] || callState.target;
      return profiles[firstInv]?.displayName || firstInv || 'Calling…';
    }
    if (remotePeers.length === 1) {
      return profiles[remotePeers[0]]?.displayName || remotePeers[0];
    }
    return `Group Call (${totalCount})`;
  })();

  const subStatus = (() => {
    if (isIncoming) {
      const others = (callState.participants || []).filter((u) => u !== callState.from);
      if (others.length) {
        return `With ${others.map((u) => profiles[u]?.displayName || u).join(', ')}`;
      }
      return `Incoming ${isVideo ? 'video' : 'voice'} call`;
    }
    if (callState.status === 'calling') {
      return invitedList.length ? `Ringing ${invitedList.join(', ')}…` : 'Calling…';
    }
    if (invitedList.length) {
      return `${fmtDuration(callTimer)} · Ringing ${invitedList.join(', ')}…`;
    }
    if (remotePeers.length && remotePeers.every((p) => peerStatus[p] === 'connecting')) {
      return `${fmtDuration(callTimer)} · Connecting…`;
    }
    return fmtDuration(callTimer);
  })();

  return (
    <>
      <div style={{ display: 'none' }}>
        {Object.entries(remoteStreams).map(([peer, stream]) => (
          <PeerAudioElement key={peer} stream={stream} streamRev={streamRev[peer] || 0} />
        ))}
      </div>

      {showAddModal && (
        <AddToCallModal
          friends={friends}
          participants={callState.participants || []}
          invited={invitedList}
          onInvite={(uname) => onAddParticipant(uname)}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {minimized && !isIncoming && (
        <div
          className={`gc-pip ${isVideo ? 'video' : 'audio'}`}
          style={pipPos ? { right: pipPos.right, bottom: pipPos.bottom } : undefined}
          onPointerDown={onPipPointerDown}
        >
          {isVideo ? (
            <div className="gc-pip-preview" onClick={() => setMinimized(false)}>
              {remotePeers.length > 0 ? (
                <VideoTile
                  name={remotePeers[0]}
                  profile={profiles[remotePeers[0]]}
                  stream={remoteStreams[remotePeers[0]]}
                  streamRev={streamRev[remotePeers[0]] || 0}
                  connStatus={peerStatus[remotePeers[0]] || 'connecting'}
                  isVideoCall={true}
                  muted={peerMedia[remotePeers[0]]?.muted}
                  camOff={peerMedia[remotePeers[0]]?.camOff}
                  screenSharing={peerMedia[remotePeers[0]]?.screenSharing}
                  mini
                />
              ) : (
                <VideoTile
                  name={myUsername}
                  stream={localVideoStream}
                  isLocal
                  mirror={facingMode === 'user'}
                  isVideoCall={true}
                  muted={isMuted}
                  camOff={isCamOff}
                  mini
                />
              )}
              {remotePeers.length > 1 && (
                <span className="gc-pip-extra">+{remotePeers.length - 1}</span>
              )}
            </div>
          ) : (
            <div className="gc-pip-audio-head" onClick={() => setMinimized(false)}>
              <div className="gc-pip-avatars">
                {(remotePeers.length ? remotePeers : [invitedList[0] || callState.target || myUsername]).slice(0, 3).map((u) => (
                  <CallAvatar key={u} name={u} src={profiles[u]?.avatar} size={28} />
                ))}
              </div>
              <div className="gc-pip-meta">
                <div className="gc-pip-title">{callTitle}</div>
                <div className="gc-pip-time">
                  <span className="gc-live-dot" />
                  {callState.status === 'calling' ? 'Ringing…' : fmtDuration(callTimer)}
                </div>
              </div>
            </div>
          )}

          {isVideo && (
            <div className="gc-pip-overlay-top" onClick={() => setMinimized(false)}>
              <span className="gc-pip-timer">
                <span className="gc-live-dot" />
                {callState.status === 'calling' ? 'Calling…' : fmtDuration(callTimer)}
              </span>
              <span className="gc-pip-count">{totalCount}</span>
            </div>
          )}

          <div className="gc-pip-actions">
            <button className={`gc-pip-btn ${isMuted ? 'warn' : ''}`} onClick={onToggleMute} title={isMuted ? 'Unmute' : 'Mute'}>
              <MicIcon muted={isMuted} />
            </button>
            {isVideo && (
              <button className={`gc-pip-btn ${isCamOff ? 'warn' : ''}`} onClick={onToggleCam} title={isCamOff ? 'Camera On' : 'Camera Off'}>
                <CamIcon off={isCamOff} />
              </button>
            )}
            <button className="gc-pip-btn add" onClick={() => setShowAddModal(true)} title="Add friend to call">
              <AddPersonIcon />
            </button>
            <button className="gc-pip-btn" onClick={() => setMinimized(false)} title="Expand call">
              <ExpandIcon />
            </button>
            <button className="gc-pip-btn end" onClick={onEnd} title="End call">
              <PhoneOffIcon />
            </button>
          </div>
        </div>
      )}

      {isIncoming && (
        <div className="gc-incoming-overlay">
          <div className="gc-inc-banner" role="alertdialog" aria-live="assertive">
            <div className="gc-inc-topbar">
              <span className="gc-inc-badge">
                <span className="gc-ring-bell"><BellRingIcon /></span>
                <span>{isVideo ? 'Incoming Video Call' : 'Incoming Voice Call'}</span>
              </span>
              {ringBlocked && onEnableRingSound && (
                <button className="gc-sound-chip icon-chip" onClick={onEnableRingSound} title="Tap to play ringtone">
                  <IcoBell size={12} /> Ring Sound
                </button>
              )}
            </div>

            <div className="gc-inc-profile-row">
              <div className="gc-avatar-pulse">
                <CallAvatar name={callState.from || '?'} src={profiles[callState.from]?.avatar} size={82} />
                <div className="gc-ring r1" />
                <div className="gc-ring r2" />
                <div className="gc-ring r3" />
              </div>
              <h2 className="gc-inc-title">{callTitle}</h2>
              <p className="gc-inc-sub">
                @{callState.from} · {subStatus}
              </p>
              {isGroup && (
                <div className="gc-inc-chips">
                  {(callState.participants || []).map((u) => (
                    <span key={u} className="gc-inc-chip">{profiles[u]?.displayName || u}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="gc-inc-actions">
              <button className="gc-inc-action-btn reject" onClick={onReject} title="Decline call">
                <PhoneOffIcon />
                <span>Decline</span>
              </button>
              <button className="gc-inc-action-btn accept" onClick={onAccept} title="Accept call">
                <PhoneAcceptIcon />
                <span>Accept</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!minimized && !isIncoming && (
        <div className="gc-backdrop">
          <div className={`gc-modal ${isVideo && isActive ? 'video-active' : 'audio-mode'}`}>
            <div className="gc-header">
              <div className="gc-header-left">
                <button className="gc-hdr-btn" onClick={() => setMinimized(true)} title="Minimize & Chat">
                  <MinimizeIcon />
                  <span>Chat</span>
                </button>
              </div>
              <div className="gc-header-center">
                <div className="gc-header-title">{callTitle}</div>
                <div className="gc-header-sub">
                  {isActive && <span className="gc-live-dot" />}
                  {subStatus}
                </div>
              </div>
              <div className="gc-header-right">
                <button className="gc-hdr-btn add" onClick={() => setShowAddModal(true)} title="Add friend to call">
                  <AddPersonIcon />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {isVideo && isActive ? (
              remotePeers.length === 1 ? (
                <div className="gc-solo-stage">
                  <VideoTile
                    name={remotePeers[0]}
                    profile={profiles[remotePeers[0]]}
                    stream={remoteStreams[remotePeers[0]]}
                    streamRev={streamRev[remotePeers[0]] || 0}
                    connStatus={peerStatus[remotePeers[0]] || 'connecting'}
                    isVideoCall={true}
                    muted={peerMedia[remotePeers[0]]?.muted}
                    camOff={peerMedia[remotePeers[0]]?.camOff}
                    screenSharing={peerMedia[remotePeers[0]]?.screenSharing}
                  />
                  <div className="gc-self-pip">
                    <VideoTile
                      name={myUsername}
                      stream={localVideoStream}
                      isLocal
                      mirror={facingMode === 'user' && !isScreenSharing}
                      screenSharing={isScreenSharing}
                      isVideoCall={true}
                      muted={isMuted}
                      camOff={isCamOff && !isScreenSharing}
                    />
                  </div>
                </div>
              ) : (
                <div className={`gc-grid count-${Math.min(gridCount, 6)}`}>
                  {remotePeers.map((peer) => (
                    <VideoTile
                      key={peer}
                      name={peer}
                      profile={profiles[peer]}
                      stream={remoteStreams[peer]}
                      streamRev={streamRev[peer] || 0}
                      connStatus={peerStatus[peer] || 'connecting'}
                      isVideoCall={true}
                      muted={peerMedia[peer]?.muted}
                      camOff={peerMedia[peer]?.camOff}
                      screenSharing={peerMedia[peer]?.screenSharing}
                    />
                  ))}
                  <VideoTile
                    name={myUsername}
                    stream={localVideoStream}
                    isLocal
                    mirror={facingMode === 'user' && !isScreenSharing}
                    screenSharing={isScreenSharing}
                    isVideoCall={true}
                    muted={isMuted}
                    camOff={isCamOff && !isScreenSharing}
                  />
                </div>
              )
            ) : (
              <div className="gc-audio-stage">
                <div className="gc-audio-grid">
                  {callState.status === 'calling' && remotePeers.length === 0 ? (
                    <div className="gc-calling-center">
                      <div className="gc-avatar-pulse">
                        <CallAvatar
                          name={invitedList[0] || callState.target || '?'}
                          src={profiles[invitedList[0] || callState.target]?.avatar}
                          size={86}
                        />
                        <div className="gc-ring r1" />
                        <div className="gc-ring r2" />
                        <div className="gc-ring r3" />
                      </div>
                      <p className="gc-calling-label">{callTitle}</p>
                      <span className="gc-ringing-pill">
                        <span className="gc-ring-bell"><BellRingIcon /></span>
                        <span>Ringing</span>
                        <span className="gc-ringing-dots"><span /><span /><span /></span>
                      </span>
                    </div>
                  ) : (
                    <>
                      {remotePeers.map((peer) => (
                        <div key={peer} className="gc-audio-card">
                          <CallAvatar name={peer} src={profiles[peer]?.avatar} size={68} />
                          <span className="gc-audio-name">{profiles[peer]?.displayName || peer}</span>
                          {peerMedia[peer]?.muted && <span className="gc-audio-muted">Muted</span>}
                          {peerStatus[peer] === 'connecting' && <span className="gc-audio-ringing">Connecting…</span>}
                          {peerStatus[peer] === 'reconnecting' && <span className="gc-audio-ringing">Trying relay…</span>}
                          {peerStatus[peer] === 'failed' && <span className="gc-audio-muted">Network blocked</span>}
                        </div>
                      ))}
                      <div className="gc-audio-card is-self">
                        <CallAvatar name={myUsername} src={profiles[myUsername]?.avatar} size={68} />
                        <span className="gc-audio-name">You</span>
                        {isMuted && <span className="gc-audio-muted">Muted</span>}
                      </div>
                      {invitedList.map((inv) => (
                        <div key={inv} className="gc-audio-card ringing">
                          <CallAvatar name={inv} src={profiles[inv]?.avatar} size={68} />
                          <span className="gc-audio-name">{profiles[inv]?.displayName || inv}</span>
                          <span className="gc-audio-ringing">Ringing…</span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
                <div className="gc-audio-add-wrap">
                  {isActive && !isVideo && onRequestVideoUpgrade && (
                    <button
                      type="button"
                      className={`gc-audio-add-btn gc-upgrade-video-btn ${videoUpgradePending ? 'pending' : ''}`}
                      disabled={videoUpgradePending}
                      onClick={onRequestVideoUpgrade}
                      title="Request to switch this voice call to video without hanging up"
                    >
                      <CamIcon off={false} />
                      <span>{videoUpgradePending ? 'Waiting for reply…' : 'Switch to Video'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="gc-audio-add-btn"
                    onClick={() => setShowAddModal(true)}
                  >
                    <AddPersonIcon />
                    <span>Add Friend to Call</span>
                  </button>
                </div>
              </div>
            )}

            {isActive && collabPanel === 'whiteboard' && (
              <SharedWhiteboard
                callId={callState.callId}
                onClose={() => setCollabPanel(null)}
              />
            )}

            {isActive && collabPanel === 'polls' && (
              <CallPollsPanel
                callId={callState.callId}
                myUsername={myUsername}
                polls={polls}
                setPolls={setPolls}
                onClose={() => setCollabPanel(null)}
              />
            )}

            <div className="gc-controls">
              <>
                  <button className={`gc-ctrl ${isMuted ? 'warn' : ''}`} onClick={onToggleMute} title={isMuted ? 'Unmute' : 'Mute'}>
                    <MicIcon muted={isMuted} />
                  </button>
                  {isVideo && (
                    <button className={`gc-ctrl ${isCamOff ? 'warn' : ''}`} onClick={onToggleCam} title={isCamOff ? 'Turn camera on' : 'Turn camera off'}>
                      <CamIcon off={isCamOff} />
                    </button>
                  )}
                  {!isVideo && isActive && onRequestVideoUpgrade && (
                    <button
                      className={`gc-ctrl upgrade-video ${videoUpgradePending ? 'warn' : ''}`}
                      onClick={onRequestVideoUpgrade}
                      disabled={videoUpgradePending}
                      title={videoUpgradePending ? 'Waiting for permission…' : 'Switch to video call'}
                    >
                      <CamIcon off={false} />
                    </button>
                  )}
                  {isVideo && isActive && (
                    <button className="gc-ctrl" onClick={onSwitchCamera} title="Switch front/back camera">
                      <FlipCamIcon />
                    </button>
                  )}
                  {isVideo && isActive && onToggleScreenShare && (
                    <button
                      className={`gc-ctrl ${isScreenSharing ? 'share-active' : ''}`}
                      onClick={onToggleScreenShare}
                      title={isScreenSharing ? 'Stop screen share' : 'Share screen'}
                    >
                      <ScreenShareIcon active={isScreenSharing} />
                    </button>
                  )}
                  {isActive && (
                    <button
                      className={`gc-ctrl ${collabPanel === 'whiteboard' ? 'share-active' : ''}`}
                      onClick={() => setCollabPanel((p) => (p === 'whiteboard' ? null : 'whiteboard'))}
                      title="Shared Whiteboard"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>
                  )}
                  {isActive && (
                    <button
                      className={`gc-ctrl ${collabPanel === 'polls' ? 'share-active' : ''}`}
                      onClick={() => setCollabPanel((p) => (p === 'polls' ? null : 'polls'))}
                      title="Live Polls"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 20V10" /><path d="M12 20V4" /><path d="M6 20v-6" />
                      </svg>
                    </button>
                  )}
                  <button className="gc-ctrl add" onClick={() => setShowAddModal(true)} title="Add friend to this call">
                    <AddPersonIcon />
                  </button>
                  <button className="gc-ctrl chat" onClick={() => setMinimized(true)} title="Minimise & Chat">
                    <ChatBubbleIcon />
                  </button>
                  <button className="gc-ctrl end" onClick={onEnd} title="Leave / End call">
                    <PhoneOffIcon />
                  </button>
                </>
            </div>
          </div>
        </div>
      )}

      {videoUpgradeRequest && isActive && !isVideo && (
        <div className="gc-upgrade-prompt-backdrop">
          <div className="gc-upgrade-prompt-card" role="dialog" aria-modal="true" aria-label="Video call request">
            <div className="gc-upgrade-prompt-icon">
              <CamIcon off={false} />
            </div>
            <div className="gc-upgrade-prompt-body">
              <h4>Switch to video call?</h4>
              <p>
                <strong>@{videoUpgradeRequest.from}</strong> wants to convert this voice call into a video call. Your call will stay connected.
              </p>
            </div>
            <div className="gc-upgrade-prompt-actions">
              <button type="button" className="gc-upgrade-decline" onClick={onDeclineVideoUpgrade}>
                Keep Audio
              </button>
              <button type="button" className="gc-upgrade-accept" onClick={onAcceptVideoUpgrade}>
                Accept Video
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
