# KRCC Chat — REST & WebSocket API Reference

Base URL (local): `http://localhost:3001`  
Base URL (production): `https://prodigy-trackcode-4.onrender.com`

Authenticated routes require an `Authorization: Bearer <token>` header returned by `/api/auth/login`, `/api/auth/verify-email`, or `/api/auth/google`. Admin routes additionally require `role === 'admin'`.

---

## 1. Authentication, 2FA & Sessions

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a new account (enforces strong password policy) and send Gmail OTP |
| `POST` | `/api/auth/verify-email` | Public | Verify 6-digit email OTP and issue session token |
| `POST` | `/api/auth/resend-otp` | Public | Resend email verification OTP |
| `GET` | `/api/auth/config` | Public | Return public auth configuration (e.g. Google Client ID if enabled) |
| `POST` | `/api/auth/google` | Public | Verify Google ID token and sign in or route to profile completion |
| `POST` | `/api/auth/complete-profile` | User | Complete username, DOB, gender, and optional strong password after Google sign-up |
| `POST` | `/api/auth/login` | Public | Authenticate by username or email (returns 2FA challenge if enabled) |
| `POST` | `/api/auth/login/verify-2fa` | Public | Verify email 2FA code or recovery code |
| `POST` | `/api/auth/login/resend-2fa` | Public | Resend login 2FA OTP |
| `POST` | `/api/auth/2fa/request-enable` | User | Send OTP to enable 2FA |
| `POST` | `/api/auth/2fa/confirm-enable` | User | Confirm 2FA activation and generate 8 hashed recovery codes |
| `POST` | `/api/auth/2fa/request-disable` | User | Send OTP to disable 2FA |
| `POST` | `/api/auth/2fa/disable` | User | Disable 2FA |
| `POST` | `/api/auth/2fa/regenerate-codes` | User | Rotate 2FA recovery codes |
| `POST` | `/api/auth/forgot-password` | Public | Send password reset OTP & link |
| `POST` | `/api/auth/reset-password` | Public | Reset password using OTP or token (strong password enforced) |
| `POST` | `/api/auth/change-password` | User | Change password and dispatch security email alert |
| `POST` | `/api/auth/logout` | User | Revoke current session |
| `GET` | `/api/auth/me` | User | Fetch current authenticated user profile |
| `GET` | `/api/auth/sessions` | User | List active device sessions |
| `DELETE` | `/api/auth/sessions/:sid` | User | Remotely log out a specific device session |
| `POST` | `/api/auth/sessions/revoke-others` | User | Revoke all other device sessions |
| `PUT` | `/api/auth/profile` | User | Update display name, bio, status, gender, DOB, and avatar |
| `PUT` | `/api/auth/settings` | User | Update account privacy (`public` / `personal` / `private`) & preferences |
| `PUT` | `/api/auth/email-prefs` | User | Update notification email preferences |
| `POST` | `/api/auth/public-key` | User | Publish client ECDH P-256 public key |
| `POST` | `/api/auth/e2ee-key-vault` | User | Sync or retrieve server-wrapped AES-256-GCM DM key vault |

---

