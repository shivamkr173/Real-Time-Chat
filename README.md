# KRCC Chat

A full-stack, real-time messaging, social, and group calling platform built with **React**, **Node.js**, **WebSockets**, **WebRTC**, **Web Crypto API (E2EE)**, and **MongoDB Atlas**.

Designed for everyday human warmth and engineering clarity — featuring end-to-end encrypted direct messages, Signal-style SHA-256 safety number verification, peer-to-peer group voice and video calling with seamless voice-to-video upgrades, view-once media, time-locked capsules, a social feed, and a keyboard-driven command palette (`⌘K` / `Ctrl+K`).

**Live Deployment:** https://prodigy-trackcode-4.onrender.com

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["React Web Client"]
    UI["Chat, Feed, Profile & Admin UI"]
    CMD["Command Palette (Ctrl/Cmd+K)"]
    E2EE["Web Crypto API (ECDH P-256 + AES-GCM)"]
    RTC["WebRTC Mesh (Audio / Video / Screen Share)"]
    WS_C["WebSocket Client + Auto-Reconnect & RTT Ping"]
  end

  subgraph Server["Node.js + Express + ws"]
    API["REST API (Auth, 2FA, Posts, Rooms, Capsules)"]
    WS_S["WebSocket Hub (Chat, Presence, Signalling)"]
    MAIL["SMTP / Email Alerts & OTP Delivery"]
  end

  subgraph Data["Persistence & Relay"]
    DB["MongoDB Atlas (with local JSON fallback)"]
    ICE["STUN / TURN ICE Servers"]
  end

  UI --> API
  UI --> CMD
  UI --> E2EE --> WS_C
  WS_C <--> WS_S
  API <--> DB
  WS_S <--> DB
  API --> MAIL
  RTC <--> ICE
```

---

## Key Features

### Privacy & Security
- **End-to-End Encrypted Direct Messages:** Client-side key agreement using ECDH P-256 and message/file encryption with AES-GCM via the browser Web Crypto API.
- **SHA-256 Safety Number Verification:** Click the **E2EE** badge in any DM header to inspect and copy a deterministic 60-digit fingerprint derived from both peers' public keys, view live WebSocket latency, or export a local `.txt` chat transcript.
- **View Once (Tap-to-View):** Send disappearing text messages, photos, videos, or voice notes that expire permanently once viewed and closed.
- **Two-Factor Authentication (2FA):** Email OTP verification plus 8 hashed backup recovery codes.
- **Session Management & Account Modes:** Active device session viewer with remote revocation, password-change email alerts with reset links, and **Public / Personal / Private** account privacy modes.
- **Role-Based Admin Control Centre:** Dedicated admin panel for user management, verification, bans, session revocation, and audit logs (hidden from regular users).

### Real-Time Communication
- **Friends-Only Group Voice & Video Calls:** Peer-to-peer WebRTC mesh supporting non-mutual friend invites (add any of your online friends to an active call), screen sharing on desktop, front/rear camera switching on mobile, and a draggable picture-in-picture overlay so you can chat while on a call.
- **Seamless Voice-to-Video Upgrade:** Convert an active voice call into a video call with a permission prompt — without dropping the call or interrupting audio.
- **Chat Themes & Custom Wallpapers:** Choose from 6 curated themes (**Obsidian**, **Midnight Emerald**, **Deep Ocean**, **Aurora Dusk**, **Warm Graphite**, **Starlight Grid**) or upload a custom wallpaper with an adjustable dim overlay.
- **Conversation Details Drawer:** Browse shared **Media**, **Voice Notes & Files**, **Starred**, and **Pinned** messages in one place, with one-tap jump-to-message.
- **Code-Gated Private Rooms & Group Chats:** Create public rooms, code-gated private rooms requiring admin approval, or multi-friend group conversations.
- **Message Actions & Rich Links:** Reply, forward, edit, star, pin, multi-select, delete for self/everyone, inline video playback, voice notes, safe auto-linked URLs, and live typing/read indicators.

### Social & Unique Features
- **KRCC Capsules:** Create server-sealed **Time-Lock Notes** (with live countdown and automatic unsealing) and **2-of-2 Mutual Reveal Pacts** with SHA-256 commitment hashes.
- **Social Feed & Profiles:** Share posts with reactions, comments, highlights, bookmarks, and archiving; discover suggested members; browse clickable friends lists; and maintain persistent search history.
- **Command Palette (`⌘K` / `Ctrl+K`):** Instant fuzzy launcher to jump between DMs, rooms, groups, capsules, calls, themes, safety numbers, and account settings via keyboard.
- **Instant Optimistic UI & Zero-Delay Mobile Taps:** Immediate visual updates across friend requests, approvals, reactions, saves, and room controls paired with lean MongoDB projections and `touch-action: manipulation`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Web Crypto API, WebRTC, WebSockets, custom Warm Obsidian CSS design system |
| **Backend** | Node.js, Express, `ws` WebSocket server |
| **Database** | MongoDB Atlas (Mongoose) with local JSON store fallback for offline testing |
| **Auth & Email** | Signed JWT sessions, Google Sign-In, Email OTP / 2FA, transactional security emails |
| **Deployment** | Render (auto-deploys on push to `main`) |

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
- `APP_BASE_URL` — Public URL used in password reset and notification email links
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` / email API keys — For OTP verification, 2FA, and security alert emails
- `GOOGLE_CLIENT_ID` — Enables Google Sign-In
- `TURN_*` / ICE configuration — Optional relay credentials for restricted mobile networks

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
