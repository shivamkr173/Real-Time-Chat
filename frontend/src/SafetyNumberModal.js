import React, { useEffect, useState } from 'react';
import { IcoShield, IcoLock, IcoCopy, IcoCheck, IcoDownload, IcoX } from './Icons';

async function computeSafetyNumber(myUsername, myPubKey, peerUsername, peerPubKey) {
  if (!myPubKey?.x || !peerPubKey?.x) return null;
  const pair = [
    { u: myUsername || '', k: `${myPubKey.x}.${myPubKey.y || ''}` },
    { u: peerUsername || '', k: `${peerPubKey.x}.${peerPubKey.y || ''}` },
  ].sort((a, b) => a.u.localeCompare(b.u));
  const canonical = `${pair[0].u}:${pair[0].k}|${pair[1].u}:${pair[1].k}`;
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digest);
  // Format first 30 bytes into 12 crisp 5-digit Signal-style groups
  const blocks = [];
  for (let i = 0; i < 12; i += 1) {
    const a = arr[(i * 2) % arr.length];
    const b = arr[(i * 2 + 1) % arr.length];
    const num = ((a << 8) | b) % 100000;
    blocks.push(String(num).padStart(5, '0'));
  }
  const hexId = Array.from(arr.slice(0, 8)).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { blocks, hexId };
}

export default function SafetyNumberModal({
  open,
  onClose,
  myUsername,
  myPubKey,
  peerUsername,
  peerPubKey,
  connStatus = 'connected',
  rttMs = null,
  onExportTranscript,
  showToast,
}) {
  const [fp, setFp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    computeSafetyNumber(myUsername, myPubKey, peerUsername, peerPubKey)
      .then((res) => { if (alive) setFp(res); })
      .catch(() => { if (alive) setFp(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, myUsername, myPubKey, peerUsername, peerPubKey]);

  if (!open) return null;

  const copyFp = async () => {
    if (!fp) return;
    try {
      await navigator.clipboard.writeText(fp.blocks.join(' '));
      setCopied(true);
      showToast?.('Safety number copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="sn-backdrop" onClick={onClose}>
      <div className="sn-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Encryption and safety number">
        <div className="sn-header">
          <div className="sn-title-wrap">
            <span className="sn-shield"><IcoShield size={18} /></span>
            <div>
              <h3>DM Encryption &amp; Safety</h3>
              <p>Key-synced session with @{peerUsername}</p>
            </div>
          </div>
          <button type="button" className="ct-close" onClick={onClose} aria-label="Close">
            <IcoX size={16} />
          </button>
        </div>

        <div className="sn-status-row">
          <span className={`sn-conn-pill ${connStatus}`}>
            <span className="sn-conn-dot" />
            {connStatus === 'connected' ? 'Live WebSocket' : 'Reconnecting…'}
          </span>
          {rttMs != null && connStatus === 'connected' && (
            <span className="sn-rtt-pill">{rttMs} ms latency</span>
          )}
          <span className="sn-alg-pill">ECDH P-256 · AES-GCM · Vault</span>
        </div>

        <div className="sn-fp-box">
          <div className="sn-fp-label">
            <IcoLock size={12} />
            <span>SHA-256 Safety Number</span>
          </div>
          {loading ? (
            <div className="sn-loading">Computing cryptographic fingerprint…</div>
          ) : fp ? (
            <>
              <div className="sn-grid">
                {fp.blocks.map((b, i) => (
                  <span key={i} className="sn-block">{b}</span>
                ))}
              </div>
              <div className="sn-hex">Key ID: <code>{fp.hexId}</code></div>
            </>
          ) : (
            <div className="sn-loading">
              Peer public key is unavailable right now. Ask @{peerUsername} to open the app once to generate a device key.
            </div>
          )}
        </div>

        <p className="sn-help">
          Direct messages, media, and voice notes with <strong>@{peerUsername}</strong> are encrypted in your browser before storage. For multi-device sync, keys are backed up in an AES-256-GCM server-wrapped key vault — so DMs are <em>key-synced encrypted</em>, not strictly zero-knowledge E2EE. Passphrase-locked private rooms are strict E2EE, while public rooms and group chats use TLS transport encryption only.
        </p>

        <div className="sn-actions">
          {fp && (
            <button type="button" className="sn-btn secondary icon-chip" onClick={copyFp}>
              {copied ? <IcoCheck size={14} /> : <IcoCopy size={14} />}
              <span>{copied ? 'Copied' : 'Copy number'}</span>
            </button>
          )}
          {onExportTranscript && (
            <button type="button" className="sn-btn secondary icon-chip" onClick={onExportTranscript}>
              <IcoDownload size={14} />
              <span>Export chat</span>
            </button>
          )}
          <button type="button" className="sn-btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
