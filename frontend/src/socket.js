const NON_QUEUEABLE_TYPES = new Set([
  'PING',
  'TYPING',
  'PRIVATE_TYPING',
  'CALL_OFFER',
  'CALL_ANSWER',
  'ICE_CANDIDATE',
]);

class SocketManager {
  constructor(url) {
    this.url = url;
    this.handlers = {};
    this.queue = [];
    this._rejoinPayloads = []; // re-sent on every reconnect
    this._connected = false;
    this.status = 'connecting';
    this.rttMs = null;
    this._pingTimer = null;
    this._reconnectTimer = null;
    this._reconnectAttempt = 0;
    this._lastPongAt = Date.now();
    this._bindBrowserEvents();
    this._connect();
  }

  _bindBrowserEvents() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', () => {
      this._reconnectAttempt = 0;
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        this._clearReconnectTimer();
        this._connect();
      } else if (this.ws.readyState === WebSocket.OPEN) {
        this._sendPingNow();
      }
    });
    window.addEventListener('offline', () => {
      this._connected = false;
      this._setStatus('reconnecting');
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // Mobile browsers often leave a dead half-open socket after backgrounding
        if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
          this._reconnectAttempt = 0;
          this._clearReconnectTimer();
          this._connect();
          return;
        }
        if (this.ws.readyState === WebSocket.OPEN) {
          const sentAt = Date.now();
          this._sendPingNow();
          setTimeout(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN && this._lastPongAt < sentAt) {
              try { this.ws.close(); } catch {}
            }
          }, 4500);
        }
      });
    }
  }

  _clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this._reconnectTimer) return;
    const delays = [1000, 1500, 2500, 4000, 6000];
    const delay = delays[Math.min(this._reconnectAttempt, delays.length - 1)];
    this._reconnectAttempt += 1;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this._connect();
    }, delay);
  }

  _setStatus(next) {
    if (this.status === next) return;
    this.status = next;
    this._trigger('_status', { status: next });
  }

  _sendPingNow() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      } catch {}
    }
  }

  _startPing() {
    this._stopPing();
    this._sendPingNow();
    this._pingTimer = setInterval(() => this._sendPingNow(), 22000);
  }

  _stopPing() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _connect() {
    this._clearReconnectTimer();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this._setStatus('reconnecting');
      this._scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this._connected = true;
      this._reconnectAttempt = 0;
      this._lastPongAt = Date.now();
      this._setStatus('connected');
      // Re-send AUTH / JOIN payloads first (handles Render spin-down & mobile switches)
      this._rejoinPayloads.forEach((p) => {
        try { ws.send(JSON.stringify(p)); } catch {}
      });
      // Then flush queued non-transient messages
      const pending = this.queue.slice();
      this.queue = [];
      pending.forEach((msg) => {
        try { ws.send(msg); } catch {}
      });
      this._startPing();
      this._trigger('_connected', {});
    };

    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this._lastPongAt = Date.now();
      try {
        const data = JSON.parse(e.data);
        if (data.type === 'PONG' && data.ts) {
          this.rttMs = Math.max(1, Date.now() - Number(data.ts));
          this._trigger('_latency', { rttMs: this.rttMs });
          return;
        }
        this._trigger(data.type, data);
      } catch {}
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this._connected = false;
      this._stopPing();
      this._setStatus('reconnecting');
      this._trigger('_disconnected', {});
      this._scheduleReconnect();
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      this._connected = false;
      try { ws.close(); } catch {}
    };
  }

  _trigger(type, data) {
    (this.handlers[type] || []).forEach((h) => h(data));
  }

  // Register payloads to auto-resend on every reconnect (AUTH, JOIN)
  setRejoinPayloads(payloads) {
    this._rejoinPayloads = payloads;
  }

  clearRejoinPayloads() {
    this._rejoinPayloads = [];
  }

  send(data) {
    const msg = JSON.stringify(data);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(msg);
        return;
      } catch {}
    }
    if (data?.type && NON_QUEUEABLE_TYPES.has(data.type)) {
      return;
    }
    if (this.queue.length >= 60) {
      this.queue.shift();
    }
    this.queue.push(msg);
  }

  on(type, handler) {
    if (!this.handlers[type]) this.handlers[type] = [];
    this.handlers[type].push(handler);
    return () => this.off(type, handler);
  }

  off(type, handler) {
    if (this.handlers[type]) {
      this.handlers[type] = this.handlers[type].filter((h) => h !== handler);
    }
  }
}

const RENDER_URL = 'wss://prodigy-trackcode-4.onrender.com';

function resolveWsUrl() {
  if (process.env.REACT_APP_WS_URL) return process.env.REACT_APP_WS_URL;
  const host = window.location.hostname;
  if (window.location.port === '3000') {
    return `ws://${host}:3001`;
  }
  if (host.endsWith('.vercel.app') || host.endsWith('.netlify.app')) {
    return RENDER_URL;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

const WS_URL = resolveWsUrl();

const socket = new SocketManager(WS_URL);
export default socket;
