import React, { useMemo, useState } from 'react';
import {
  IcoX,
  IcoImage,
  IcoFile,
  IcoStar,
  IcoPin,
  IcoMic,
  IcoPhone,
  IcoVideo,
  IcoShield,
  IcoDownload,
  IcoUser,
  IcoLock,
  IcoHash,
  IcoCopy,
} from './Icons';

function isImg(ft, fn) {
  if (ft && ft.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(fn || '');
}
function isVid(ft, fn) {
  if (ft && ft.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|mkv|ogv)$/i.test(fn || '');
}

export default function ChatInfoDrawer({
  open,
  onClose,
  activeChat,
  roomName,
  roomObj = null,
  peerProfile = null,
  messages = [],
  myUsername,
  onPreviewImage,
  onJumpToMsg,
  onOpenTheme,
  onOpenSafetyNumber,
  onExportTranscript,
  onVoiceCall,
  onVideoCall,
  onOpenProfile,
  disappearingSec = 0,
  onChangeDisappearing,
  showToast,
}) {
  const [tab, setTab] = useState('media');

  const { mediaItems, fileItems, starredItems, pinnedItems } = useMemo(() => {
    const media = [];
    const files = [];
    const starred = [];
    const pinned = [];
    for (const m of messages) {
      if (m.deletedForAll || m.system) continue;
      if ((m.starredBy || []).includes(myUsername)) starred.push(m);
      if (m.pinned) pinned.push(m);
      if (m.viewOnce || !m.file) continue;
      if (isImg(m.fileType, m.fileName) || isVid(m.fileType, m.fileName)) {
        media.push(m);
      } else {
        files.push(m);
      }
    }
    return {
      mediaItems: media.reverse(),
      fileItems: files.reverse(),
      starredItems: starred.reverse(),
      pinnedItems: pinned.reverse(),
    };
  }, [messages, myUsername]);

  if (!open) return null;

  const isDm = activeChat?.type === 'dm';
  const title = isDm ? (peerProfile?.name || activeChat.peer) : `#${roomName}`;
  const subtitle = isDm
    ? `@${activeChat.peer}${peerProfile?.online ? ' · Online' : ''}`
    : (roomObj?.isAnnouncement ? 'Announcement channel (admins only)' : (roomObj?.isPrivate ? 'Private encrypted room' : 'Public chatroom'));

  const canEditTimer = isDm || Boolean(roomObj?.isRoomAdmin);

  return (
    <div className="cid-backdrop" onClick={onClose}>
      <aside className="cid-drawer" onClick={(e) => e.stopPropagation()} aria-label="Conversation details">
        <div className="cid-header">
          <div className="cid-title-row">
            <span className="cid-av">
              {isDm ? (
                peerProfile?.avatarUrl ? (
                  <img src={peerProfile.avatarUrl} alt={activeChat.peer} />
                ) : (
                  (activeChat.peer?.[0] || '?').toUpperCase()
                )
              ) : roomObj?.isPrivate ? (
                <IcoLock size={18} />
              ) : (
                <IcoHash size={18} />
              )}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="cid-name">{title}</div>
              <div className="cid-sub">{subtitle}</div>
            </div>
          </div>
          <button type="button" className="ct-close" onClick={onClose} aria-label="Close details">
            <IcoX size={16} />
          </button>
        </div>

        <div className="cid-quick-grid">
          <button type="button" className="cid-qbtn" onClick={() => { onClose(); onVoiceCall?.(); }}>
            <IcoPhone size={16} />
            <span>Voice</span>
          </button>
          <button type="button" className="cid-qbtn" onClick={() => { onClose(); onVideoCall?.(); }}>
            <IcoVideo size={16} />
            <span>Video</span>
          </button>
          <button type="button" className="cid-qbtn" onClick={() => { onClose(); onOpenTheme?.(); }}>
            <IcoImage size={16} />
            <span>Theme</span>
          </button>
          {isDm ? (
            <button type="button" className="cid-qbtn" onClick={() => { onClose(); onOpenProfile?.(activeChat.peer); }}>
              <IcoUser size={16} />
              <span>Profile</span>
            </button>
          ) : roomObj?.isRoomAdmin && roomObj?.joinCode ? (
            <button
              type="button"
              className="cid-qbtn"
              onClick={() => {
                navigator.clipboard?.writeText(roomObj.joinCode).catch(() => {});
                showToast?.(`Copied room code ${roomObj.joinCode}`);
              }}
            >
              <IcoCopy size={16} />
              <span>Code</span>
            </button>
          ) : (
            <button type="button" className="cid-qbtn" onClick={onExportTranscript}>
              <IcoDownload size={16} />
              <span>Export</span>
            </button>
          )}
        </div>

        {isDm && (
          <button type="button" className="cid-security-row" onClick={() => { onClose(); onOpenSafetyNumber?.(); }}>
            <IcoShield size={16} />
            <div>
              <div className="cid-sec-title">Encryption &amp; Safety Number</div>
              <div className="cid-sec-sub">Verify SHA-256 fingerprint &amp; export transcript</div>
            </div>
          </button>
        )}

        {onChangeDisappearing && (
          <div className="cid-timer-row">
            <div>
              <div className="cid-sec-title">Disappearing messages</div>
              <div className="cid-sec-sub">
                {canEditTimer ? 'Auto-delete new messages after timer' : 'Managed by room admins'}
              </div>
            </div>
            <select
              className="cid-timer-select"
              value={Number(disappearingSec || 0)}
              disabled={!canEditTimer}
              onChange={(e) => onChangeDisappearing(Number(e.target.value))}
            >
              <option value={0}>Off</option>
              <option value={60}>1 min</option>
              <option value={3600}>1 hour</option>
              <option value={86400}>24 hours</option>
              <option value={604800}>7 days</option>
            </select>
          </div>
        )}

        <div className="cid-tabs">
          <button type="button" className={tab === 'media' ? 'active' : ''} onClick={() => setTab('media')}>
            Media ({mediaItems.length})
          </button>
          <button type="button" className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>
            Files ({fileItems.length})
          </button>
          <button type="button" className={tab === 'starred' ? 'active' : ''} onClick={() => setTab('starred')}>
            Starred ({starredItems.length})
          </button>
          <button type="button" className={tab === 'pinned' ? 'active' : ''} onClick={() => setTab('pinned')}>
            Pinned ({pinnedItems.length})
          </button>
        </div>

        <div className="cid-body">
          {tab === 'media' && (
            mediaItems.length === 0 ? (
              <div className="cid-empty">No shared photos or videos yet.</div>
            ) : (
              <div className="cid-media-grid">
                {mediaItems.map((m) => (
                  isVid(m.fileType, m.fileName) ? (
                    <video
                      key={m.id}
                      src={m.file}
                      className="cid-media-tile"
                      muted
                      playsInline
                      preload="metadata"
                      onClick={() => { onClose(); onJumpToMsg?.(m.id); }}
                    />
                  ) : (
                    <button
                      key={m.id}
                      type="button"
                      className="cid-media-tile-btn"
                      onClick={() => onPreviewImage?.({ src: m.file, name: m.fileName || 'photo.jpg' })}
                    >
                      <img src={m.file} alt={m.fileName || 'Shared media'} loading="lazy" />
                    </button>
                  )
                ))}
              </div>
            )
          )}

          {tab === 'files' && (
            fileItems.length === 0 ? (
              <div className="cid-empty">No voice notes or files shared yet.</div>
            ) : (
              <div className="cid-list">
                {fileItems.map((m) => (
                  <div key={m.id} className="cid-list-item" onClick={() => { onClose(); onJumpToMsg?.(m.id); }}>
                    <span className="cid-item-ico">{m.isVoice || m.fileType?.startsWith('audio/') ? <IcoMic size={15} /> : <IcoFile size={15} />}</span>
                    <div className="cid-item-meta">
                      <span className="cid-item-title">{m.isVoice ? 'Voice note' : (m.fileName || 'Attachment')}</span>
                      <span className="cid-item-sub">@{m.sender} · {new Date(m.timestamp).toLocaleDateString('en-GB')}</span>
                    </div>
                    <a
                      href={m.file}
                      download={m.fileName || 'file'}
                      className="cid-dl-btn"
                      onClick={(e) => e.stopPropagation()}
                      title="Download"
                    >
                      <IcoDownload size={14} />
                    </a>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'starred' && (
            starredItems.length === 0 ? (
              <div className="cid-empty">No starred messages yet. Long-press or open a message menu to star it.</div>
            ) : (
              <div className="cid-list">
                {starredItems.map((m) => (
                  <button key={m.id} type="button" className="cid-list-item" onClick={() => { onClose(); onJumpToMsg?.(m.id); }}>
                    <span className="cid-item-ico star"><IcoStar size={14} filled /></span>
                    <div className="cid-item-meta">
                      <span className="cid-item-title">{m.text || m.fileName || (m.isVoice ? 'Voice note' : 'Media message')}</span>
                      <span className="cid-item-sub">@{m.sender} · {new Date(m.timestamp).toLocaleDateString('en-GB')}</span>
                    </div>
                  </button>
                ))}
              </div>
            )
          )}

          {tab === 'pinned' && (
            pinnedItems.length === 0 ? (
              <div className="cid-empty">No pinned messages in this conversation.</div>
            ) : (
              <div className="cid-list">
                {pinnedItems.map((m) => (
                  <button key={m.id} type="button" className="cid-list-item" onClick={() => { onClose(); onJumpToMsg?.(m.id); }}>
                    <span className="cid-item-ico pin"><IcoPin size={14} /></span>
                    <div className="cid-item-meta">
                      <span className="cid-item-title">{m.text || m.fileName || (m.isVoice ? 'Voice note' : 'Media message')}</span>
                      <span className="cid-item-sub">Pinned by @{m.pinnedBy || m.sender}</span>
                    </div>
                  </button>
                ))}
              </div>
            )
          )}
        </div>

        <div className="cid-footer">
          <button type="button" className="sn-btn secondary icon-chip" style={{ width: '100%', justifyContent: 'center' }} onClick={onExportTranscript}>
            <IcoDownload size={14} />
            <span>Export chat transcript (.txt)</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
