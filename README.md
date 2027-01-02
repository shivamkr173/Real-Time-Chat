# KRCC Chat

A full-stack, real-time messaging, social, and group calling platform built with **React**, **Node.js**, **WebSockets**, **WebRTC**, **Web Crypto API**, and **MongoDB Atlas**.

Featuring client-side encrypted direct messages (with multi-device key-vault sync), passphrase-locked end-to-end encrypted private rooms, SHA-256 safety number verification, peer-to-peer group voice and video calling with seamless voice-to-video upgrades, view-once media, time-locked capsules, a social feed, user reporting & blocking, Privacy Policy & Terms of Service, and a keyboard-driven command palette (`⌘K` / `Ctrl+K`).

**Live Deployment:** https://prodigy-trackcode-4.onrender.com

*(When moving to production or a commercial launch, attach a custom domain on Render and update `APP_BASE_URL`, `REACT_APP_API_URL`, `REACT_APP_WS_URL`, `frontend/public/index.html`, `robots.txt`, and `sitemap.xml`.)*

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["React Web Client"]
    UI["Chat, Feed, Profile, Legal & Admin UI"]
    CMD["Command Palette (Ctrl/Cmd+K)"]
    CRYPTO["Web Crypto API (ECDH P-256 / PBKDF2 + AES-GCM)"]
    RTC["WebRTC Mesh (Audio / Video / Screen Share)"]
    WS_C["WebSocket Client + Auto-Reconnect & RTT Ping"]
  end

  subgraph Server["Node.js + Express + ws"]
    API["REST API (Auth, 2FA, Posts, Rooms, Capsules, Reports)"]
    WS_S["WebSocket Hub (Chat, Presence, Signalling)"]
    MAIL["SMTP / Email Alerts & OTP Delivery"]
  end

  subgraph Data["Persistence & Relay"]
    DB["MongoDB Atlas (with local JSON fallback)"]
    ICE["STUN / TURN ICE Servers"]
  end

  UI --> API
  UI --> CMD
  UI --> CRYPTO --> WS_C
  WS_C <--> WS_S
  API <--> DB
  WS_S <--> DB
  API --> MAIL
  RTC <--> ICE
```

---

## Security & Encryption Transparency

KRCC Chat is intentionally explicit about what is and is not end-to-end encrypted:

| Feature | Protection | Zero-Knowledge E2EE? |
| :--- | :--- | :--- |
| **Private Rooms (passphrase-locked)** | PBKDF2 (100,000 iterations) + AES-256-GCM in browser; passphrase never leaves client | **Yes** |
| **Direct Messages (DMs)** | Client-side ECDH P-256 + AES-256-GCM ciphertext, plus server-wrapped AES-256-GCM `e2eeKeyVault` for multi-device recovery | **No** (key-synced encrypted, server holds vault wrapping secret) |
| **Public Rooms** | Plaintext over HTTPS/WSS (TLS), stored for moderation & profanity filtering | **No** (TLS in transit only) |
| **Group Chats** | Plaintext over HTTPS/WSS (TLS), stored in DB for history sync | **No** (TLS in transit only) |
| **Voice & Video Calls (WebRTC)** | Browser-native DTLS-SRTP peer-to-peer encryption in transit (mesh topology) | Transport-encrypted between peers (no custom Insertable Streams E2EE) |

---

## Key Features

### Privacy, Safety & Legal
- **Passphrase-Locked E2EE Private Rooms:** Client-side encryption using PBKDF2 + AES-256-GCM where the passphrase is never transmitted to the server.
- **Key-Synced Encrypted Direct Messages & Safety Numbers:** Client-side ECDH P-256 + AES-GCM DMs with encrypted multi-device key vault sync, a 60-digit SHA-256 safety number inspector, live WebSocket RTT latency, and local `.txt` transcript export.
- **Privacy Policy & Terms of Service:** Accessible directly from the sign-in screen (`#privacy` / `#terms`) and inside **Settings**.
- **Report & Block Enforcement:** Report users (from profiles), messages (from the context menu), or posts directly to the **Admin Reports** review queue; blocked users are strictly prevented from sending direct messages or initiating calls server-side.
- **View Once (Tap-to-View):** Send disappearing text messages, photos, videos, or voice notes that expire once viewed and closed.
- **Two-Factor Authentication (2FA) & Session Management:** Email OTP verification plus 8 hashed recovery codes, active device session revocation, password-change email alerts with reset links, and **Public / Personal / Private** account privacy modes.
- **Role-Based Admin Control Centre:** Dedicated admin panel for users, verification, bans, session revocation, rooms, content filter, reports review (`open` / `resolved` / `dismissed`), and audit logs.

