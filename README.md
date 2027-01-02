# KRCC Chat

[![CI](https://github.com/shivamkr173/Real-Time-Chat/actions/workflows/ci.yml/badge.svg)](https://github.com/shivamkr173/Real-Time-Chat/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![WebRTC](https://img.shields.io/badge/WebRTC-Mesh%20%2B%20TURN-2dd4bf)
![MongoDB Atlas](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![Licence](https://img.shields.io/badge/Licence-MIT-blue)

A full-stack, real-time communication and social platform built with **React**, **Node.js**, **WebSockets**, **WebRTC**, **Web Crypto API**, and **MongoDB Atlas**.

Engineered with end-to-end encrypted private rooms, client-side encrypted direct messages (with multi-device key-vault sync), SHA-256 safety number verification, peer-to-peer group voice and video calling (with seamless voice-to-video upgrades, shared whiteboard, and live polls), scheduled calls with join links, view-once media, time-locked capsules, PWA & Web Push support, white-label branding, a role-based Admin Control Centre, and a keyboard-driven command palette (`⌘K` / `Ctrl+K`).

- **Live Deployment:** https://prodigy-trackcode-4.onrender.com
- **API Reference:** [docs/API.md](docs/API.md)
- **Automated Tests:** [tests/](tests/)

> *Note for production/commercial deployments: attach a custom domain on Render and update `APP_BASE_URL`, `REACT_APP_API_URL`, `REACT_APP_WS_URL`, `frontend/public/index.html`, `robots.txt`, and `sitemap.xml`.*

---

## Screenshots

| Home Feed & Command Palette | Admin Control Centre (Rooms & Moderation) |
| :---: | :---: |
| ![KRCC Home Feed](docs/screenshots/krcc_home_live.png) | ![KRCC Admin Rooms](docs/screenshots/krcc_admin_rooms_live.png) |

| Two-Factor Authentication (2FA) |
| :---: |
| ![KRCC 2FA Settings](docs/screenshots/krcc_2fa_live.png) |

---

## 60-Second Evaluator Walkthrough

1. **Sign up & Password Security:** Open the live link and register with a Gmail address — notice live strong-password feedback (8+ chars, upper/lower/digit/symbol, common-weak denylist, username check) and Gmail OTP verification.
2. **Real-Time Messaging & Command Palette:** Press `Ctrl+K` (or `⌘K`) to jump between rooms, DMs, themes, and scheduled calls. Open **Msgs** to see the clean split-view empty state and Chats / Calls / Capsules folders.
3. **Encryption Verification:** Open any DM and tap the **Encrypted** pill in the header to inspect the 60-digit SHA-256 safety number and live WebSocket RTT latency.
4. **Calling & Collaboration:** Add a friend, launch a voice or video call, invite a third friend from the single top-right **Add** button (even non-mutual friends), upgrade voice → video without hanging up, or open the in-call **Whiteboard** and **Live Polls**.
5. **Social & Unique Features:** Try **KRCC Capsules** (Time-Lock Notes & 2-of-2 Mutual Reveal Pacts), **View Once** media, and the **Social Feed** with highlights and reactions.

---

## Engineering Highlights

| Problem Solved | Architectural Approach | Key Files |
| :--- | :--- | :--- |
| **Honest E2EE vs multi-device usability** | Zero-knowledge PBKDF2 + AES-256-GCM in passphrase-locked rooms; client-side ECDH P-256 + AES-GCM DMs with server-wrapped `e2eeKeyVault` for multi-device recovery | `frontend/src/crypto.js`, `backend/server.js` |
| **Reliable real-time & mobile calls** | WebRTC mesh with STUN/TURN ICE config API, mid-call voice→video renegotiation, camera flip, screen share, and non-mutual friend invites | `frontend/src/GroupCall.js`, `backend/server.js` |
| **Offline-capable & installable UX** | Service worker, Web Push VAPID delivery, responsive Instagram-style mobile bottom nav vs desktop left rail with strict media-query separation | `frontend/public/sw.js`, `frontend/src/pwa.js`, `frontend/src/Chat.css` |
| **Persistent encrypted media without vendor lock-in** | Custom AWS SigV4 uploader for Cloudflare R2 / S3 with graceful DB fallback when object storage is unconfigured | `backend/objectStorage.js` |
| **Defence-in-depth security** | Scrypt password hashing with `timingSafeEqual`, HMAC-SHA256 OTP digests, email 2FA + 8 recovery codes, remote session revocation, RBAC, and zero env-var leakage to non-admins | `backend/store.js`, `frontend/src/passwordPolicy.js` |
| **Monetisable SaaS primitives** | Scheduled call links with optional Razorpay HMAC verification, in-call Whiteboard & Polls, announcement channels, and dynamic white-label branding | `backend/razorpay.js`, `frontend/src/SessionsPanel.js`, `frontend/src/CallCollabTools.js`, `frontend/src/branding.js` |
| **Automated verification & CI** | Built-in `node:test` unit + isolated API integration suite, ESLint `no-undef`, syntax validation, and production build on every push/PR | `tests/`, `.github/workflows/ci.yml` |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["React 18 PWA Client"]
    UI["Chat, Feed, Profile, Legal & Admin UI"]
    CMD["Command Palette (Ctrl/Cmd+K)"]
    CRYPTO["Web Crypto API (ECDH P-256 / PBKDF2 + AES-GCM)"]
    RTC["WebRTC Mesh (Audio / Video / Screen Share)"]
    WS_C["WebSocket Client (Auto-Reconnect & RTT Ping)"]
    SW["Service Worker & Web Push"]
  end

  subgraph Server["Node.js + Express + ws"]
    API["REST API (Auth, 2FA, Posts, Rooms, Sessions, Reports)"]
    WS_S["WebSocket Hub (Chat, Presence, Signalling, Collab)"]
    MAIL["SMTP / Email Alerts & OTP Delivery"]
    PUSH["Web Push (VAPID)"]
  end

  subgraph Data["Persistence & External Services"]
    DB["MongoDB Atlas (with local JSON fallback)"]
    OBJ["Cloudflare R2 / S3 (Encrypted Media)"]
    ICE["STUN / TURN ICE Servers"]
    PAY["Razorpay (Optional Paid Sessions)"]
  end

  UI --> API
  UI --> CMD
  UI --> CRYPTO --> WS_C
  WS_C <--> WS_S
  API <--> DB
  WS_S <--> DB
  API --> OBJ
  API --> MAIL
  API --> PUSH --> SW
  API --> PAY
  RTC <--> ICE
```

### WebRTC Call & Voice-to-Video Upgrade Flow

```mermaid
sequenceDiagram
  actor A as Caller
  participant S as WebSocket Hub
  actor B as Callee

  A->>S: CALL_INVITE (audio / video)
  S->>B: CALL_INVITE (block & friend check enforced)
  B->>S: CALL_JOIN
  S-->>A: Peer joined call
  A->>S: CALL_OFFER (SDP)
  S->>B: CALL_OFFER (SDP)
  B->>S: CALL_ANSWER (SDP)
  S->>A: CALL_ANSWER (SDP)
  A-->>B: Trickle ICE_CANDIDATE via S
  Note over A,B: DTLS-SRTP media connected
  A->>S: CALL_VIDEO_UPGRADE_REQUEST
  S->>B: Permission prompt (no hang-up)
  B->>S: CALL_VIDEO_UPGRADE_ACCEPT
  S-->>A: Renegotiate video track in place
```

---

## Security & Encryption Transparency

KRCC Chat is intentionally explicit about what is and is not end-to-end encrypted:

| Feature | Protection | Zero-Knowledge E2EE? |
| :--- | :--- | :--- |
| **Private Rooms (passphrase-locked)** | PBKDF2 (100,000 iterations) + AES-256-GCM in browser; passphrase never leaves client | **Yes** |
| **Direct Messages (DMs)** | Client-side ECDH P-256 + AES-256-GCM ciphertext, plus server-wrapped AES-256-GCM `e2eeKeyVault` for multi-device recovery | **No** (key-synced encrypted; server holds vault wrapping secret) |
| **Public Rooms** | Plaintext over HTTPS/WSS (TLS), stored for moderation & profanity filtering | **No** (TLS in transit only) |
| **Group Chats** | Plaintext over HTTPS/WSS (TLS), stored in DB for history sync | **No** (TLS in transit only) |
| **Voice & Video Calls (WebRTC)** | Browser-native DTLS-SRTP peer-to-peer encryption in transit (mesh topology) | Transport-encrypted between peers (no custom Insertable Streams E2EE) |

---

## Key Features

### Privacy, Safety & Legal
- **Strong Password Policy & Account Protection:** 8+ characters, upper/lowercase, digit, special character, common-weak denylist, username-substring check, live strength meter, scrypt hashing, and HMAC-hashed OTP codes.
- **Two-Factor Authentication (2FA) & Session Management:** Email OTP verification plus 8 hashed recovery codes, active device session list with remote logout, password-change email alerts with reset links, and **Public / Personal / Private** account privacy modes.
- **Privacy Policy, Terms, Report & Block:** Legal pages accessible from sign-in and **Settings**; report users, messages, or posts directly to the **Admin Reports** queue; server-side block enforcement on DMs and call invites.
- **Disappearing Messages & View Once:** Configurable per-chat auto-expiry timers (swept server-side) and tap-to-view one-time text, photo, video, and voice notes.

### Real-Time Communication & SaaS Tools
- **Friends-Only Group Calls:** WebRTC mesh with non-mutual friend invites (single top-right **Add** button during ringing and connected calls), seamless voice-to-video upgrade, screen share, mobile front/rear camera switching, and draggable PiP overlay.
- **In-Call Shared Whiteboard & Live Polls:** Synchronised canvas drawing and real-time voting inside active calls.
- **Scheduled Calls & Join Links:** Create shareable call join codes with optional Razorpay payment verification and instant `session_invite` notifications.
- **Rich Messaging:** Reply, forward, edit, emoji reactions, pin, star, multi-select, delete for self/everyone, inline video, voice notes, safe auto-linked URLs, and 6 chat themes + custom wallpapers.
- **Admin Control Centre & White-Label Branding:** Manage members (direct provisioning + roles), bans, session revocation, announcement channels, moderation reports, blocked words, audit logs, and custom logo/name/accent colour.

### Social & Unique Features
- **KRCC Capsules:** Server-sealed **Time-Lock Notes** (live countdown & automatic reveal) and **2-of-2 Mutual Reveal Pacts** with SHA-256 commitment hashes.
- **Social Feed & Discovery:** Posts with reactions, comments, highlights, bookmarks, archiving, suggested users, clickable friends lists, and persistent search history.
- **Command Palette (`⌘K` / `Ctrl+K`):** Instant fuzzy launcher for DMs, rooms, groups, capsules, calls, themes, safety numbers, and settings.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Web Crypto API, WebRTC, WebSockets, Service Worker / Web Push, custom Warm Obsidian CSS |
| **Backend** | Node.js, Express, `ws` WebSocket server, AWS SigV4 R2/S3 helper, Nodemailer |
| **Database** | MongoDB Atlas (Mongoose) with local JSON store fallback for offline dev & CI tests |
| **Auth & Security** | HS256 signed JWTs (`TOKEN_SECRET`), Google Sign-In, Email OTP / 2FA, scrypt + timing-safe comparisons |
| **Testing & CI** | Node built-in `node:test`, ESLint (`no-undef`), GitHub Actions CI |
| **Deployment** | Render (auto-deploys on push to `main`) |

---

## Local Development

### Prerequisites
- Node.js 18+ (20+ recommended to match CI)
- npm 9+
- Optional: MongoDB Atlas URI (falls back automatically to a local JSON store when unset)

### Quick Start
```bash
# 1. Install dependencies
npm install --prefix backend
npm install --prefix frontend

# 2. Start backend (port 3001)
PORT=3001 npm start --prefix backend

# 3. Start frontend (port 3000) in a second terminal
npm start --prefix frontend
```

Open `http://localhost:3000`. The frontend automatically connects to `ws://localhost:3001` during local development.

---

## Verification & Automated Tests

```bash
npm run check:backend   # Syntax-check all backend modules
npm test                # Run unit + isolated API integration test suite
npm run lint:frontend   # Run ESLint undefined-reference check
npm run build:frontend  # Build optimised production React bundle
```

All four checks run automatically on every push and pull request via [GitHub Actions CI](.github/workflows/ci.yml).

---

## Environment Variables (Backend)

### Core
- `PORT` — HTTP & WebSocket port (default `3001`)
- `MONGODB_URI` — MongoDB Atlas URI (optional; falls back to local JSON store if omitted)
- `TOKEN_SECRET` — Secret key for HS256 auth tokens and OTP HMAC digests
- `KRCC_KEY_VAULT_SECRET` — Optional AES-256-GCM secret for wrapping synced DM key vaults (falls back to `JWT_SECRET`)
- `APP_BASE_URL` — Public base URL used in email links

### Optional Integrations
- **Email / OTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`
- **Google Sign-In:** `GOOGLE_CLIENT_ID`
- **WebRTC TURN Relay:** `METERED_TURN_URL` or `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`
- **Web Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`npx web-push generate-vapid-keys`)
- **Object Storage (R2 / S3):** `R2_ENDPOINT` / `S3_ENDPOINT`, `R2_BUCKET` / `S3_BUCKET`, `R2_ACCESS_KEY_ID` / `S3_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` / `S3_SECRET_ACCESS_KEY`, `R2_REGION`, `R2_PUBLIC_BASE_URL`
- **Payments (Razorpay):** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`

---

## Known Limitations & Engineering Roadmap

Honest engineering trade-offs documented for reviewers:
- **Group Call Topology:** Peer-to-peer WebRTC mesh works best for 2–4 participants. Scaling to larger classrooms or team rooms requires migrating to an SFU such as **LiveKit**.
- **Mobile NAT Traversal:** A dedicated TURN relay (`METERED_TURN_URL` or self-hosted Coturn) should be enabled in production so calls across symmetric 4G/5G NATs connect reliably.
- **Cold Starts & Custom Domain:** Render's free instance sleeps when idle; production deployments should use a paid instance and custom domain.
- **Modularisation:** `ChatRoom.js` and `server.js` are scheduled to be decomposed into smaller domain hooks and Express routers as the codebase grows.

---

## Licence

MIT