## 2. Users, Friends, Safety & Search

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users/search?q=` | User | Search verified users by name, username, or email |
| `GET` | `/api/users/suggestions` | User | Suggested accounts to connect with |
| `GET` | `/api/users/:username/profile` | User | View user profile (respects privacy settings) |
| `GET` | `/api/users/:username/friends` | User | View a user's friends list |
| `GET` | `/api/users/:username/key` | User | Fetch a peer's ECDH public key |
| `POST` | `/api/friends/:target/unfriend` | User | Remove a friend |
| `POST` | `/api/auth/close-friends/:target` | User | Toggle close-friend status |
| `POST` | `/api/auth/block/:target` | User | Block/unblock a user (enforced server-side on DMs and calls) |
| `GET` | `/api/account/activity` | User | Recent account activity summary |
| `GET` | `/api/search-history` | User | List saved search history |
| `POST` | `/api/search-history` | User | Record a search query or profile visit |
| `DELETE` | `/api/search-history/:id` | User | Delete one history entry |
| `DELETE` | `/api/search-history` | User | Clear all search history |
| `POST` | `/api/reports` | User | Submit a moderation report for a user, message, or post |

---

## 3. Messaging, Rooms, Groups & Media

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/rooms` | User | List public and authorised private rooms |
| `POST` | `/api/rooms` | User | Create a public or code-gated private room |
| `POST` | `/api/rooms/join-by-code` | User | Request entry to a private room using its join code |
| `POST` | `/api/rooms/:name/requests/:target/approve` | Room Admin | Approve pending room member |
| `POST` | `/api/rooms/:name/requests/:target/reject` | Room Admin | Reject pending room member |
| `GET` | `/api/groups` | User | List user's group chats |
| `POST` | `/api/groups` | User | Create a new group conversation |
| `GET` | `/api/groups/:id/messages` | User | Fetch group message history |
| `POST` | `/api/groups/:id/members` | User | Add members to a group |
| `POST` | `/api/groups/:id/leave` | User | Leave a group |
| `GET` | `/api/dm-threads` | User | List DM threads sorted by latest activity |
| `GET` | `/api/dm/:peer` | User | Paginated encrypted DM history with a peer |
| `POST` | `/api/messages/action` | User | Reply, edit, pin, unpin, star, unstar, or delete messages |
| `POST` | `/api/messages/react` | User | Toggle emoji reaction on a message |
| `GET` | `/api/chat/disappearing` | User | Get disappearing-message timer for a room or DM |
| `POST` | `/api/chat/disappearing` | User | Configure disappearing-message timer |
| `GET` | `/api/storage/status` | User | Check whether R2/S3 encrypted object storage is configured |
| `POST` | `/api/storage/upload` | User | Upload client-encrypted binary payload to R2/S3 |
| `GET` | `/api/storage/object/:key` | User | Stream encrypted object back to authorised client |

---

## 4. Calls, Scheduled Sessions & Payments

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/ice-servers` | User | Return STUN and configured TURN relay credentials |
| `GET` | `/api/calls` | User | Fetch call history logs |
| `DELETE` | `/api/calls/:id` | User | Delete one call log entry |
| `DELETE` | `/api/calls` | User | Clear all call history |
| `GET` | `/api/sessions/config` | Public | Public session configuration (whether Razorpay is active) |
| `GET` | `/api/sessions` | User | List scheduled calls for the signed-in user |
| `POST` | `/api/sessions` | User | Schedule a free or paid 1:1 call and generate join code (`session_invite` alert sent to guest) |
| `GET` | `/api/sessions/join/:code` | User | Look up a scheduled call by join code |
| `POST` | `/api/sessions/:id/razorpay/order` | User | Create Razorpay checkout order for a paid session |
| `POST` | `/api/sessions/:id/razorpay/verify` | User | Verify HMAC-SHA256 Razorpay payment signature |
| `POST` | `/api/sessions/:id/start` | User | Mark a scheduled session live |
| `POST` | `/api/sessions/:id/cancel` | User | Cancel a scheduled session |
| `DELETE` | `/api/sessions/:id` | User | Delete a scheduled session |

---

## 5. Social Feed, Capsules, Notifications & Branding

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/posts` | User | Fetch social feed posts (supports highlights & filtering) |
| `POST` | `/api/posts` | User | Create a new post |
| `POST` | `/api/posts/:id/like` | User | Toggle like |
| `POST` | `/api/posts/:id/react` | User | Add/update emoji reaction |
| `POST` | `/api/posts/:id/comments` | User | Add a comment |
| `DELETE` | `/api/posts/:id/comments/:commentId` | User | Delete a comment |
| `POST` | `/api/posts/:id/highlight` | User | Toggle highlight badge on own post |
| `POST` | `/api/posts/:id/save` | User | Bookmark/unbookmark a post |
| `POST` | `/api/posts/:id/archive` | User | Archive/restore own post |
| `DELETE` | `/api/posts/:id` | User | Delete own post |
| `GET` | `/api/notifications` | User | List notifications and unread count |
| `POST` | `/api/notifications/read-all` | User | Mark all notifications as read |
| `POST` | `/api/notifications/:id/read` | User | Mark a single notification as read |
| `DELETE` | `/api/notifications` | User | Clear all notifications |
| `GET` | `/api/capsules` | User | List Time-Lock Notes and 2-of-2 Mutual Reveal Pacts |
| `POST` | `/api/capsules` | User | Create a sealed capsule |
| `POST` | `/api/capsules/:id/respond` | User | Submit second seal for a Mutual Reveal Pact |
| `DELETE` | `/api/capsules/:id` | User | Delete a capsule |
| `GET` | `/api/branding` | Public | Fetch active white-label branding (`appName`, logo, colours) |
| `GET` | `/api/push/config` | Public | Return VAPID public key if Web Push is enabled |
| `POST` | `/api/push/subscribe` | User | Register a browser Web Push subscription |
| `POST` | `/api/push/unsubscribe` | User | Remove a Web Push subscription |
| `POST` | `/api/push/test` | User | Send a test Web Push notification to current device |