### Real-Time Communication
- **Friends-Only Group Voice & Video Calls:** Peer-to-peer WebRTC mesh supporting non-mutual friend invites (add any of your online friends to an active call), screen sharing on desktop, front/rear camera switching on mobile, and a draggable picture-in-picture overlay.
  - *Scaling note:* Peer-to-peer mesh works best for 2–4 participants. For larger group calls, deploy an SFU such as **LiveKit**, and configure TURN relay credentials (`METERED_TURN_URL` or `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL`) for reliable mobile connectivity.
- **Seamless Voice-to-Video Upgrade:** Convert an active voice call into a video call with a permission prompt without dropping the call.
- **Chat Themes & Custom Wallpapers:** Choose from 6 curated themes (**Obsidian**, **Midnight Emerald**, **Deep Ocean**, **Aurora Dusk**, **Warm Graphite**, **Starlight Grid**) or upload a custom wallpaper with an adjustable dim overlay.
- **Conversation Details Drawer:** Browse shared **Media**, **Voice Notes & Files**, **Starred**, and **Pinned** messages in one place, with one-tap jump-to-message.
- **Code-Gated Private Rooms & Group Chats:** Create public rooms, code-gated private rooms requiring admin approval, or multi-friend group conversations.
- **Message Actions & Rich Links:** Reply, forward, edit, star, pin, multi-select, delete for self/everyone, inline video playback, voice notes, safe auto-linked URLs, and live typing/read indicators.

### Social & Unique Features
- **KRCC Capsules:** Create server-sealed **Time-Lock Notes** (with live countdown and automatic unsealing) and **2-of-2 Mutual Reveal Pacts** with SHA-256 commitment hashes.
- **Social Feed & Profiles:** Share posts with reactions, comments, highlights, bookmarks, and archiving; discover suggested members; browse clickable friends lists; and maintain persistent search history.
- **Command Palette (`⌘K` / `Ctrl+K`):** Instant fuzzy launcher to jump between DMs, rooms, groups, capsules, calls, themes, safety numbers, and account settings via keyboard.
- **Instant Optimistic UI & Mobile Responsiveness:** Immediate visual updates across friend requests, approvals, reactions, saves, and room controls paired with lean MongoDB projections and `touch-action: manipulation`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Web Crypto API, WebRTC, WebSockets, custom Warm Obsidian CSS design system |
| **Backend** | Node.js, Express, `ws` WebSocket server |
| **Database** | MongoDB Atlas (Mongoose) with local JSON store fallback for offline testing |
| **Auth & Email** | Signed JWT sessions, Google Sign-In, Email OTP / 2FA, transactional security emails |
| **Deployment** | Render (auto-deploys on push to `main`; use a paid instance to prevent free-tier sleep/cold starts) |

---

## Local Development

### Prerequisites
- Node.js 18+
- npm 9+
- Optional: a MongoDB Atlas connection string (the backend falls back to a local JSON store when `MONGODB_URI` is unset)

### 1. Install Dependencies
```bash
npm install --prefix backend
npm install --prefix frontend
```

### 2. Run the Backend
```bash
cd backend
PORT=3001 npm start
```

### 3. Run the Frontend
```bash
cd frontend
npm start
```

Open `http://localhost:3000` in your browser. The frontend automatically connects to `ws://localhost:3001` during local development.

---

## Production Build

```bash
CI=true npm run build --prefix frontend
```

### Key Environment Variables (Backend)
- `PORT` — HTTP & WebSocket port (default `3001`)
- `MONGODB_URI` — MongoDB Atlas URI (optional; falls back to local JSON store if omitted)
- `JWT_SECRET` — Secret key for signing authentication tokens
- `KRCC_KEY_VAULT_SECRET` — Optional dedicated AES-256-GCM secret for wrapping synced DM key vaults (falls back to `JWT_SECRET`)
- `APP_BASE_URL` — Public URL used in password reset and notification email links
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` / email API keys — For OTP verification, 2FA, and security alert emails
- `GOOGLE_CLIENT_ID` — Enables Google Sign-In
- `METERED_TURN_URL` or `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` — Relay server credentials for WebRTC calls on restrictive mobile networks
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — Enables Web Push notifications (generate with `npx web-push generate-vapid-keys`)
- `R2_ENDPOINT` / `S3_ENDPOINT`, `R2_BUCKET` / `S3_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_REGION` — Offloads browser-encrypted photos, files, and voice notes to Cloudflare R2 or AWS S3 (falls back to DB storage when unset)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` — Enables paid 1:1 scheduled call checkout via Razorpay

---

## Verification Checks

```bash
# Backend syntax validation
node --check backend/server.js backend/db.js backend/store.js backend/mailer.js

# Frontend undefined-reference lint
cd frontend && npx eslint --no-eslintrc --env browser,es2021 --global process \
  --parser-options=ecmaVersion:2022,sourceType:module,ecmaFeatures:{jsx:true} \
  --rule 'no-undef: error' src/*.js

# Frontend production build
CI=true npm run build --prefix frontend
```

---

## Licence

MIT
