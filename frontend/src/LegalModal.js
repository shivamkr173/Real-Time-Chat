import React, { useState, useEffect } from 'react';
import { IcoShield, IcoFile, IcoX } from './Icons';

export default function LegalModal({ open, initialTab = 'privacy', onClose }) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab || 'privacy');
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="legal-backdrop" onClick={onClose}>
      <div className="legal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Legal policies">
        <div className="legal-header">
          <div className="legal-title-wrap">
            {tab === 'privacy' ? <IcoShield size={18} /> : <IcoFile size={18} />}
            <div>
              <h3>{tab === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}</h3>
              <p>KRCC Chat · Last updated January 2027</p>
            </div>
          </div>
          <button type="button" className="ct-close" onClick={onClose} aria-label="Close legal policy">
            <IcoX size={16} />
          </button>
        </div>

        <div className="legal-tabs">
          <button type="button" className={tab === 'privacy' ? 'active' : ''} onClick={() => setTab('privacy')}>
            Privacy Policy
          </button>
          <button type="button" className={tab === 'terms' ? 'active' : ''} onClick={() => setTab('terms')}>
            Terms of Service
          </button>
        </div>

        <div className="legal-body">
          {tab === 'privacy' ? (
            <>
              <section>
                <h4>1. Information We Collect</h4>
                <p>When you create and use a KRCC Chat account, we store the information required to operate the service:</p>
                <ul>
                  <li><strong>Account details:</strong> Name, username, email address, date of birth, gender, bio, profile picture, privacy mode, and hashed password.</li>
                  <li><strong>Messaging &amp; social content:</strong> Direct messages (stored as ciphertext), group messages, room messages, posts, comments, reactions, capsules, and attachments you choose to send.</li>
                  <li><strong>Safety &amp; security records:</strong> Active device sessions, IP address/browser summary for session management, 2FA configuration, blocked users, and abuse reports submitted by users.</li>
                  <li><strong>Call metadata:</strong> Basic call history (participants, timestamps, duration, and status). We do not record audio or video streams.</li>
                </ul>
              </section>

              <section>
                <h4>2. Encryption &amp; Security Disclosure</h4>
                <p>We aim to be strictly transparent about how each feature is protected:</p>
                <ul>
                  <li><strong>Private Rooms (passphrase-locked):</strong> End-to-end encrypted in your browser using PBKDF2 + AES-256-GCM. The room passphrase is never sent to our servers.</li>
                  <li><strong>Direct Messages (DMs):</strong> Encrypted client-side using ECDH P-256 + AES-256-GCM. For multi-device recovery across your phone and laptop, your key pair is backed up inside an AES-256-GCM server-wrapped key vault. Because the server holds the vault wrapping key, DMs should be regarded as <em>key-synced encrypted messaging</em> rather than strictly zero-knowledge E2EE.</li>
                  <li><strong>Public Rooms &amp; Group Chats:</strong> Protected in transit by HTTPS/WSS (TLS) and stored on the server to support moderation, profanity filtering, and history sync. They are <strong>not</strong> end-to-end encrypted.</li>
                  <li><strong>Voice &amp; Video Calls:</strong> Peer-to-peer WebRTC calls use browser-native DTLS-SRTP encryption in transit. When relayed via a TURN server for restricted mobile networks, traffic remains DTLS-SRTP encrypted between peers.</li>
                </ul>
              </section>

              <section>
                <h4>3. How We Use Your Data</h4>
                <p>We use your information only to provide chat, calling, social features, email verification, two-factor authentication, security alerts (such as password-change notices), moderation, and abuse prevention. We do not sell your personal information.</p>
              </section>

              <section>
                <h4>4. Local Browser Storage</h4>
                <p>Your browser stores session tokens, encryption keys, cached account info, and chat wallpaper/theme preferences in <code>localStorage</code> so you stay signed in across tab closes. Logging out clears your session cache.</p>
              </section>

              <section>
                <h4>5. Reporting, Blocking &amp; Deletion</h4>
                <p>You can block any user from their profile or Settings, and report users, messages, or posts for administrator review. To request deletion of your account and associated records, contact the platform administrator via your registered email.</p>
              </section>
            </>
          ) : (
            <>
              <section>
                <h4>1. Acceptance of Terms</h4>
                <p>By creating an account or accessing KRCC Chat, you agree to comply with these Terms of Service and all applicable local laws.</p>
              </section>

              <section>
                <h4>2. Accounts &amp; Eligibility</h4>
                <ul>
                  <li>You must provide accurate registration details and keep your email verified.</li>
                  <li>You are responsible for safeguarding your login credentials, 2FA backup codes, and active sessions.</li>
                  <li>You must not impersonate others or create accounts for spam, fraud, or harassment.</li>
                </ul>
              </section>

              <section>
                <h4>3. Acceptable Use &amp; Safety</h4>
                <p>You agree not to use KRCC Chat to share unlawful, abusive, hateful, explicit, fraudulent, or malicious content, or to attempt to bypass rate limits, authentication, room access codes, or privacy controls.</p>
              </section>

              <section>
                <h4>4. Moderation &amp; Enforcement</h4>
                <p>When a user, message, or post is reported, authorised administrators may review the submitted report details and take action, including dismissing the report, revoking sessions, removing offending content, or suspending/banning accounts that violate these Terms.</p>
              </section>

              <section>
                <h4>5. Service Availability &amp; Disclaimers</h4>
                <p>KRCC Chat is provided on an “as is” and “as available” basis without warranties of uninterrupted uptime, call quality across restricted mobile networks, or permanent storage. You are encouraged to export important conversations locally.</p>
              </section>

              <section>
                <h4>6. Updates to These Terms</h4>
                <p>We may update the Privacy Policy or Terms of Service as features evolve. Continued use of the platform after updates constitutes acceptance of the revised terms.</p>
              </section>
            </>
          )}
        </div>

        <div className="legal-footer">
          <button type="button" className="sn-btn primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
