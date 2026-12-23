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

**Why does the first load pause?** The API runs on Render's free tier, which sleeps after ~15 minutes of inactivity; waking it can take up to a minute or two. ThreadX handles that cold start explicitly: the page renders instantly, a background `/health` probe warms the API while you read, an inline note explains the wait, and every button stays usable — no blank spinners. Demo data is a shared public sandbox that resets automatically via `SEED_DEMO` (see [Demo workspace](#-demo-workspace)). Demo accounts only ever see other demo accounts.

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
    Store[Zustand stores]
    Ready[API readiness probe<br/>/health · waking → ready]
    Axios[Axios + refresh interceptor]
    SocketClient[Socket.IO client]
    SW[Service worker<br/>app-shell precache]
  end

  subgraph API["API — Express 5 + Socket.IO (Render)"]
    REST[REST routes<br/>/api/auth · /api/user · /api/messages]
    SIO[Socket.IO gateway<br/>presence · typing · new messages]
    Guard[Auth · origin validator · Arcjet]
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
- [Zustand](https://zustand-demo.pmnd.rs/) – global state for auth, chat, and the API readiness probe.
- [Axios](https://axios-http.com/) – HTTP client with `Authorization` headers, a single-flight refresh interceptor, and request timeouts.
- [Socket.IO Client](https://socket.io/) – real-time bidirectional messaging.
- [Zod](https://zod.dev/) – client-side form validation.
- [Emoji Picker React](https://github.com/ealush/emoji-picker-react) – in-chat emoji selection.
- [React Markdown](https://github.com/remarkjs/react-markdown) – render markdown-formatted messages (safe by default, no raw HTML).
- [Sonner](https://sonner.emilkowal.ski/) – toast notifications.
- [React Icons](https://react-icons.github.io/react-icons/) – icon set.
- [Google OAuth (`@react-oauth/google`)](https://github.com/MomenSherif/react-oauth) – optional one-tap Google sign-in.
- **PWA** – installable, with Workbox app-shell precaching via `vite-plugin-pwa`.

### Backend

- [Node.js](https://nodejs.org/) – runtime.
- [Express 5](https://expressjs.com/) – REST API (`/api/auth`, `/api/user`, `/api/messages`).
- [TypeScript](https://www.typescriptlang.org/) – strict mode, typed controllers and models.
- [Socket.IO](https://socket.io/) – real-time event server (online presence, typing indicators, message fan-out).
- [MongoDB](https://www.mongodb.com/) + [Mongoose](https://mongoosejs.com/) – users, conversations, messages, refresh tokens, password-reset tokens.
- [JWT](https://jwt.io/) – short-lived access tokens; rotating refresh tokens stored as SHA-256 hashes with a TTL index.
- [bcrypt](https://github.com/kelektiv/node.bcrypt.js) – password hashing.
- [Zod](https://zod.dev/) – request body validation on auth flows.
- [Arcjet](https://arcjet.com/) – shield, bot detection, and sliding-window rate limiting (`@arcjet/node`).
- [Cloudinary](https://cloudinary.com/) – signed direct uploads for profile pictures, group avatars, and message images.
- [Google Auth Library](https://github.com/googleapis/google-auth-library-nodejs) – Google sign-in.
- [Nodemailer](https://nodemailer.com/) + [Resend](https://resend.com/) – transactional email (SMTP in development, Resend in production).
- [cookie-parser](https://github.com/expressjs/cookie-parser) & [cors](https://github.com/expressjs/cors) – cookies and CORS for the SPA.

## ✨ Key Features

- **One-click public demo** – a pre-seeded workspace (`demo@threadx.app` + three persona accounts) with a self-healing seed that refreshes on boot when stale, plus guardrails that keep demo and real accounts apart.
- **Free-tier cold-start aware UX** – background `/health` probe (`waking → ready | unreachable`), pages render immediately while the API wakes, buttons show *"Waking the demo server…"*, and a retryable inline note explains the wait.
- **Authentication** – email/password sign-up and login, plus Google sign-in when configured. Short-lived access tokens, refresh tokens rotated on every use, hashed in MongoDB, and delivered as an `httpOnly` cookie.
- **Forgot / Reset Password** – email-based reset with time-limited, hashed tokens.
- **Session resilience** – the Axios interceptor calls `/auth/refresh` on 401, single-flights concurrent refreshes, and retries the original request; transient network failures keep auth state instead of logging the user out.
- **Direct Messaging** – one-on-one conversations with cursor-paginated history (30 messages per page).
- **Group Chats** – named groups with a custom avatar; the admin can add/remove members or delete the group, and members can leave.
- **Message Replies** – reply to any message with a linked preview; click to scroll to the original.
- **Image Sharing** – send images in chat through signed direct Cloudinary uploads.
- **Optimistic UI** – messages appear immediately with a temporary ID, swap to the server document on confirmation, and roll back with an error toast on failure.
- **Unread Counts & Mark as Read** – per-conversation unread badges backed by `unreadCount` / `lastReadAt` maps; unread counts are reconciled across all participants when a message is deleted.
- **Pin Chats** – pin conversations to the top of the chat list (per user).
- **Real-time Typing Indicators** – live "…is typing" state broadcast to conversation participants.
- **Online Presence** – connected user IDs pushed to all clients over WebSocket.
- **Delete Messages** – senders can delete their own messages; image assets are removed from Cloudinary first.
- **Chat Deletion (soft-delete)** – deleting a direct chat sets a per-user `hidden` flag; the conversation reappears automatically when a new message arrives. Group deletion (admin only) is a hard delete that purges messages and Cloudinary assets.
- **Profile Management** – upload a profile picture via signed Cloudinary upload.
- **Sound Notifications** – toggleable in-app sound on incoming messages.
- **PWA** – installable with an app-shell precache and navigation fallback via `vite-plugin-pwa` / Workbox.
- **Security** – Arcjet shield, bot detection, and per-IP sliding-window rate limiting on auth routes (10 req/min) and general API routes (100 req/min); production origin validation on mutating requests.

## 🧠 Engineering Notes

- **API readiness / cold-start UX (`frontend/src/store/useServerStatus.ts`)** — the API may be asleep on Render's free tier. A probe polls `GET /health` (7s per-attempt timeout, 2s interval, 120s overall cap) and exposes `unknown → waking → ready | unreachable`. `App` starts the probe and `checkAuth` on mount, but public routes render immediately — the session check waits on the probe instead of blocking the UI. Auth actions await the same probe, so a click while the server is waking simply joins the in-flight probe. `ServerStatusNote` stays hidden during the first 1.5s so warm loads never flash a "waking" message, then shows an elapsed timer or a Retry button. `axiosInstance` has a 30s timeout and distinguishes normalized network/timeout errors from HTTP errors (both raw `AxiosError`s and normalized rejections are handled).
- **Auth & token rotation (`backend/src/controllers/auth.controller.ts`)** — access JWTs (15m default) and refresh JWTs (7d default) use separate secrets. Each refresh token is stored as a SHA-256 hash with a TTL index (`expireAfterSeconds: 0`). `POST /auth/refresh` verifies the JWT and stored session, deletes the old token, and issues a fresh pair in an httpOnly cookie (`Secure` + `SameSite=None` in production, `Strict` in development). Mutating requests in production must carry an allowed `Origin`/`Referer` (`originValidator`).
- **Real-time layer (`backend/src/config/socket.config.ts`)** — Socket.IO authenticates every handshake with the access JWT (cookie first, handshake `auth.token` fallback for tunneled connections). Online presence is pushed as `getOnlineUsers`; `newMessage` is emitted to each other participant; typing events are scoped to a conversation and broadcast as `typing:update`.
- **Optimistic UI & rollback (`frontend/src/store/useChatStore.ts`)** — `sendMessage` appends a `temp-<timestamp>` message, uploads an image (if any) directly to Cloudinary with a server-signed payload, posts the message, then swaps the temp entry for the server document. On failure the temp message is removed and a toast is shown; `deleteMessage` and `togglePin` snapshot state for rollback.
- **Conversation model (`backend/src/models/conversation.model.ts`)** — one `Conversation` document covers direct and group threads. Per-user `hidden`, `unreadCount`, and `lastReadAt` maps live on the conversation; `User.pinnedChats` stores per-user pins. Message history is cursor-paginated by `_id` (`$lt` cursor, `limit + 1` lookahead) and sorted by `_id` so ObjectId order doubles as chronological order.
- **Unread reconciliation (`backend/src/utils/conversation.utils.ts`)** — decrementing unread counts on send is race-prone, so deleting a message recounts messages newer than each participant's `lastReadAt` and writes back the exact count.
- **Media pipeline** — the API only signs uploads (`timestamp` + `folder`), while bytes go straight from the browser to Cloudinary. Deleting a message or group derives the Cloudinary public ID from the stored URL and removes the asset before deleting the document.
- **Demo workspace (`backend/src/scripts/seed.ts`)** — `seedDemoData()` is idempotent: it upserts four `isDemo` accounts, wipes only conversations involving demo users, and rebuilds five conversations (three DMs, two groups, 26 messages) relative to `Date.now()` so date separators still read "Today"/"Yesterday" whenever it runs. `ensureDemoData()` runs on boot when `SEED_DEMO=true` and reseeds if the workspace is missing, damaged, or older than `DEMO_RESET_HOURS` (default 12h). Demo contacts are scoped to other demo accounts in `getContacts`, and `sendMessage` rejects mixed demo/real conversations. The seeded image is re-uploaded to Cloudinary on every reseed, so a visitor deleting it cannot permanently break the demo.

## 📡 API Routes

| Method   | Path                                      | Auth | Description                          |
| -------- | ----------------------------------------- | ---- | ------------------------------------ |
| `GET`    | `/health`                                 | No   | Liveness/readiness probe (used by the cold-start warm-up) |
| `POST`   | `/api/auth/signup`                        | No   | Register with email & password        |
| `POST`   | `/api/auth/login`                         | No   | Login with email & password           |
| `POST`   | `/api/auth/google`                        | No   | Login / register via Google OAuth     |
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
| `DELETE` | `/api/messages/:messageId`                | Yes  | Delete a message                      |
| `POST`   | `/api/messages/:id/read`                  | Yes  | Mark conversation as read             |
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
| `getOnlineUsers`| Server → Client | Array of currently online user IDs               |
| `newMessage`    | Server → Client | Broadcast new message to conversation recipients |
| `typing:start`  | Client → Server | User started typing in a conversation            |
| `typing:stop`   | Client → Server | User stopped typing in a conversation            |
| `typing:update` | Server → Client | Typing state for a conversation participant      |

> Read receipts (`messagesRead`), unread push updates, and deletion broadcasts are planned for the real-time overhaul — see [Roadmap](#-roadmap).

## 📁 Project Structure

```
threadx/
├── .github/workflows/   # CI: lint · typecheck · tests · build · E2E · Docker
├── backend/             # Express API, Socket.IO server
│   ├── src/
│   │   ├── __tests__/      # Vitest + Supertest + Socket.IO integration suites
│   │   ├── config/         # DB, socket, arcjet, env, cloudinary, mail
│   │   ├── controllers/    # auth, user, message
│   │   ├── middlewares/    # auth, arcjet, origin, socket-auth
│   │   ├── models/         # User, Conversation, Message, tokens, DemoMeta
│   │   ├── routes/         # auth, user, message
│   │   ├── schemas/        # Zod validation schemas
│   │   ├── scripts/        # Demo seeder + E2E server bootstrap
│   │   ├── template/       # Email HTML templates
│   │   ├── test/           # Test env setup, DB helpers, factories
│   │   ├── utils/          # Helpers (token, email, response, conversation)
│   │   ├── app.ts          # Express app wiring (testable, no listener)
│   │   └── server.ts       # DB connect → optional demo seed → listen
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
        ├── hooks/          # useDemoLogin, useSound
        ├── pages/          # landing, auth, home, error, loading
        ├── routes/         # Route definitions & guards
        ├── schemas/        # Zod form schemas
        ├── store/          # Zustand stores (auth, chat, server status)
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
- Optional: **Google OAuth** client ID (Google button is hidden without it), **Resend** key / Gmail SMTP credentials (password-reset emails)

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

The API listens on **http://localhost:5001** by default (`GET /health` returns `{ status: "ok" }`). In development, transactional email goes through Nodemailer/SMTP; in production it uses Resend.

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
| **Backend** (29 tests) | Vitest · Supertest · real MongoDB · `socket.io-client` | `cd backend && npm test` | Auth (signup/login/rotation/replay/logout/expiry/password reset), direct messaging (conversations, unread, read state, pins, cursor pagination, delete reconciliation, soft-delete resurrection), contacts + demo isolation, group admin lifecycle, Socket.IO auth/presence/typing/live delivery, origin + reset-link helpers |
| **Frontend** (20 tests) | Vitest · Testing Library · jsdom | `cd frontend && npm test` | Axios refresh single-flight + `auth:logout` on definitive rejection + no logout on network errors, error helpers, readiness probe state machine (fake timers), optimistic send/pin rollback, history-load race protection, `ServerStatusNote`, `DemoBanner` |
| **E2E** (4 tests) | Playwright (Chromium) | `cd frontend && npm run test:e2e` | One-click demo → seeded workspace, optimistic send, **two-browser real-time delivery** between demo and Ada, Exit demo flow |

**Backend tests** need a MongoDB instance at `127.0.0.1:27017` (override with `TEST_MONGODB_URI`). They use a disposable `threadx_test` database that is dropped afterwards. The test environment points `NODE_ENV=test`, so Arcjet short-circuits and email sending is a no-op — no third-party credentials are needed:

```bash
docker run -d --name threadx-mongo -p 27017:27017 mongo:7
cd backend && npm test
```

**E2E tests** are self-contained: Playwright's `webServer` config boots the API (`npm run start:e2e`, which force-reseeds the demo workspace in a separate `threadx-e2e` database) and the Vite dev server on `:4173`, then runs the specs. Just make sure MongoDB is running and install Chromium once:

```bash
cd frontend
npx playwright install chromium   # once
npm run test:e2e
```

**Screenshots:** `cd frontend && npm run screenshots` boots the same seeded stack and writes `docs/screenshots/{landing,login,dashboard,group-chat}.png` for the README.

**CI (`.github/workflows/ci.yml`):** on pushes to `main`/`revamp/**` and on every pull request, GitHub Actions runs four jobs — backend (lint → typecheck → 29 tests with a MongoDB service container → build), frontend (lint → typecheck → 20 tests → production build), E2E (Playwright with a MongoDB service container, uploading the report on failure), and a backend Docker image build.

## 🗺 Roadmap

This repository is being actively hardened on the `revamp/portfolio` branch:

- **Security hardening** — Zod validation on every route, participant checks on read/pin endpoints, generic forgot-password responses, session revocation on password reset, Google ID-token verification, access token moved to memory, Cloudinary upload constraints, startup env validation.
- **Real-time overhaul** — multi-tab/multi-device socket presence, room-based broadcasts, socket re-auth, read receipts and deletion/group broadcasts.
- **Frontend state** — TanStack Query for server-state caching and optimistic mutations; Zustand reserved for UI/socket state.
- **Operations** — structured logging, `/ready` probe, graceful shutdown, docker-compose for local development.

## Credits ✍

Implementation by [Pappyjay23](https://github.com/Pappyjay23). Licensed under the [MIT License](LICENSE).
