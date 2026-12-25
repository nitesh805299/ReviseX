# ReviseX — No-Code Visual Website Review & Editing Platform

**Live Demo:** [https://nitesh-revisex.vercel.app](https://nitesh-revisex.vercel.app)  
**Repository:** [https://github.com/nitesh805299/ReviseX](https://github.com/nitesh805299/ReviseX)  
**Author:** Nitesh ([nitesh805299](https://github.com/nitesh805299))

ReviseX is a full-stack, no-code visual website editing and review platform. It lets non-technical website owners, designers, and clients open any public website (and even post-login pages via Live Interactive Browser mode) inside an isolated Chromium browser, visually propose text, image, layout, and styling edits, browse multiple pages, compare **Original vs Edited** views side-by-side, save revisions, and share a read-only review link with developers — **without ever touching the live production website**.

---

## Table of Contents

- [1. Problem Statement & Purpose](#1-problem-statement--purpose)
- [2. Product Requirements Document (PRD)](#2-product-requirements-document-prd)
- [3. Key Features](#3-key-features)
- [4. System Architecture](#4-system-architecture)
- [5. Tech Stack](#5-tech-stack)
- [6. Project Structure](#6-project-structure)
- [7. Data Models](#7-data-models)
- [8. API Reference](#8-api-reference)
- [9. How to Use ReviseX](#9-how-to-use-revisex)
- [10. How to Build & Run Locally](#10-how-to-build--run-locally)
- [11. Environment Variables](#11-environment-variables)
- [12. Deployment Guide](#12-deployment-guide)
- [13. Security & Compatibility Design](#13-security--compatibility-design)
- [14. Performance & Payload Engineering](#14-performance--payload-engineering)
- [15. Running Tests](#15-running-tests)
- [16. Author](#16-author)

---

## 1. Problem Statement & Purpose

Requesting website changes today is messy: clients take screenshots, paste text inside WhatsApp/email threads, or try to describe layout tweaks verbally. Developers then spend extra cycles guessing exact elements, colors, spacing, and copy changes.

**ReviseX solves this by turning any website into a collaborative visual review canvas:**
- Paste a URL → ReviseX renders it inside an isolated Playwright/Chromium worker.
- Click any heading, paragraph, button, image, or container → edit it visually with zero coding.
- Every modification is saved as a structured **change patch** with a DOM element fingerprint (not a live site mutation).
- Send one **read-only share link** to your developer showing both the visual preview (Original vs Proposed) and an exact diff list of every change.

---

## 2. Product Requirements Document (PRD)

### 2.1 Goals
- Enable non-technical users to visually inspect and suggest edits on real multi-page websites.
- Keep original target websites completely untouched and read-only.
- Support both public sites and authenticated/interactive pages through a Live Login & Capture flow.
- Preserve every proposed edit accurately across reloads, revisions, and responsive viewports.
- Produce developer-friendly, read-only shareable review links with zero login friction.
- Stay strictly within serverless platform limits (including Vercel's 4.5 MB response payload limit) even on heavy, media-rich websites.

### 2.2 Non-Goals
- Never modify, inject code into, or deploy directly to a user's live production server.
- Never bypass CAPTCHAs, Cloudflare challenges, anti-bot walls, or HTTP 401/403 authentication controls.
- Never allow arbitrary script execution from target websites inside the editor canvas.

### 2.3 Target Users
- **Business Owners & Clients** who want to request clear website updates without knowing HTML/CSS.
- **Freelancers & Agencies** collecting visual client feedback and approvals.
- **Developers** who want structured element-level diffs (original vs proposed value, tag, selector fingerprint, page URL) instead of vague screenshots.

### 2.4 Functional Requirements
| ID | Requirement | Status |
|---|---|---|
| FR-1 | Secure user auth with email MX/domain validation, 6-digit OTP email verification, Google Sign-In, and password reset | Implemented |
| FR-2 | Create, search, filter, rename, and delete website review projects | Implemented |
| FR-3 | Load any safe public HTTP/HTTPS URL inside an isolated Chromium browser session | Implemented |
| FR-4 | Multi-page navigation via discovered same-domain/subdomain links, visited pages list, direct URL input, Back/Reload controls, and preview link clicks | Implemented |
| FR-5 | Visual DOM editor inside a sandboxed iframe: select elements, inline text edit, style/typography/color/layout/visibility inspector, resize handle, element reordering | Implemented |
| FR-6 | Image replacement via URL or uploaded project asset library (PNG, JPG, WebP, GIF up to 5 MB) | Implemented |
| FR-7 | Live Interactive Browser mode (click, scroll, type, press keys, back, reload) to sign in or interact before capturing the page into the DOM editor | Implemented |
| FR-8 | Original vs Edited comparison toggle in both Editor and Share Preview | Implemented |
| FR-9 | Full Undo/Redo stack (`Ctrl+Z` / `Ctrl+Y`), autosave, and named Revisions with one-click restore | Implemented |
| FR-10 | Unlimited-open read-only share links (SHA-256 hashed tokens, optional expiration/password, revocation) | Implemented |
| FR-11 | Responsive viewport switching: Desktop (`1440×900`), Tablet (`768×1024`), Mobile (`390×844`) | Implemented |
| FR-12 | Element fingerprint verification during patch replay to flag unresolved edits if target DOM changes | Implemented |

### 2.5 Non-Functional Requirements
- **Security:** Strict SSRF protection across URL validation, DNS lookups, redirects, and browser subresource requests; sandboxed iframe with script/handler stripping; JWT auth, bcrypt hashing, Helmet CSP, and rate limiting.
- **Performance:** Lightweight API payloads (`snapshotHtml` without duplicate external CSS or heavy unused `elements` maps; paginated/metadata-only project page lists).
- **Resilience:** Non-blocking navigation error banner (failed subpages never wipe the active canvas), cached snapshot fallback for previously visited pages, and automatic worker session rehydration (`callWithRehydrate`).

---

## 3. Key Features

- **Visual Click-to-Edit Canvas:** Click any element to inspect or modify; double-click text elements for direct inline editing; drag the corner handle to resize.
- **Full Design & Content Inspector:** Edit text, image source/alt text, colors (text, background, border), typography (font size, weight, family, line height, letter spacing, alignment), dimensions, padding, margin, display, flex properties, visibility, and sibling order.
- **Multi-Page Browsing:** Automatically extracts and prioritizes navigation links from `<header>`, `<nav>`, and `[role="navigation"]` across the site (including same-domain subdomains like `www.wikipedia.org` → `en.wikipedia.org`), filters out hash-only/duplicate/asset links, and supports seamless Back/Reload navigation.
- **Live Login Mode:** Stream live Chromium frames over Socket.IO/HTTP, click/type/scroll inside the real browser to authenticate or pass interactive states, and press **Capture & Edit This Page** to turn that exact page into an editable DOM snapshot.
- **Original vs Edited Comparison:** Instantly toggle between the untouched original website and the version with proposed edits applied.
- **Revisions & Undo/Redo:** Local Undo/Redo history with autosave plus server-side immutable Revision snapshots you can restore anytime.
- **Developer Share Links:** Generate a read-only link (`/share/:token`) displaying a clear `"PROPOSED CHANGES — NOT LIVE ON ORIGINAL WEBSITE"` banner, Original vs Proposed toggle, multi-page switching, responsive viewports, and an interactive diff sidebar that locates each edited element on click.
- **Authentication & Verification:** Supports email/password signup with deliverable-domain/MX checks and 6-digit OTP email verification (Resend or SMTP), Google Sign-In, profile editing, and password reset.

---

## 4. System Architecture

ReviseX uses a **3-service architecture** orchestrated seamlessly on both **Vercel Services** (`vercel.json`) and **Docker Compose** (`docker-compose.yml`):

```mermaid
flowchart LR
    U["User Browser"] --> FE["Frontend (React 19 + Vite + Tailwind + Zustand)"]
    FE -->|"REST API + JWT"| BE["Backend API (Node.js + Express + Mongoose)"]
    FE <-->|"Socket.IO (Live Stream & Sync)"| BE
    BE -->|"HTTP / BullMQ (Internal Secret)"| WK["Browser Worker (Playwright + Chromium)"]
    WK -->|"SSRF-Guarded Fetch & Render"| EXT["Target Public Website"]
    BE --> DB[("MongoDB")]
    BE -.->|"Optional Queue"| RD[("Redis")]
    BE -.->|"Optional Assets (Fallback: /uploads)"| S3[("S3-Compatible Storage")]
    FE -->|"Sandboxed srcDoc iframe + postMessage"| CV["Visual Editor Runtime"]
```

### How a Website Edit Flow Works

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Backend
    participant Worker as Playwright Worker
    participant DB as MongoDB

    User->>Frontend: Paste URL & open project
    Frontend->>Backend: POST /api/browser/sessions
    Backend->>Backend: Validate URL (SSRF / DNS check)
    Backend->>Worker: POST /sessions (includeElements: false)
    Worker->>Worker: Render page, check anti-bot/CAPTCHA, extract sanitized HTML + layers + navLinks
    Worker-->>Backend: snapshotHtml, layers, navLinks, thumbnail
    Backend->>DB: Save Page metadata/snapshot & BrowserSession
    Backend-->>Frontend: Lightweight response (no duplicate fields)
    Frontend->>Frontend: Inject editorRuntime.js into sandboxed iframe
    User->>Frontend: Click element & edit text/style/image
    Frontend->>Backend: Autosave POST /api/projects/:id/changes
    Backend->>DB: Persist Change patches + elementFingerprint
    Backend->>Worker: POST /sessions/:id/replay (verify & update thumbnail)
    User->>Frontend: Generate Share Link
    Frontend->>Backend: POST /api/projects/:id/shares
    Backend->>DB: Store SHA-256 tokenHash (read-only)
```

---

## 5. Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** (`frontend/`) | React 19, Vite 7, Tailwind CSS 3, Zustand 5, React Router 7, Axios, Lucide React, Socket.IO Client |
| **Backend** (`backend/`) | Node.js (ESM), Express 4, MongoDB + Mongoose 8, JWT (`jsonwebtoken`), `bcryptjs`, Zod, Helmet, CORS, Express Rate Limit, Socket.IO 4, Multer, Nodemailer, Google Auth Library, AWS SDK S3 Client, BullMQ + IORedis |
| **Browser Worker** (`worker/`) | Node.js (ESM), Express 4, Playwright 1.50 + Chromium, `ipaddr.js`, Zod, BullMQ + IORedis |
| **Shared Engine** (`shared/`) | Viewport presets, allowed CSS property allowlist, and element fingerprint matching engine (`patchEngine.js`) |
| **Testing** | Vitest 3, Supertest 7, `mongodb-memory-server`, Playwright E2E UI Tests |
| **Deployment** | Vercel Services (`vercel.json` — Vite frontend, Node serverless backend, containerized Playwright worker) & Docker Compose |

---

## 6. Project Structure

```text
ReviseX/
├── frontend/                         # React 19 + Vite web application
│   ├── public/                       # favicon.svg, robots.txt, sitemap.xml
│   ├── index.html                    # SEO metadata, Open Graph, JSON-LD
│   └── src/
│       ├── App.jsx                   # Client routes
│       ├── components/
│       │   ├── dashboard/            # CreateProjectModal, ProjectCard
│       │   ├── editor/               # TopToolbar, LeftSidebar, PreviewCanvas,
│       │   │                         # RightInspector, ChangeHistoryPanel, ShareModal
│       │   ├── GoogleSignInButton.jsx
│       │   ├── Logo.jsx
│       │   └── ProtectedRoute.jsx
│       ├── lib/
│       │   ├── api.js                # Axios client + JWT interceptor
│       │   ├── editorRuntime.js      # Injected sandboxed iframe visual editor engine
│       │   └── socket.js             # Socket.IO connection helper
│       ├── pages/                    # Landing, Login, Register, VerifyEmail,
│       │                             # ForgotPassword, Dashboard, Profile, Editor, SharePreview
│       └── store/                    # authStore.js, editorStore.js (Zustand)
│
├── backend/                          # Express REST API + Socket.IO server
│   ├── Dockerfile
│   ├── src/
│   │   ├── app.js                    # Express app, Helmet CSP, CORS, routes
│   │   ├── server.js                 # Local/Docker entrypoint with Socket.IO
│   │   ├── vercel.js                 # Vercel serverless entrypoint
│   │   ├── config/                   # db.js (Mongo/MongoMemoryServer), env.js (Zod)
│   │   ├── middleware/               # auth, ownership, rateLimit, validate, errorHandler
│   │   ├── models/                   # User, Project, Page, BrowserSession,
│   │   │                             # Change, Revision, Share, Asset
│   │   ├── routes/                   # auth, project, browser, change, revision,
│   │   │                             # share, asset, docs
│   │   ├── services/                 # browserClient, emailService, socketService,
│   │   │                             # ssrfService, storageService
│   │   └── shared/patchEngine.js     # Backend copy of shared patch engine
│   └── tests/
│       ├── api.test.js               # Backend + Worker integration tests
│       └── e2e-ui.test.js            # Full browser E2E UI workflow tests
│
├── worker/                           # Isolated Playwright/Chromium rendering service
│   ├── Dockerfile                    # Docker Compose image
│   ├── Dockerfile.vercel             # Vercel container service image
│   ├── src/
│   │   ├── index.js                  # Worker HTTP API + shared secret auth
│   │   ├── browserManager.js         # Chromium lifecycle, TTL sessions, remote actions
│   │   ├── domExtractor.js           # Anti-bot check, snapshot sanitization, CSS/image
│   │   │                             # normalization, layer tree & smart navLinks extraction
│   │   ├── patchReplayer.js          # Fingerprint-verified patch replay inside Playwright
│   │   ├── queueConsumer.js          # Optional BullMQ consumer
│   │   ├── ssrfGuard.js              # Strict protocol/IP/DNS rebinding guard
│   │   └── shared/patchEngine.js     # Worker copy of shared patch engine
│   └── tests/
│       └── worker.test.js            # SSRF + rendering + live login tests
│
├── shared/
│   └── patchEngine.js                # Canonical viewport presets & fingerprint matcher
├── scripts/
│   └── dev.mjs                       # Starts worker + backend + frontend concurrently
├── docker-compose.yml                # Self-hosted multi-container stack
├── vercel.json                       # Unified Vercel Services deployment config
├── .env.example                      # Environment variable template
└── package.json                      # Root scripts
```

---

## 7. Data Models

| Model | Purpose | Key Fields |
|---|---|---|
| **User** | Authenticated accounts | `name`, `email`, `passwordHash`, `emailVerified`, `authProvider`, `googleId`, OTP/reset hashes |
| **Project** | Website review workspace | `ownerId`, `name`, `originalUrl`, `status` (`active` / `in_review` / `archived`), `thumbnail`, `changesCount`, `activeRevisionNumber` |
| **Page** | Captured page per project | `projectId`, `originalUrl`, `title`, `viewport`, `snapshotHtml`, `layers`, `navLinks`, optional `elements` |
| **BrowserSession** | Active Playwright session | `projectId`, `ownerId`, `workerSessionId`, `currentUrl`, `viewport`, `sessionStatus`, `expiresAt` |
| **Change** | Individual proposed edit patch | `projectId`, `pageId`, `pageUrl`, `elementId`, `elementFingerprint`, `type` (`text`/`image`/`style`/`layout`/`visibility`/`move`), `originalValue`, `proposedValue`, `unresolved` |
| **Revision** | Immutable snapshot of changes | `projectId`, `revisionNumber`, `label`, `changes[]`, `createdBy` |
| **Share** | Read-only shareable link | `projectId`, `tokenHash` (SHA-256), `permission` (`read-only`), optional `passwordHash` & `expiresAt`, `revokedAt`, `accessCount` |
| **Asset** | Uploaded replacement images | `projectId`, `filename`, `mimeType`, `size`, `url`, storage key |

---

## 8. API Reference

All routes are prefixed with `/api`. Machine-readable endpoint summary is also live at `GET /api/docs`.

### Authentication (`/api/auth`)
- `GET /api/auth/config` — Public auth config (e.g., Google Sign-In enabled)
- `POST /api/auth/register` — Register account (MX/domain validation + 6-digit OTP)
- `POST /api/auth/verify-email` — Verify email with OTP code or link token
- `POST /api/auth/resend-verification` — Resend verification OTP
- `POST /api/auth/login` — Email/password login (issues JWT)
- `POST /api/auth/google` — Verify Google ID token and sign in / register
- `POST /api/auth/logout` — Clear session
- `GET /api/auth/me` & `PATCH /api/auth/me` — Read / update profile
- `POST /api/auth/forgot-password` & `POST /api/auth/reset-password` — Password reset flow

### Projects & Pages (`/api/projects`)
- `POST /api/projects` — Create project (SSRF-validated URL)
- `GET /api/projects` — List projects (supports `?search=` & `?status=`)
- `GET /api/projects/:id` — Get project details with lightweight page metadata, changes, and revisions
- `GET /api/projects/:id/pages/:pageId` — Fetch a single page's cached snapshot on demand
- `PATCH /api/projects/:id` — Rename or update status/thumbnail
- `DELETE /api/projects/:id` — Cascade-delete project and all related records

### Isolated Browser Sessions (`/api/browser`)
- `POST /api/browser/sessions` — Launch Playwright session & capture initial page
- `GET /api/browser/sessions/:id` — Check session status
- `POST /api/browser/sessions/:id/navigate` — Navigate to another URL & extract snapshot
- `POST /api/browser/sessions/:id/capture` — Capture current live page into the visual DOM editor
- `POST /api/browser/sessions/:id/viewport` — Resize viewport (`desktop` / `tablet` / `mobile`)
- `POST /api/browser/sessions/:id/replay` — Replay saved patches inside Chromium & flag unresolved edits
- `GET /api/browser/sessions/:id/frame` — Capture live JPEG frame
- `POST /api/browser/sessions/:id/action` — Send interactive action (`click`, `scroll`, `type`, `press`, `back`, `reload`)
- `DELETE /api/browser/sessions/:id` — Close browser session

### Changes, Revisions, Shares & Assets
- `POST /api/projects/:id/changes` / `GET /api/projects/:id/changes` / `PATCH /api/changes/:changeId` / `DELETE /api/changes/:changeId`
- `POST /api/projects/:id/revisions` / `GET /api/projects/:id/revisions` / `POST /api/projects/:id/revisions/:revisionId/restore`
- `POST /api/projects/:id/shares` / `GET /api/projects/:id/shares` / `GET /api/shares/:token` / `DELETE /api/shares/:shareId`
- `POST /api/assets/upload` / `GET /api/projects/:id/assets` / `DELETE /api/assets/:assetId`

---

## 9. How to Use ReviseX

1. **Sign Up / Log In:** Open [https://nitesh-revisex.vercel.app](https://nitesh-revisex.vercel.app), create an account (verify your 6-digit email OTP), or continue with Google Sign-In.
2. **Create a Project:** On the Dashboard, paste any public website URL (e.g., `https://networkbinary.com`, `https://www.hotstar.com`, `https://www.wikipedia.org`) and click **Start Editing**.
3. **Navigate Across Pages:**
   - Open the **Pages** tab on the left sidebar to click any discovered link or paste a custom subpage URL.
   - Switch to **Preview** mode to click links directly inside the website.
   - Use the **Back** and **Reload** buttons in the canvas bar anytime.
4. **Edit Visually:**
   - Switch to **Edit Mode**, click any element, and adjust text, colors, fonts, spacing, alignment, visibility, or position in the right-hand **Design & Content** panel.
   - Double-click text for direct inline editing.
   - Select any `<img>` to replace it via URL or upload a new image in the **Assets** tab.
5. **Log In to Protected Pages (Optional):** Click **Live Login** in the top bar to interact with the live Chromium stream (click inputs, type credentials, press Enter), then click **Capture & Edit This Page** to visually edit the logged-in screen.
6. **Compare & Save:** Toggle **Original** vs **Edited** in the top toolbar to verify before/after changes, use **Undo/Redo** as needed, and save named checkpoints inside **Changes → Revisions**.
7. **Share with Developers:** Click **Share → Generate Share Link** and send the URL to anyone. They can open it unlimited times (read-only, no login required), compare Original vs Proposed, switch between captured pages, and click any diff item to jump right to that element.

---

## 10. How to Build & Run Locally

### Prerequisites
- **Node.js** `>= 20` (LTS recommended)
- **npm** `>= 9`
- **Chromium** (installed automatically via Playwright)
- *(Optional)* **MongoDB** URI — in `development` mode, ReviseX automatically falls back to a local `MongoMemoryServer` persisted under `backend/.revisex-mongo-data` if `MONGO_URI` is not set.

### Step-by-Step Setup

```bash
# 1. Clone the repository
git clone https://github.com/nitesh805299/ReviseX.git
cd ReviseX

# 2. Configure environment variables
cp .env.example backend/.env
cp .env.example worker/.env

# 3. Install dependencies for all three services
npm --prefix worker install
npm --prefix backend install
npm --prefix frontend install

# 4. Install Playwright Chromium binary (needed for the worker)
npx --prefix worker playwright install chromium

# 5. Start Worker (4001), Backend (4000), and Frontend (5173) together
npm run dev
```

Or start each service in its own terminal:

```bash
npm run dev:worker     # http://localhost:4001
npm run dev:backend    # http://localhost:4000
npm run dev:frontend   # http://localhost:5173
```

Open **`http://localhost:5173`** in your browser.

---

## 11. Environment Variables

See [`.env.example`](.env.example) for the complete template:

| Variable | Service | Description |
|---|---|---|
| `MONGO_URI` | Backend | MongoDB connection string (required in production; optional in dev) |
| `JWT_SECRET` | Backend | Secret key for signing JWTs (min 16 chars, required in production) |
| `FRONTEND_URL` | Backend | Primary frontend origin (used in share links and CORS) |
| `CORS_ORIGINS` | Backend | Comma-separated allowed CORS origins |
| `WORKER_URL` | Backend | Base URL of the Playwright worker (auto-bound by Vercel Services) |
| `WORKER_SHARED_SECRET` | Backend + Worker | Internal header secret (`x-worker-secret`) securing worker calls |
| `WORKER_MAX_SESSIONS` | Worker | Max concurrent Chromium contexts (default: `8`) |
| `WORKER_SESSION_TTL_MS` | Worker | Idle session expiry in ms (default: `1200000` / 20 min) |
| `WORKER_NAV_TIMEOUT_MS` | Worker | Navigation timeout in ms (default: `25000`) |
| `REDIS_URL` / `USE_BULLMQ` | Backend + Worker | Optional Redis-backed job queue for browser session creation |
| `S3_*` | Backend | Optional S3-compatible object storage (falls back to local `/uploads`) |
| `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` | Backend + Frontend | Optional Google Sign-In OAuth client ID |
| `RESEND_API_KEY` or `SMTP_*` + `EMAIL_FROM` | Backend | Email delivery for OTP verification & password resets |

---

## 12. Deployment Guide

### Option A: Vercel Services (Production Setup)
The repository includes [`vercel.json`](vercel.json) configured for unified multi-service deployment on Vercel:
- **`frontend`** — Vite SPA built from `frontend/` → `dist/`
- **`backend`** — Node serverless API (`backend/src/vercel.js`) bound to `worker` via `WORKER_URL`
- **`worker`** — Containerized Playwright/Chromium service (`worker/Dockerfile.vercel`)

Set `MONGO_URI`, `JWT_SECRET`, `FRONTEND_URL`, `CORS_ORIGINS`, `WORKER_SHARED_SECRET`, and optional email/Google/S3 variables in **Vercel Project Settings → Environment Variables**, then push to `main`.

### Option B: Docker Compose (Self-Hosted)
```bash
export JWT_SECRET="your-strong-random-secret-at-least-32-chars"
export WORKER_SHARED_SECRET="your-worker-shared-secret"
export FRONTEND_URL="https://yourdomain.com"

docker compose up --build -d
```
`docker-compose.yml` isolates MongoDB and Redis on an internal Docker network while giving only the worker/backend controlled egress.

---

## 13. Security & Compatibility Design

- **SSRF Protection:** Both `backend/src/services/ssrfService.js` and `worker/src/ssrfGuard.js` block non-HTTP(S) protocols, embedded credentials, loopback/private/link-local/cloud-metadata IP ranges, internal suffixes (`.local`, `.internal`, `.localhost`), and DNS rebinding attacks. Every subresource request and redirect inside Chromium is re-validated.
- **Sandboxed Canvas:** All `<script>`, `<noscript>`, refresh/CSP meta tags, and inline `on*` / `javascript:` handlers are stripped before rendering inside a sandboxed iframe (`sandbox="allow-same-origin allow-scripts"`).
- **Respects Site Security Controls:** `detectCompatibilityIssues` detects CAPTCHAs, Cloudflare challenges, and HTTP 401/403 responses and shows a clear notice instead of attempting any bypass.
- **Auth & Share Hardening:** Passwords hashed with `bcryptjs`, share tokens stored strictly as SHA-256 hashes, mutation attempts against share endpoints return `403`, and rate limiters protect API and auth routes.

---

## 14. Performance & Payload Engineering

To handle large modern websites reliably within serverless response limits (Vercel's **4.5 MB** hard cap):
- API calls omit the heavy per-element computed-style `elements` map (`includeElements: false` by default, opt-in for worker/API unit tests).
- `browser.routes.js` returns lightweight page metadata without duplicating `snapshotHtml` or `layers` inside both `page` and top-level fields.
- `GET /api/projects/:id` returns metadata-only page lists, while `GET /api/projects/:id/pages/:pageId` loads cached snapshots on demand.
- `domExtractor.js` keeps external `<link rel="stylesheet">` URLs instead of duplicating megabytes of CSS inline, only inlining empty CSS-in-JS `<style>` sheets, and resolves `srcset`, `poster`, and lazy `data-src` attributes.

**Verified Payload Reductions:**
| Website / Page | Before | After |
|---|---|---|
| JioHotstar Sports (`/in/sports`) | ~13.8 MB | **752.8 KB** |
| JioHotstar Home (`/in/home`) | ~9.5 MB | **618.9 KB** |
| Network Binary Home | ~8.4 MB | **662.7 KB** |
| Wikipedia Home `navLinks` | 1 (`#` anchor) | **50 real cross-subdomain links** |

---

## 15. Running Tests

```bash
# Worker tests (SSRF guard, rendering, patch replay, live login)
npm run test:worker

# Build frontend (required before E2E UI tests)
npm run build:frontend

# Backend API integration tests + Playwright E2E UI tests
npm run test:backend
```

---

## 16. Author

Built and maintained by **Nitesh**  
- GitHub: [@nitesh805299](https://github.com/nitesh805299)  
- Live App: [https://nitesh-revisex.vercel.app](https://nitesh-revisex.vercel.app)  
- Repo: [https://github.com/nitesh805299/ReviseX](https://github.com/nitesh805299/ReviseX)
