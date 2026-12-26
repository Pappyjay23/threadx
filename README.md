<div align="center">
  <h1>💬 ThreadX</h1>
  <p><strong>Real-time messaging — direct chats, group conversations, and everything in between.</strong></p>
  <p>
    <a href="https://threadx-vp.vercel.app"><strong>🚀 Try the live demo →</strong></a>
  </p>
  <p>
    <a href="https://github.com/Pappyjay23/threadx/actions/workflows/ci.yml"><img src="https://github.com/Pappyjay23/threadx/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  </p>
</div>

## 🚀 Live Demo

**[threadx-vp.vercel.app](https://threadx-vp.vercel.app)** — click **Try the live demo** on the landing or login page to enter a pre-seeded workspace with conversations, a group you administer, unread badges, a reply chain, and an image message. No sign-up required.

| Account | Email | Password | Notes |
| --- | --- | --- | --- |
| **Demo** | `demo@threadx.app` | `ThreadxDemo!2026` | The one-click demo account; admin of **Product Launch** |
| Ada | `ada@threadx.app` | `ThreadxDemo!2026` | Member of both demo groups |
| Tobi | `tobi@threadx.app` | `ThreadxDemo!2026` | Member of **Product Launch** |
| Maya | `maya@threadx.app` | `ThreadxDemo!2026` | Admin of **Design Crit** |

**Try the real-time features yourself:** open a private/incognito window, sign in as Ada or Tobi, and chat with the Demo account in your normal window. Typing indicators, presence dots, unread counts, and optimistic message sends all flow live between the two sessions.

**Why does the first load pause?** The API runs on Render's free tier, which sleeps after ~15 minutes of inactivity; waking it takes about a minute. ThreadX handles that cold start explicitly: the page renders instantly, a background `/ready` probe wakes the API while you read, an inline note explains the wait with an elapsed timer, and every button stays usable — no blank spinners. Demo data is a shared public sandbox that resets between visits once no demo user is online (and on boot via `SEED_DEMO` when stale — see [Demo workspace](#-demo-workspace)). Concurrent demo sessions share the live workspace, so opening Demo + Ada/Tobi in two browsers still tests realtime together. Demo accounts only ever see other demo accounts.

## 📸 Snapshots

![ThreadX live demo workspace — seeded conversations, pinned chat and unread badges](docs/screenshots/dashboard.png)

| Landing page | Sign in | Group conversation |
| --- | --- | --- |
| ![Landing page with the one-click live demo](docs/screenshots/landing.png) | ![Sign in page with the live demo shortcut](docs/screenshots/login.png) | ![Product Launch group with reply chain and image message](docs/screenshots/group-chat.png) |

> Captured from the seeded demo workspace with `cd frontend && npm run screenshots`.

## 🌟 Overview

**ThreadX** is a full-stack real-time messaging application built for seamless one-on-one and group conversations. Users sign up (or continue with Google), and immediately get access to a conversation-centric workspace: direct chats, group rooms with admin controls, image sharing, message replies, pinned chats, and live typing indicators — all streaming over WebSocket in real time. The app pairs a fast React SPA with an Express API backed by MongoDB, using JWT access tokens, rotating httpOnly refresh cookies, automatic token refresh, and Arcjet-powered security on every endpoint.

## 🏗 Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser — React 19 SPA (Vercel)"]
    UI[Pages & chat UI]
    Store["Zustand UI state + TanStack Query cache"]
    Ready[API readiness probe<br/>/ready · waking → ready]
    Axios[Axios + refresh interceptor]
    SocketClient[Socket.IO client]
    SW[Service worker<br/>app-shell precache]
  end

  subgraph API["API — Express 5 + Socket.IO (Render / Docker)"]
    REST[REST routes<br/>/api/auth · /api/user · /api/messages]
    SIO[Socket.IO gateway<br/>presence · typing · new messages]
    Guard[Auth · origin validator · Arcjet]
    Ops["Pino JSON logs · x-request-id<br/>/health · /ready · graceful shutdown"]
    Seed[Demo workspace seeder<br/>SEED_DEMO on boot]
  end

  DB[(MongoDB Atlas)]
  Media[Cloudinary]
  Mail[Resend / SMTP]
  Google[Google OAuth]

  UI --> Store --> Ready
  Store --> Axios --> Guard --> REST
  Axios -- signed direct upload --> Media
  SocketClient <--> SIO
  REST --> DB
  SIO --> DB
  Guard --> DB
  Ops -. ping .-> DB
  Seed --> DB
  Browser --> Google
  REST --> Mail
  Media -. media URLs .-> UI
```

## 🛠 Tech Stack

### Frontend

- [React 19](https://react.dev) – function components and hooks.
- [Vite 7](https://vitejs.dev/) – dev server and production builds.
- [TypeScript](https://www.typescriptlang.org/) – strict typing across components, stores, and the API layer.
- [Tailwind CSS v4](https://tailwindcss.com/) – utility-first styling.
- [React Router v7](https://reactrouter.com/) – public vs. protected routes.
- [TanStack Query](https://tanstack.com/query) – server-state cache for chats, contacts and cursor-paginated messages, optimistic mutations, prefetch-on-hover, and realtime cache reconciliation from Socket.IO events.
- [Zustand](https://zustand-demo.pmnd.rs/) – lightweight state for auth, the API readiness probe, and UI-only chat state (active chat, reply target, sound).
- [Axios](https://axios-http.com/) – HTTP client with `Authorization` headers, a single-flight refresh interceptor, and request timeouts.
- [Socket.IO Client](https://socket.io/) – real-time bidirectional messaging.
- [Zod](https://zod.dev/) – client-side form validation.
- [Emoji Picker React](https://github.com/ealush/emoji-picker-react) – in-chat emoji selection.
- [React Markdown](https://github.com/remarkjs/react-markdown) – render markdown-formatted messages (safe by default, no raw HTML).
- [Sonner](https://sonner.emilkowal.ski/) – toast notifications.
- [React Icons](https://react-icons.github.io/react-icons/) – icon set.
- [Google OAuth (`@react-oauth/google`)](https://github.com/MomenSherif/react-oauth) – optional Google sign-in using the redirect authorization-code flow (no popups).
- **PWA** – installable, with Workbox app-shell precaching via `vite-plugin-pwa`.

### Backend

- [Node.js](https://nodejs.org/) – runtime.
- [Express 5](https://expressjs.com/) – REST API (`/api/auth`, `/api/user`, `/api/messages`).
- [TypeScript](https://www.typescriptlang.org/) – strict mode, typed controllers and models.
- [Socket.IO](https://socket.io/) – real-time event server (online presence, typing indicators, message fan-out).
- [MongoDB](https://www.mongodb.com/) + [Mongoose](https://mongoosejs.com/) – users, conversations, messages, refresh tokens, password-reset tokens.
- [JWT](https://jwt.io/) – short-lived access tokens (kept in memory by the SPA); rotating refresh tokens stored as SHA-256 hashes with a TTL index, session families for reuse detection, and `httpOnly` cookies.
- [bcrypt](https://github.com/kelektiv/node.bcrypt.js) – password hashing.
- [Zod](https://zod.dev/) – request validation across auth, message and group routes, plus startup environment validation.
- [Arcjet](https://arcjet.com/) – shield, bot detection, and sliding-window rate limiting (`@arcjet/node`).
- [Cloudinary](https://cloudinary.com/) – signed direct uploads for profile pictures, group avatars, and message images.
- [Google Auth Library](https://github.com/googleapis/google-auth-library-nodejs) – Google sign-in.
- [Nodemailer](https://nodemailer.com/) + [Resend](https://resend.com/) – transactional email (SMTP in development, Resend in production).
- [Pino](https://getpino.io/) + [pino-http](https://github.com/pinojs/pino-http) – structured JSON logs with per-request `x-request-id` correlation and redacted auth/cookie headers.
- [cookie-parser](https://github.com/expressjs/cookie-parser) & [cors](https://github.com/expressjs/cors) – cookies and CORS for the SPA.
- [Docker](https://www.docker.com/) – multi-stage non-root API image with a `/ready` healthcheck; Compose stack with MongoDB for local development.

## ✨ Key Features

- **One-click public demo** — a pre-seeded workspace (`demo@threadx.app` + three persona accounts) with a self-healing seed that resets between visits when nobody is in the demo and on boot when stale, plus guardrails that keep demo and real accounts apart.
- **Free-tier cold-start aware UX** – background `/ready` probe (`waking → ready | unreachable`) that validates the JSON response and distinguishes offline, blocked/network, updating/stale, and slow-wake states, pages render immediately while the API wakes, buttons show *"Waking the demo server…"*, and a retryable inline note explains the wait.
- **Authentication** – email/password sign-up and login, plus Google sign-in with the custom-styled button when configured. Google sign-in uses the **redirect UX** authorization-code flow: the browser navigates to Google and returns to `/auth/google/callback` with a one-time code (no popup, so popup blockers and privacy extensions cannot break it); the SPA verifies a sessionStorage CSRF `state`, the API exchanges the code server-side with the client secret and sends the same `redirect_uri`, then verifies the returned ID token against our client ID and a verified email. Access tokens live in memory only; refresh tokens are rotated on every use, stored as SHA-256 hashes with a TTL index, and delivered as an `httpOnly` cookie.
- **Refresh-token reuse detection** – every login starts a token family; replaying a consumed refresh token after a short grace window (for concurrent tabs) revokes the entire family.
- **Forgot / Reset Password** – email-based reset with time-limited, hashed tokens. Responses never reveal whether an email exists, reset links are built only from the configured `CLIENT_URL`, and a completed reset revokes every active session.
- **Session resilience** – the Axios interceptor calls `/auth/refresh` on 401, single-flights concurrent refreshes, and retries the original request; transient network failures keep auth state instead of logging the user out. Logout authenticates with the refresh cookie alone, so an expired access token can never trap a session.
- **Direct Messaging** – one-on-one conversations with cursor-paginated history (30 messages per page), cached by TanStack Query and prefetched on conversation hover so reopening a chat is instant while it revalidates in the background.
- **Group Chats** – named groups with a custom avatar; the admin can add/remove members or delete the group, and members can leave.
- **Message Replies** - reply to any message with a linked preview; click to scroll to the original (older unloaded target messages are paged in automatically, with a clear notice if still unavailable).
- **Message Editing** - senders can edit their own text messages and image captions inline (Enter saves, Shift+Enter adds a newline, Escape cancels) with an optimistic update, rollback on failure, a sender-only `PATCH` endpoint, realtime `messageEdited` sync across tabs, and an `(edited)` marker. Image-only messages are not editable.
- **Image Sharing** - send images in chat through signed direct Cloudinary uploads.
- **Optimistic UI** - messages appear immediately with a temporary ID, swap to the server document on confirmation, and roll back with an error toast on failure.
- **Unread Counts & Mark as Read** - per-conversation unread badges backed by `unreadCount` / `lastReadAt` maps; counts are reconciled across all participants when a message is deleted, new group members start read at join time, marking read accepts either a conversation id or a contact-start partner id, background tabs keep counts honest until visible, badges cap at `99+` with screen-reader labels, and chats/messages reconcile after a socket reconnect.
- **Mobile-first chat actions** - desktop message/chat menus render in a portaled, viewport-aware floating layer that flips above the trigger and clamps to the screen; mobile breaks these into a bottom action sheet (also opened by long-press) with focus return and Escape/backdrop dismissal. Long reply previews, messages, and inline code wrap anywhere instead of overflowing the bubble.
- **Pin Chats** – pin conversations to the top of the chat list (per user).
- **Real-time Typing Indicators** – live "…is typing" state broadcast to conversation participants.
- **Online Presence** – connected user IDs pushed to all clients over WebSocket, accurate across multiple tabs/devices.
- **Live sync everywhere** – unread counts, read receipts, message deletions, typing state, and group/member changes propagate to every participant's open tabs in real time.
- **Delete Messages** – senders can delete their own messages; image assets are removed from Cloudinary first.
- **Chat Deletion (soft-delete)** – deleting a direct chat sets a per-user `hidden` flag; the conversation reappears automatically when a new message arrives. Group deletion (admin only) is a hard delete that purges messages and Cloudinary assets.
- **Profile Management** – upload a profile picture via signed Cloudinary upload.
- **Sound Notifications** – toggleable in-app sound on incoming messages.
- **PWA & social sharing** – installable with an app-shell precache and navigation fallback via `vite-plugin-pwa` / Workbox, manifest metadata (id/scope/categories/shortcuts) and iOS meta tags; Open Graph/Twitter cards include a branded 1200×630 JPEG `og-image.jpg` (~94 KiB; real Product Launch UI + live-demo callout) so shared links render a rich preview on WhatsApp, X, LinkedIn and Discord; the legacy `og-image.png` stays online for previously cached HTML.
- **Resilient, accessible UI** – a top-level error boundary turns unexpected render errors into a recoverable reload screen; chat/contact rows are keyboard operable, icon buttons carry accessible names, the delete confirmation dialog and image lightbox expose `role="dialog"` / `aria-modal` with Escape-to-close, focus moves to and returns from the lightbox, and live regions announce page loading and incoming messages.
- **Operations-ready API** – structured Pino JSON logs (`LOG_LEVEL`, silent under tests) with redacted credentials and an echoed `x-request-id`; `/health` liveness and `/ready` MongoDB ping (503 when disconnected); graceful `SIGTERM`/`SIGINT` shutdown; non-root Docker image with healthcheck; `docker compose up` boots MongoDB + seeded API locally.
- **Security** – Arcjet shield, bot detection, and per-IP sliding-window rate limiting on auth routes (10 req/min) and general API routes (100 req/min); production origin validation on mutating requests; Zod validation on every message/group/auth route; participant checks on read/pin and every conversation endpoint; passwords of 8+ characters; JSON 404s and malformed-body handling; Cloudinary upload signatures scoped to folder, format list and a server-chosen random `public_id`; startup env validation with fail-fast errors; generic 5xx responses that never leak internals.

## 🧠 Engineering Notes

- **API readiness / cold-start UX (`frontend/src/store/useServerStatus.ts`)** — the API may be asleep on Render's free tier. A probe polls `GET /ready` (7s per-attempt timeout, 2s interval, 120s overall cap) and validates `{ status: "ok" }`, exposing `unknown → waking → ready | unreachable`. It deliberately avoids `/health`: the EasyPrivacy filter list — enabled by default in uBlock Origin, AdGuard and Brave Shields — contains `||onrender.com/health`, so browser probes to that path fail with `net::ERR_BLOCKED_BY_CLIENT` before reaching Render (the rest of `/api/*` and `/ready` are unaffected because the rule is path-scoped). Failure modes fail fast instead of waiting two minutes with a misleading "check your connection" message: offline browsers fail immediately, repeated instant network rejections (~4s) report a possible browser blocker, and repeated 404/non-JSON responses (~6s) report an updating/unavailable API; 5xx, timeouts and Render's HTML spin-up page keep polling with the elapsed timer. `window` `online` events automatically restart an unreachable probe. `App` starts the probe and `checkAuth` on mount, but public routes render immediately — the session check waits on the probe instead of blocking the UI. Auth actions await the same probe, so a click while the server is waking simply joins the in-flight probe and resumes automatically once ready. `ServerStatusNote` stays hidden during the first 1.5s so warm loads never flash a "waking" message, then shows an elapsed timer or the exact error with a Retry button. `axiosInstance` has a 30s timeout and distinguishes normalized network/timeout errors from HTTP errors (both raw `AxiosError`s and normalized rejections are handled).
- **Auth & token rotation (`backend/src/controllers/auth.controller.ts`)** — access JWTs (15m default) are held in memory by the SPA (`frontend/src/config/token.ts`), never in localStorage or a JS-readable cookie; every boot rehydrates the session by calling `POST /auth/refresh` with the `httpOnly` refresh cookie (`Secure` + `SameSite=None` in production, `Strict` in development). Refresh tokens (7d default, separate secret) are stored as SHA-256 hashes with a TTL index (`expireAfterSeconds: 0`) and a `familyId` per login. Each refresh atomically claims the stored token (`findOneAndUpdate` setting `rotatedAt`) so concurrent refreshes have exactly one winner. Replaying a consumed token within a 15s grace window is treated as a concurrent-tab retry (401, session intact); replaying it later is treated as theft and revokes the whole family. Password resets and logout delete session records, and password-reset links are built only from the configured `CLIENT_URL`. Google sign-in uses the authorization-code flow in **redirect mode** (`ux_mode: "redirect"`) with our custom button: the browser leaves for Google and returns to the unguarded `/auth/google/callback` route with a single-use `code` and `state`; the SPA validates `state` against a per-click `sessionStorage` value (StrictMode-safe, one exchange per code) and posts the code to the API. The API derives the token-exchange `redirect_uri` from the validated request `Origin` (`${origin}/auth/google/callback`, falling back to `CLIENT_URL`) so it exactly matches the URI Google redirected to, exchanges the code with `OAuth2Client.getToken({ code, redirect_uri })` (using `GOOGLE_CLIENT_SECRET`, which never reaches the browser), and verifies the returned ID token via `verifyIdToken({ audience })`, requiring `email_verified`. Redirect mode avoids popups entirely, so popup blockers, uBlock/AdGuard/Brave Shields and password-manager extensions cannot block sign-in with the `Failed to open popup window` GSI error. Mutating requests in production must carry an allowed `Origin`/`Referer` (`originValidator`).
- **Input validation & error hygiene (`backend/src/schemas/`, `backend/src/utils/validation.utils.ts`)** — Zod schemas validate every auth, message and group payload (message length, reply targets must belong to the same conversation, group sizes/names, ObjectId formats). Invalid ObjectIds return 400 instead of 500, unknown routes return a JSON 404, malformed JSON returns 400, and controllers return generic error messages without leaking `error.message`. Contact search input is regex-escaped and length-capped, and demo accounts can never share a conversation or group with real accounts.
- **Auth session integrity (`frontend/src/store/useAuthStore.ts`)** - `checkAuth` is single-flight (StrictMode-safe) and guarded by an auth epoch so a slow session check cannot overwrite an explicit login, signup, Google login, or logout. Explicit auth transitions wait for any in-flight check to settle before sending their request, preventing an older `/auth/refresh` Set-Cookie from racing the new session. The store tracks which user owns the socket and replaces a connected socket from another identity; logout/forced logout disconnect immediately, clear query caches and chat UI state, and complete even if the logout API call fails.
- **Real-time layer (`backend/src/config/socket.config.ts`)** - Socket.IO authenticates every handshake with a dynamic `auth` callback that reads the SPA's in-memory access token on **every** connect/reconnect; on auth errors the client calls `POST /auth/refresh`, stores the new token and reconnects. Each socket joins a per-user room (`user:<id>`) and presence tracks a `Map<userId, Set<socketId>>`, so multiple tabs/devices all receive events and a user stays online until the last socket closes. A socket joining while its user is already online still receives the current presence snapshot directly, so newly opened tabs show online indicators immediately. `newMessage` is broadcast to every participant's sockets (including the sender's other tabs) with the optimistic `tempId` echoed so the originating tab reconciles without duplicates. Typing events verify conversation membership, are throttled per socket/conversation (start/stop transitions always pass, repeated same-state floods collapse), and broadcast as `typing:update`. Read/unread and lifecycle events keep every client in sync: `unreadUpdate` carries authoritative per-user counts on send/read/delete, `messagesRead` clears badges on the reader's other tabs and notifies the other participant, `messageEdited` broadcasts sender edits to all participants, `messageDeleted` removes a deleted message everywhere, and `chatsChanged` makes affected users refetch their chat list (group create/update/member changes/leave/delete, pin, direct-chat hide).
- **Server state & optimistic UI (`frontend/src/hooks/useChatQueries.ts`, `useRealtimeChat.ts`)** — TanStack Query owns chats, contacts (`useInfiniteQuery`) and messages (`useInfiniteQuery` with cursor pages flattened oldest→newest). Opening a conversation renders cached messages instantly while revalidating in the background, and hovering a conversation prefetches its history. `useSendMessage` cancels in-flight history, appends a `temp-<timestamp>` message to the newest page, rolls back with a toast on failure, and swaps in the server copy on success (the first message to a contact re-keys the cache to the new conversation id); `useDeleteMessage` and `useTogglePin` roll back from snapshots the same way. A single `useRealtimeChat` hook writes Socket.IO events straight into the Query cache: `newMessage` reconciles `tempId` echoes and appends live messages (including a pending contact-start cache keyed by partner id without cross-chat leakage), `unreadUpdate`/`messagesRead` update badges with visibility-aware suppression, `messageEdited` patches text/`editedAt` in place, `messageDeleted` removes bubbles everywhere, and `chatsChanged` refetches the list (clearing the open group if it vanished). `useSendMessage` uses the originating chat id for contact-start re-keying, preserves loaded history, and never hijacks the active chat if the user switches mid-upload; `useEditMessage` snapshots and rolls back all message caches on failure. Zustand is now only UI state (`activeChatId`, selected chat, reply target, sound).
- **Conversation model (`backend/src/models/conversation.model.ts`)** — one `Conversation` document covers direct and group threads. Per-user `hidden`, `unreadCount`, and `lastReadAt` maps live on the conversation; `User.pinnedChats` stores per-user pins. Message history is cursor-paginated by `_id` (`$lt` cursor, `limit + 1` lookahead) and sorted by `_id` so ObjectId order doubles as chronological order.
- **Unread reconciliation (`backend/src/utils/conversation.utils.ts`)** — decrementing unread counts on send is race-prone, so deleting a message recounts messages newer than each participant's `lastReadAt` and writes back the exact count.
- **Media pipeline (`backend/src/utils/cloudinary.utils.ts`)** — the API only signs uploads, and each signature binds `folder`, `allowed_formats` (jpg/jpeg/png/webp/gif, enforced by Cloudinary — verified against the live API) and a fresh server-generated random `public_id`. A captured signature can therefore only write into its own dedicated asset slot under the right folder — it cannot overwrite existing assets, pick arbitrary paths or upload other file types — and Cloudinary expires upload signatures after one hour. The client enforces a 5 MB size check before uploading, and bytes go straight from the browser to Cloudinary. Messages, profile pictures and group avatars are validated server-side to be HTTPS Cloudinary URLs from this app's cloud under the expected folder (no tracking pixels or external image hosts). Deleting an asset parses the public ID robustly (tolerating transformation/version segments) and skips non-app URLs such as Google avatars.
- **Configuration (`backend/src/config/env.config.ts`)** — environment variables are parsed with Zod at import time; missing/weak secrets (including production-only `CLIENT_URL` and `ARCJET_KEY`) fail startup with a readable list instead of surfacing as runtime 500s. MongoDB connection retries 3× with backoff before exiting non-zero.
- **Observability & lifecycle (`backend/src/config/logger.config.ts`, `app.ts`, `server.ts`)** — Pino emits JSON logs (silent in tests, overridable with `LOG_LEVEL`) with redaction for `authorization`, `cookie` and `set-cookie`; `pino-http` assigns or echoes `x-request-id` on every response, ignores `/health` and `/ready` access noise, and logs 4xx as warnings and 5xx as errors. `/health` is a dependency-free liveness check; `/ready` returns 503 until Mongoose is connected and pings the database admin command. `SIGTERM`/`SIGINT` close Socket.IO and the HTTP server, disconnect MongoDB, then exit — with a 10-second force-exit guard so deploys never hang. Unhandled rejections and uncaught exceptions are logged as structured errors. The one-off `npm run seed` CLI keeps plain console output for readability.
- **Containers (`backend/Dockerfile`, `docker-compose.yml`)** — the backend image builds in a `node:22-slim` builder (`npm ci` + `npm run build`), then runs in a fresh stage with production dependencies only, a non-root `node` user and a `HEALTHCHECK` that polls `/ready`. Compose runs a health-gated `mongo:7` volume plus the API image overridden to development mode with `SEED_DEMO=true`, so local chats/presence work out of the box.
- **UI resilience & accessibility (`frontend/src/components/shared/ErrorBoundary.tsx`, `frontend/index.html`, `frontend/vite.config.ts`)** — the root is wrapped in an error boundary whose fallback offers a reload instead of a blank screen. Interactive chat/contact rows support Enter/Space, icon-only buttons have `aria-label`s, the message list announces updates via `role="log"`, the delete confirmation dialog and image lightbox use `role="dialog"`/`aria-modal` + Escape dismissal, and the lightbox moves focus to its controls on open and restores the previous focus on close. The PWA manifest gains `id`, `scope`, `lang`, `dir`, `categories` and shortcuts, paired with iOS standalone meta tags, while Workbox keeps precaching the app shell with a navigation fallback.
- **Transactional email (`backend/src/template/email.template.ts`)** — all three emails share one table-based layout with a light lavender canvas, dark brand hero, solid-color fallbacks for Outlook, hidden preheader text, and mobile media queries. Typography uses Plus Jakarta Sans as a progressive web-font enhancement with a deliberate platform fallback stack: Helvetica Neue on Apple devices, Trebuchet MS on Windows (ordered before Helvetica so Windows' Helvetica-to-Arial substitution doesn't win), Helvetica, Roboto on Android, then Arial/sans-serif. Copy is accurate to the product (no video or add-contact promises), expiry is stated once, the password-updated email notes that all active sessions were signed out and links to `/forgot-password`, and placeholder footer links are gone. User-supplied names and URLs are HTML-escaped, and each template has a plain-text alternative sent alongside the HTML through Nodemailer/Resend. Preview locally with `npm run email:preview`; tests cover structure, copy, escaping, links and plain-text output.
- **Demo workspace (`backend/src/scripts/seed.ts`)** - `seedDemoData()` is idempotent: it upserts four `isDemo` accounts, wipes only conversations involving demo users, and rebuilds five conversations (three DMs, two groups, 26 messages) relative to `Date.now()` so date separators still read "Today"/"Yesterday" whenever it runs. `ensureDemoData()` runs on boot when `SEED_DEMO=true` and reseeds if the workspace is missing, damaged, or older than `DEMO_RESET_HOURS` (default 12h). In addition, a demo login reseeds the workspace before issuing tokens whenever no demo user currently has an active socket (single-flight for concurrent first logins), so sequential visitors start from the initial state; while any demo session is online it is left untouched so Demo + Ada/Tobi realtime testing works across browsers. Demo contacts are scoped to other demo accounts in `getContacts`, and `sendMessage` rejects mixed demo/real conversations. The seeded image is re-uploaded to Cloudinary on every reseed, so a visitor deleting it cannot permanently break the demo.

## 📡 API Routes

| Method   | Path                                      | Auth | Description                          |
| -------- | ----------------------------------------- | ---- | ------------------------------------ |
| `GET`    | `/health`                                 | No   | Server-side liveness probe (Render/curl/warm-up scripts — not browser-probed because of EasyPrivacy) |
| `GET`    | `/ready`                                  | No   | Readiness probe — pings MongoDB, 503 when disconnected; used by the SPA cold-start probe and Render health check |
| `POST`   | `/api/auth/signup`                        | No   | Register with email & password        |
| `POST`   | `/api/auth/login`                         | No   | Login with email & password           |
| `POST`   | `/api/auth/google`                        | No   | Exchange Google redirect authorization code for a session |
| `POST`   | `/api/auth/forgot-password`               | No   | Send password-reset email             |
| `POST`   | `/api/auth/reset-password`                | No   | Reset password with token             |
| `POST`   | `/api/auth/refresh`                       | No   | Rotate refresh cookie for a new access token |
| `POST`   | `/api/auth/logout`                        | Yes  | Invalidate session                    |
| `GET`    | `/api/auth/upload-profile-signature`      | Yes  | Cloudinary signed upload params       |
| `PATCH`  | `/api/auth/update-profile`                | Yes  | Update profile picture URL            |
| `GET`    | `/api/user/`                              | Yes  | Get current authenticated user        |
| `GET`    | `/api/messages/contacts`                  | Yes  | Paginated contact list (searchable)   |
| `GET`    | `/api/messages/chats`                     | Yes  | All conversations for current user    |
| `GET`    | `/api/messages/conversations/:id`         | Yes  | Messages by conversation ID (cursor-paginated) |
| `GET`    | `/api/messages/:id`                       | Yes  | Messages by user ID (direct chat)     |
| `POST`   | `/api/messages/:id`                       | Yes  | Send a message                        |
| `PATCH`  | `/api/messages/:messageId`                | Yes  | Edit own message text/caption (sender only) |
| `DELETE` | `/api/messages/:messageId`                | Yes  | Delete a message                      |
| `POST`   | `/api/messages/:id/read`                  | Yes  | Mark conversation as read (accepts conversation or direct partner id) |
| `PATCH`  | `/api/messages/:id/pin`                   | Yes  | Toggle pin on a chat                  |
| `DELETE` | `/api/messages/chats/:id`                 | Yes  | Delete entire direct chat (soft)      |
| `POST`   | `/api/messages/groups`                    | Yes  | Create a group conversation           |
| `PATCH`  | `/api/messages/groups/:id`                | Yes  | Update group name / avatar            |
| `DELETE` | `/api/messages/groups/:id`                | Yes  | Delete group (admin only)             |
| `POST`   | `/api/messages/groups/:id/members`        | Yes  | Add members to group (admin only)     |
| `POST`   | `/api/messages/groups/:id/remove`         | Yes  | Remove a member from group (admin only) |
| `POST`   | `/api/messages/groups/:id/leave`          | Yes  | Leave a group                         |
| `GET`    | `/api/messages/upload-message-signature`  | Yes  | Cloudinary signed params for images   |
| `GET`    | `/api/messages/upload-group-avatar-signature` | Yes | Cloudinary signed params for group avatar |

## 🔌 WebSocket Events

| Event           | Direction       | Description                                      |
| --------------- | --------------- | ------------------------------------------------ |
| `getOnlineUsers`| Server → Client | Unique IDs of online users (emitted when presence changes) |
| `newMessage`    | Server → Client | Broadcast to every participant's sockets (sender tabs get `tempId` echo) |
| `unreadUpdate`  | Server → Client | Authoritative unread count for a conversation (`{ conversationId, count }`) |
| `messagesRead`  | Server → Client | A participant read a conversation (`{ conversationId, userId, lastReadAt }`) |
| `messageEdited` | Server → Client | A message was edited (`{ messageId, conversationId, text, editedAt }`) |
| `messageDeleted`| Server → Client | A message was deleted (`{ messageId, conversationId }`) |
| `chatsChanged`  | Server → Client | Chat list for this user changed — refetch chats (group/member/pin/delete changes) |
| `typing:start`  | Client → Server | User started typing in a conversation (members only, throttled) |
| `typing:stop`   | Client → Server | User stopped typing in a conversation            |
| `typing:update` | Server → Client | Typing state for a conversation participant      |

## 📁 Project Structure

```
threadx/
├── docker-compose.yml   # Local dev: health-gated MongoDB + seeded API image
├── .github/workflows/   # CI: lint · typecheck · tests · build · E2E · Docker
├── backend/             # Express API, Socket.IO server
│   ├── Dockerfile          # Multi-stage, non-root, /ready healthcheck
│   ├── src/
│   │   ├── __tests__/      # Vitest + Supertest + Socket.IO integration suites
│   │   ├── config/         # DB, socket, arcjet, env, logger, cloudinary, resend, mail
│   │   ├── controllers/    # auth, user, message
│   │   ├── middlewares/    # auth, arcjet, origin, socket-auth
│   │   ├── models/         # User, Conversation, Message, tokens, DemoMeta
│   │   ├── routes/         # auth, user, message
│   │   ├── schemas/        # Zod validation schemas
│   │   ├── scripts/        # Demo seeder + E2E server bootstrap
│   │   ├── template/       # Email HTML templates
│   │   ├── test/           # Test env setup, DB helpers, factories
│   │   ├── utils/          # Helpers (token, email, response, conversation)
│   │   ├── app.ts          # Express app, logging, probes (testable, no listener)
│   │   └── server.ts       # DB connect → demo seed → listen → graceful shutdown
│   ├── vitest.config.ts
│   └── eslint.config.js
├── docs/screenshots/    # README captures generated by `npm run screenshots`
└── frontend/            # React + Vite SPA
    ├── e2e/                # Playwright specs (demo, realtime, screenshots)
    ├── playwright.config.ts
    ├── vitest.config.ts
    └── src/
        ├── api/            # Axios API layer (auth, user, message)
        ├── components/     # auth, chat, navigation, routes, shared, ui
        ├── config/         # axios, env, demo constants, route config
        ├── hooks/          # useChatQueries, useRealtimeChat, useDemoLogin, useSound
        ├── pages/          # landing, auth, home, error, loading
        ├── routes/         # Route definitions & guards
        ├── schemas/        # Zod form schemas
        ├── store/          # Zustand stores (auth, slim chat UI, server status)
        ├── test/           # jsdom setup for Vitest
        ├── types/          # TypeScript interfaces
        └── utils/          # Helper functions
```

## 💻 Running Locally

### Prerequisites

- **Node.js 20+** and npm
- **MongoDB** (local or Atlas)
- **Arcjet** key (free tier) — optional in local development (the guard fails open without a key); required in production
- **Cloudinary** account — needed for image uploads and the demo seed image (text-only chats still work without it)
- Optional: **Google OAuth** client ID + client secret (the Google button is hidden without the frontend client ID; the API needs both ID and secret to exchange authorization codes), **Resend** key / Gmail SMTP credentials (password-reset emails)

### 1. Clone the repository

```bash
git clone https://github.com/Pappyjay23/threadx.git
cd threadx
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env   # then fill in the values
npm run dev
```

The API listens on **http://localhost:5001** by default. `GET /health` is a dependency-free liveness check (`{ status: "ok" }`); `GET /ready` also pings MongoDB and returns 503 while the database is disconnected. Logs are structured JSON (set `LOG_LEVEL=debug` for more detail); responses carry an `x-request-id` you can match in the logs. Stopping the process with `Ctrl+C` or `SIGTERM` shuts down Socket.IO, the HTTP server and MongoDB gracefully. In development, transactional email goes through Nodemailer/SMTP; in production it uses Resend.

#### Docker Compose (MongoDB + API)

Prefer containers? From the repository root:

```bash
docker compose up --build
```

This starts a health-gated `mongo:7` container (published on `:27017` — stop any local MongoDB already using that port, or drop the `ports` mapping if you only need the API container to reach it) plus the production-build API image (overridden to development mode for local use) on **http://localhost:5001**, with `SEED_DEMO=true` so the demo workspace is seeded automatically. Optional Cloudinary/Google variables can be exported in your shell (they pass through from the Compose file); override `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` the same way. Run the frontend on your host with `npm run dev` and point `VITE_THREADX_API_URL` at `http://localhost:5001`. Stop with `docker compose down` (add `-v` to reset demo data).

Production build:

```bash
npm run build
npm start
```

### 3. Frontend

Open a second terminal:

```bash
cd frontend
npm install
cp .env.example .env   # then fill in the values
npm run dev
```

```env
# Origin only — no trailing slash and no /api suffix (the app appends /api itself)
VITE_THREADX_API_URL=http://localhost:5001
# Optional — hides the Google button when omitted
VITE_GOOGLE_CLIENT_ID=
```

Open **http://localhost:5173**. The root `/` shows the landing page when signed out and the workspace when signed in.

Production build:

```bash
npm run build
npm run preview
```

### Production deployment notes

- **Render (API):** build command `npm install && npm run build`, start command `npm start`, **Health Check Path `/ready`**. Required environment: `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_URL`, `ARCJET_KEY`, plus `GOOGLE_CLIENT_SECRET` whenever `GOOGLE_CLIENT_ID` is set. For the public demo workspace also set `SEED_DEMO=true` and `DEMO_RESET_HOURS=12`. If startup validation fails, Render keeps the previous deploy serving traffic — check **Events / Logs** for `Invalid environment configuration — ...`.
- **Vercel (SPA):** `VITE_THREADX_API_URL` (origin only, no `/api`) and optional `VITE_GOOGLE_CLIENT_ID`. Vite inlines these at build time, so redeploy after changing them.
- **Google OAuth:** use the same Web OAuth client ID on Vercel (`VITE_GOOGLE_CLIENT_ID`) and Render (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`). In Google Cloud Console → Credentials → the OAuth 2.0 client, add every frontend origin to **Authorized JavaScript origins** (`https://threadx-vp.vercel.app`, plus `http://localhost` and local Vite ports for dev) and add the exact callback URL to **Authorized redirect URIs**:
  - `https://threadx-vp.vercel.app/auth/google/callback`
  - `http://localhost:5173/auth/google/callback` (and any other local port you use)

  Sign-in uses Google's redirect UX, so popup blockers/extensions cannot block it; the callback route verifies the CSRF `state` and the API exchanges the code with the exact same `redirect_uri` derived from the validated request `Origin`.
- **Cold starts:** Free Render instances sleep after 15 minutes idle and wake in ~1 minute. The SPA polls `/ready` (not `/health`) so common content blockers do not intercept the probe.

### 🧪 Demo workspace

Seed (or reset) the public demo workspace at any time:

```bash
cd backend
npm run seed
```

This upserts the four demo accounts and rebuilds their conversations, pinned chat, unread badges, reply chain, and image message. Run it against whatever `MONGODB_URI` is in `backend/.env`.

| Account | Email | Password |
| --- | --- | --- |
| Demo | `demo@threadx.app` | `ThreadxDemo!2026` |
| Ada | `ada@threadx.app` | `ThreadxDemo!2026` |
| Tobi | `tobi@threadx.app` | `ThreadxDemo!2026` |
| Maya | `maya@threadx.app` | `ThreadxDemo!2026` |

**Reset between visits:** when a demo account logs in and no demo user currently has an active socket, the API reseeds the demo workspace before issuing the session tokens. Concurrent demo sessions share the live workspace (so Demo + Ada/Tobi in two browsers still see each other's changes in realtime); when everyone leaves, the next demo login starts fresh.

**Automatic refresh on boot:** set `SEED_DEMO=true` (and optionally `DEMO_RESET_HOURS`, default `12`). On startup the API checks a `DemoMeta` marker and reseeds only when the demo workspace is missing, damaged, or stale. Nothing outside demo accounts is ever touched.

### Monorepo Layout

| Path        | Role                                                        |
| ----------- | ----------------------------------------------------------- |
| `frontend/` | React 19 + Vite 7 SPA (PWA) — deploys to Vercel             |
| `backend/`  | Express 5 API, Socket.IO, MongoDB — Docker-ready for Render |

There is no root-level `package.json`; install and run each package separately.

## 🧪 Testing

Three layers, all wired into [CI](.github/workflows/ci.yml):

| Layer | Stack | Command | What it covers |
| --- | --- | --- | --- |
| **Backend** (74 tests) | Vitest · Supertest · real MongoDB · `socket.io-client` | `cd backend && npm test` | Auth (signup/login/rotation/replay-after-grace family revocation/concurrent refresh/logout/expiry/password reset/session revocation/Google auth-code exchange + origin-derived redirect_uri + ID-token checks), transactional email templates (light-canvas layout, accurate copy, HTML escaping, CTA/fallback links, plain-text alternatives), direct messaging (conversations, unread, read state, partner-id read fallback, message editing permissions/validation, pins, cursor pagination, delete reconciliation including read vs unread and sender isolation, soft-delete resurrection), participant checks on read/pin, input validation (length, reply targets, image URLs, ObjectId formats, regex escaping), contacts + demo isolation, demo login workspace reset (alone vs active demo socket, real-only sockets, reset failure tolerance, concurrent single-flight), group admin lifecycle (including newly added members starting read) + demo guardrails, Cloudinary signature/URL helpers, app 404/malformed JSON handling, `/health` + `x-request-id` echo and `/ready` disconnected state, env parsing, Socket.IO auth/presence/late-joining tab presence snapshot/multi-tab fan-out/sender echo/typing membership + throttling/unread/read receipts/message edit + deletion/chatsChanged broadcasts |
| **Frontend** (73 tests) | Vitest · Testing Library · jsdom | `cd frontend && npm test` | Axios in-memory bearer token + refresh single-flight + `auth:logout` on definitive rejection + no logout on network errors, error helpers, readiness probe state machine (`/ready` JSON validation, slow wake, fail-fast blocked/404/offline, fake timers), Google redirect button + callback (state validation, cancellation, StrictMode single exchange), Open Graph metadata contract (tags, absolute URLs, 1200×630 JPEG under WhatsApp limits), TanStack Query optimistic send/rollback + tempId reconciliation, contact-start re-key history preservation + switch-race isolation, blob URL cleanup, optimistic edit/rollback, mark-as-read partner-id clearing + narrowed error handling, realtime cache reconciliation (edits, deletions, synthetic contact-start new messages, cross-chat isolation, visibility-aware unread suppression, reconnect invalidation), floating-position flip/clamp math, chat matching helpers, ChatBubble overflow markup, inline editing (Enter/Escape, image captions, `(edited)` marker, mobile bottom sheet), chat UI store reply clearing, auth session concurrency (single-flight `checkAuth`, stale checkAuth vs explicit login race, socket owner replacement, logout cleanup on API failure + cache clearing), `ServerStatusNote`, `DemoBanner`, `ErrorBoundary` fallback |
| **E2E** (9 tests) | Playwright (Chromium) | `cd frontend && npm run test:e2e` | One-click demo → seeded workspace, optimistic send, **two-browser real-time delivery** between demo and Ada (including a pre-Ada demo message surviving Ada's login), two-browser unread badge increment/clear on open, mobile viewport bottom action sheet + inline message edit, mobile long-reply layout stays inside the viewport (chat close/cancel reply controls remain visible), delayed prior-session check cannot corrupt demo identity/presence/message alignment, demo workspace resets between visits after everyone leaves, Exit demo flow |

**Backend tests** need a MongoDB instance at `127.0.0.1:27017` (override with `TEST_MONGODB_URI`). They use a disposable `threadx_test` database that is dropped afterwards. The test environment points `NODE_ENV=test`, so Arcjet short-circuits and email sending is a no-op — no third-party credentials are needed:

```bash
docker run -d --name threadx-mongo -p 27017:27017 mongo:7
cd backend && npm test
```

**E2E tests** are self-contained: Playwright's `webServer` config boots the API (`npm run start:e2e`, which force-reseeds the demo workspace in a separate `threadx-e2e` database) and the Vite dev server on `:4321` (override with `E2E_WEB_PORT`), then runs the specs. Just make sure MongoDB is running and install Chromium once:

```bash
cd frontend
npx playwright install chromium   # once
npm run test:e2e
```

**Screenshots:** `cd frontend && npm run screenshots` boots the same seeded stack and writes `docs/screenshots/{landing,login,dashboard,group-chat}.png` for the README.

**Open Graph image:** `cd frontend && npm run og:image` regenerates `frontend/public/og-image.jpg` (1200×630 JPEG, ~94 KiB) from the logo and `docs/screenshots/group-chat.png` using Playwright. The `index.html` metadata points social scrapers at `https://threadx-vp.vercel.app/og-image.jpg` with absolute URLs, dimensions, alt text and Twitter card tags. `npm run check:og` fetches the deployed site as a WhatsApp crawler and verifies every tag, that the image returns `200 image/jpeg` without redirects, matches the declared dimensions, and is under WhatsApp's limits (override with `-- --url <url>` or `OG_CHECK_URL`).

### Link previews (Open Graph)

`index.html` defines absolute production Open Graph/Twitter tags pointing at `https://threadx-vp.vercel.app/og-image.jpg`. `tests/ogMetadata.test.ts` guards the metadata contract in `npm test` / CI (required single-value tags, absolute production URLs, existing 1200×630 JPEG under WhatsApp limits). `og-image.png` is kept online for older cached HTML; `og-image.jpg` is the current card.

When changing the share card:

1. Ship the new image under a **new filename** (for example `og-image-v2.jpg`) and update `index.html`, `scripts/generate-og-image.mjs` and the constants in `tests/ogMetadata.test.ts`. Keep the old files online so already-shared links keep working.
2. Run `npm test` (the Open Graph metadata contract must pass).
3. After deploying, run `npm run check:og` and inspect the Vercel deployment's **Open Graph** tab or Facebook Sharing Debugger.
4. Test on a phone with a URL that has never been shared: WhatsApp and other messaging platforms cache previews per URL, and messages that were already sent never update. A `?v=2` query string can still hit cache when `og:url` is unchanged, so use a fresh path/canonical for verification; existing bare-URL previews refresh once the platform's cache expires.

**Email previews:** `cd backend && npm run email:preview` renders the welcome, password-reset and password-updated templates with sample data into `backend/email-previews/` (`.html` + `.txt`, gitignored) for local visual review. Set `PREVIEW_CLIENT_URL` to preview a different origin.

**CI (`.github/workflows/ci.yml`):** on pushes to `main`/`revamp/**` and on every pull request, GitHub Actions runs four jobs — backend (lint → typecheck → 74 tests with a MongoDB service container → build), frontend (lint → typecheck → 73 tests → production build), E2E (Playwright with a MongoDB service container, uploading the report on failure), and a backend Docker image build.

## 🗺 Roadmap

ThreadX now covers the full portfolio revamp. Planned follow-ups:

- **Account hardening** — email verification before password login (closes the remaining Google-linking pre-hijack window) and breach-checked password hints.
- **Performance** — message-list virtualization for very long conversations, runtime PWA caching for remote assets, and broader keyboard/screen-reader testing (e.g. automated axe checks).

## Credits ✍

Implementation by [Pappyjay23](https://github.com/Pappyjay23). Licensed under the [MIT License](LICENSE).
