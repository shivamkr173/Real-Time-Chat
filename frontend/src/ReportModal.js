import React, { useState, useEffect } from 'react';
import { apiFetch } from './api';
import { IcoAlert, IcoX, IcoCheck } from './Icons';

const REASONS = [
  'Spam or scam',
  'Harassment or bullying',
  'Hate speech or abuse',
  'Inappropriate or unsafe content',
  'Impersonation',
  'Other',
];

export default function ReportModal({ target, token, onClose, showToast }) {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    setReason(REASONS[0]);
    setDetails('');
    setError('');
    setDone(false);
  }, [target]);

  if (!target) return null;

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        token,
        body: {
          targetType: target.targetType,
          targetId: target.targetId,
          targetUsername: target.targetUsername || '',
          reason,
          details: details.trim(),
          snapshot: target.snapshot || '',
        },
      });
      setDone(true);
      showToast?.('Report submitted for admin review');
      setTimeout(() => onClose?.(), 900);
    } catch (err) {
      setError(err.message || 'Could not submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sn-backdrop" onClick={onClose}>
      <div className="sn-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Submit report">
        <div className="sn-header">
          <div className="sn-title-wrap">
            <span className="sn-shield" style={{ background: 'rgba(239,68,68,0.14)', borderColor: 'rgba(248,113,113,0.35)', color: '#f87171' }}>
              <IcoAlert size={18} />
            </span>
            <div>
              <h3>Report {target.targetType}</h3>
              <p>{target.label || (target.targetUsername ? `@${target.targetUsername}` : 'Submit to moderation')}</p>
            </div>
          </div>
          <button type="button" className="ct-close" onClick={onClose} aria-label="Close report dialog">
            <IcoX size={16} />
          </button>
        </div>

        {done ? (
          <div className="rep-done">
            <IcoCheck size={24} />
            <p>Thank you. Your report has been sent to our administrators for review.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="rep-form">
            <div className="rep-label">Why are you reporting this?</div>
            <div className="rep-reasons">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`rep-reason-btn ${reason === r ? 'active' : ''}`}
                  onClick={() => setReason(r)}
                >
                  {r}
                </button>
              ))}
            </div>

            <label className="rep-label" htmlFor="rep-details">Additional details (optional)</label>
            <textarea
              id="rep-details"
              className="modal-input rep-textarea"
              rows={3}
              maxLength={600}
              placeholder="Share any context that helps our team review this quickly…"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />

            {error && <div className="ct-error">{error}</div>}

            <div className="sn-actions">
              <button type="button" className="sn-btn secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="sn-btn danger-primary" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