---

## 6. Admin Control Centre

All routes require `requireAuth` + `requireAdmin`.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/admin/overview` | Users, rooms, stats, reports, and audit logs |
| `POST` | `/api/admin/users` | Provision a verified member (strong password enforced) |
| `POST` | `/api/admin/users/:username/verify` | Manually verify a user account |
| `POST` | `/api/admin/users/:username/ban` | Ban or unban a user |
| `POST` | `/api/admin/users/:username/role` | Promote/demote between `user` and `admin` |
| `POST` | `/api/admin/users/:username/revoke-sessions` | Force-logout all sessions for a user |
| `POST` | `/api/admin/users/:username/kick` | Disconnect active WebSocket sessions |
| `DELETE` | `/api/admin/users/:username` | Permanently delete a user |
| `POST` | `/api/admin/rooms` | Create a room |
| `POST` | `/api/admin/rooms/:room/announcement` | Toggle read-only announcement channel mode |
| `DELETE` | `/api/admin/rooms/:room` | Delete a room |
| `POST` | `/api/admin/announce` | Broadcast a global announcement |
| `POST` | `/api/admin/blocked-words` | Update profanity/safety word filter |
| `POST` | `/api/admin/reports/:id/status` | Update moderation report (`open` / `resolved` / `dismissed`) |
| `PUT` | `/api/admin/branding` | Update white-label app name, logo URL, and theme colour |

---

## 7. WebSocket Events (`ws://` / `wss://`)

| Category | Event Types |
| :--- | :--- |
| **Connection & Auth** | `PING`, `AUTH`, `LOGIN`, `LOGOUT` |
| **Rooms & Messaging** | `JOIN`, `LEAVE`, `MESSAGE`, `TYPING`, `PRIVATE_MESSAGE`, `PRIVATE_TYPING`, `GROUP_MESSAGE` |
| **Friends** | `FRIEND_REQUEST`, `FRIEND_ACCEPT`, `FRIEND_REJECT`, `FRIEND_REMOVE` |
| **WebRTC Signalling** | `CALL_INVITE`, `CALL_JOIN`, `CALL_DECLINE` / `CALL_REJECT`, `CALL_LEAVE` / `CALL_END`, `CALL_OFFER`, `CALL_ANSWER`, `ICE_CANDIDATE`, `CALL_MEDIA_STATE` |
| **Voice → Video Upgrade** | `CALL_VIDEO_UPGRADE_REQUEST`, `CALL_VIDEO_UPGRADE_ACCEPT`, `CALL_VIDEO_UPGRADE_DECLINE` |
| **In-Call Collaboration** | `CALL_WHITEBOARD_DRAW`, `CALL_WHITEBOARD_CLEAR`, `CALL_POLL_CREATE`, `CALL_POLL_VOTE`, `CALL_POLL_CLOSE` |

---

## Error Handling Conventions

- `400` — Validation error (e.g. weak password, missing required field, invalid date)
- `401` — Missing or invalid authentication token
- `403` — Authenticated but insufficient privileges (e.g. non-admin accessing `/api/admin/*`)
- `404` — Resource not found
- `503` — Optional integration not configured on this server (environment variable names are never exposed to non-admin users)
