import React, { useEffect } from 'react';
import { IcoX, IcoLock } from './Icons';

export default function ViewOnceModal({ item, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!item) return null;
  const { sender, kind, text, dataUrl, fileName, fileType } = item;

  return (
    <div
      className="vo-backdrop"
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label="View once message"
    >
      <div className="vo-card" onClick={(e) => e.stopPropagation()}>
        <div className="vo-header">
          <div className="vo-title">
            <span className="vo-badge-icon">1</span>
            <div>
              <div className="vo-sender">@{sender}</div>
              <div className="vo-sub">View once {kind}</div>
            </div>
          </div>
          <button type="button" className="vo-close" onClick={onClose} aria-label="Close view once item">
            <IcoX size={18} />
          </button>
        </div>

        <div className="vo-body">
          {kind === 'photo' && dataUrl && (
            <img
              src={dataUrl}
              alt={fileName || 'View once photo'}
              className="vo-media-img"
              draggable={false}
            />
          )}
          {kind === 'video' && dataUrl && (
            <video
              src={dataUrl}
              controls
              autoPlay
              playsInline
              controlsList="nodownload"
              className="vo-media-video"
            />
          )}
          {kind === 'voice' && dataUrl && (
            <div className="vo-voice-wrap">
              <div className="vo-voice-label">View once voice note</div>
              <audio src={dataUrl} controls autoPlay controlsList="nodownload" className="vo-audio" />
            </div>
          )}
          {kind === 'file' && dataUrl && (
            <div className="vo-text-wrap">
              <div className="vo-file-label">{fileName || fileType || 'Attachment'}</div>
              <a href={dataUrl} download={fileName || 'file'} className="vo-file-link">
                Open attachment
              </a>
            </div>
          )}
          {kind === 'message' && (
            <div className="vo-text-wrap">
              <p className="vo-text">{text}</p>
            </div>
          )}
          {text && kind !== 'message' && (
            <div className="vo-caption">{text}</div>
          )}
        </div>

        <div className="vo-footer">
          <span className="vo-notice">
            <IcoLock size={13} />
            <span>Closes permanently once you exit this view.</span>
          </span>
          <button type="button" className="vo-done-btn" onClick={onClose}>
            Close &amp; Mark Viewed
          </button>
        </div>
      </div>
    </div>
  );
}
