# SGH Auto Publisher — AI Powered Educational Notice Automation Platform

**Organization:** Study Group Hub ([https://www.studygrouphub.in](https://www.studygrouphub.in))

SGH Auto Publisher is a production-ready, full-stack WhatsApp Channel automation platform built for educational communities (BTEUP, AKTU, Internships, Scholarships, Admissions, and General Updates). It monitors permitted WhatsApp source channels, prevents duplicate notices across channels, generates student-friendly Hindi/Hinglish/English notices using **Google Gemini AI**, and enforces a **mandatory Admin Approval Gate** at both the REST API and publishing worker layers before publishing to destination WhatsApp Channels.

---

## Core Architecture & Safety Guarantees

1. **Mandatory Admin Approval Gate (Hard Invariant):**
   - Every detected or manually submitted message enters `Pending Approval` after AI processing.
   - **No message can be published without an active, valid `Approval` record** created by an authorized `super_admin` or channel-assigned `admin`.
   - Moderators can review, edit captions, save drafts, and submit drafts for approval, but are strictly blocked (`403 Forbidden`) from approving, rejecting, scheduling, or publishing.
   - Editing an already-approved or scheduled message **automatically invalidates** previous approvals, increments `contentVersion`, recalculates `contentHash`, and requires fresh admin approval.
   - Publishing workers re-verify the `Approval` record, content hash, destination channel, idempotency key, and Emergency Publishing Stop flag before sending.

2. **Verified WhatsApp Channel Integration & Safe Manual Fallback:**
   - Verified directly against `whatsapp-web.js@1.34.8` (`client.getChannels()`, `client.getChannelByInviteCode()`, `channel.fetchMessages()`, `channel.sendMessage()`, and `channel.isReadOnly`).
   - **Important Platform Limitation:** Official WhatsApp Business API support for WhatsApp Channels is limited; `whatsapp-web.js` connects via WhatsApp Web (Puppeteer) using `LocalAuth` session persistence and bounded reconnect retries (no anti-ban evasion or rate-limit bypasses).
   - **Safe Manual Publishing Fallback:** If the connected WhatsApp account is read-only (`isReadOnly === true`), disconnected, or if WhatsApp Web updates temporarily affect automated channel delivery, the Approval Workbench provides one-click **Copy Approved Caption**, **Download Media**, a direct link to the destination channel, and **Mark Published (Manual Fallback)** with full audit logging.

3. **Multi-Signal Duplicate Detection:**
   - Exact `sourceMessageId` matching
   - SHA-256 normalized text hashing (same-channel & cross-channel)
   - 64-bit Difference Hash (`dHash`) perceptual image hashing via `sharp` (resilient to WhatsApp resizing/recompression)
   - Official circular/notice reference number matching (`BTEUP/...`, `AKTU/...`, `Ref. No. ...`, `Patrank ...`)
   - Token + bigram caption similarity detection across channels
   - Blocked duplicates cannot progress into the approval/publish queue until explicitly reviewed by an Admin.

4. **Gemini AI Multimodal Processing & Prompt-Injection Defense:**
   - Uses the official `@google/genai` SDK (`gemini-2.5-flash` / `gemini-2.5-pro`) with strict JSON Schema structured outputs (`title`, `category`, `generatedCaption`, `importantDates`, `deadlines`, `sourceLinks`, `suggestedDestination`, `requiresReview`, `warnings`).
   - Analyzes text messages, image notices, and PDF documents (extracting PDF text + passing inline PDF/image bytes to Gemini).
   - Wraps all third-party channel text inside `<UNTRUSTED_SOURCE_NOTICE>` delimiters and flags detected prompt-injection patterns with `requiresReview: true`.

---

## Project Structure

```text
sgh-auto-publisher/
├── poc/
│   └── whatsapp-channel-poc.js    # Phase 1 standalone WhatsApp Channel POC
├── server/
│   ├── src/
│   │   ├── config/                # env, MongoDB, Redis, Cloudinary/local storage
│   │   ├── models/                # All 12 Mongoose schemas (User, Message, Approval, etc.)
│   │   ├── middleware/            # JWT auth, RBAC, Zod validation, rate limits, error handler
│   │   ├── services/              # whatsappAdapter, channelMonitor, duplicateService,
│   │   │                          # geminiService, approvalService, publishingService, queueService
│   │   ├── controllers/           # REST controllers
│   │   ├── routes/                # Validated RBAC Express router + /api/health
│   │   ├── sockets/               # Authenticated Socket.IO real-time server
│   │   ├── utils/                 # Pino logger, dHash perceptual hashing, prompt sanitizer
│   │   ├── index.js               # Main API + Socket.IO + optional embedded worker
│   │   └── worker.js              # Dedicated BullMQ worker & Cron process
│   └── tests/                     # Vitest unit & integration test suites
├── client/
│   └── src/
│       ├── context/               # AuthContext, ThemeContext (dark/light), SocketContext
│       ├── components/            # Collapsible Layout, MessageReviewModal, StatusBadge, etc.
│       └── pages/                 # All 17 Admin Dashboard pages
├── nginx/
│   └── sgh-auto-publisher.conf    # Production Nginx reverse proxy + WebSocket config
├── Dockerfile                     # Multi-stage production container (React + Node + Chromium)
├── docker-compose.yml             # App + Worker + Redis + optional MongoDB
├── ecosystem.config.cjs           # PM2 production process configuration
└── .env.example                   # Complete environment variable reference
```

---

## Default Seeded Destination Channels

On first start (or via `npm run seed`), the platform seeds:
- **BTEUP Study Group Hub:** `https://whatsapp.com/channel/0029VaeJ0RR9cDDh5Tef6H3a`
- **AKTU Study Group Hub:** `https://whatsapp.com/channel/0029Vb8Q7MR9mrGkkZi0Vl07`

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+ (tested on Node 22 / 26)
- MongoDB Atlas URI (or local MongoDB 7+)
- Redis 7+ (optional in dev; falls back cleanly to in-process execution when `REDIS_ENABLED=false`)
- Google Gemini API key ([Google AI Studio](https://aistudio.google.com/))

### 2. Install Dependencies
```bash
npm run install:all
```

### 3. Configure Environment
```bash
cp .env.example .env
```
Edit `.env` and set strong random values for `JWT_SECRET`, `ENCRYPTION_KEY` (64 hex chars), `MONGODB_URI`, `GEMINI_API_KEY`, and `INITIAL_ADMIN_PASSWORD`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 4. Phase 1 — Verify WhatsApp Channel POC
Inspect verified library capabilities without opening a browser:
```bash
node poc/whatsapp-channel-poc.js --inspect-only
```
Authenticate via QR code and list your WhatsApp Channels:
```bash
node poc/whatsapp-channel-poc.js --list
```
Read latest messages from a permitted source channel:
```bash
node poc/whatsapp-channel-poc.js --read 0029VaeJ0RR9cDDh5Tef6H3a --limit 5
```
Verify publishing permission (and optionally send a guarded test post):
```bash
node poc/whatsapp-channel-poc.js --publish 0029VaeJ0RR9cDDh5Tef6H3a
node poc/whatsapp-channel-poc.js --publish 0029VaeJ0RR9cDDh5Tef6H3a --confirm-publish --message "Test post"
```

### 5. Run Backend & Frontend
```bash
# Terminal 1 — Backend API, Socket.IO & Cron/Worker
npm run dev:server

# Terminal 2 — React + Vite Dashboard (http://localhost:5173)
npm run dev:client
```
Sign in with `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` from `.env`, then immediately change your password in **System Settings**.

---

## Running Unit & Integration Tests

```bash
npm test
```
The Vitest suite spins up an isolated in-memory MongoDB instance and verifies:
- Unapproved (`Detected`, `Pending Approval`, `Draft`, `Rejected`, `Duplicate`) messages **cannot** be published via REST API or directly via the publishing service.
- Moderators are blocked from approving, rejecting, scheduling, or publishing.
- Editing an approved message invalidates prior approvals and forces re-approval.
- Direct database content tampering after approval is detected and blocked (`APPROVAL_CONTENT_MISMATCH`).
- Emergency Publishing Stop immediately halts all publishing (`423`).
- Idempotency prevents double publishing; uncertain publish failures require manual review before retry.
- Multi-signal duplicate detection (source ID, SHA-256, cross-channel, official notice number, 64-bit dHash perceptual image hashing, caption similarity).
- Prompt-injection detection, untrusted framing, AES-256-GCM encryption, and API key non-leakage.

---

## Production Deployment on a Linux VPS

### Option A: Docker Compose (Recommended)
1. Copy `.env.example` to `.env` and fill production secrets (`MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, `GEMINI_API_KEY`, `CLIENT_URL`).
2. Start the production stack:
   ```bash
   docker compose up -d --build
   ```
3. Verify health:
   ```bash
   curl http://127.0.0.1:5000/api/health
   ```
4. Configure Nginx using [`nginx/sgh-auto-publisher.conf`](nginx/sgh-auto-publisher.conf) and enable TLS via Certbot:
   ```bash
   sudo cp nginx/sgh-auto-publisher.conf /etc/nginx/sites-available/sgh-auto-publisher.conf
   sudo ln -s /etc/nginx/sites-available/sgh-auto-publisher.conf /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d publisher.studygrouphub.in
   ```

### Option B: PM2 on Ubuntu/Debian VPS
1. Install Node.js 22+, Chromium (`sudo apt install -y chromium-browser`), Redis, and PM2 (`npm i -g pm2`).
2. Set `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser` in `.env`.
3. Install and build:
   ```bash
   npm run install:all
   npm run build:client
   npm run seed
   ```
4. Start with PM2 (keep `sgh-auto-publisher-api` at 1 instance to preserve `LocalAuth` session lock integrity):
   ```bash
   pm2 start ecosystem.config.cjs --only sgh-auto-publisher-api
   pm2 save
   pm2 startup
   ```

---

## Backup & Recovery

1. **MongoDB Atlas / Local MongoDB:**
   - Enable Atlas Continuous Backups or schedule daily `mongodump`:
     ```bash
     mongodump --uri="$MONGODB_URI" --archive=/backups/sgh-$(date +%F).gz --gzip
     ```
   - Restore:
     ```bash
     mongorestore --uri="$MONGODB_URI" --archive=/backups/sgh-YYYY-MM-DD.gz --gzip
     ```
2. **WhatsApp Session Persistence:**
   - Stored in `WHATSAPP_DATA_PATH` (or Docker volume `sgh_wwebjs_auth`). Keep permissions `chmod 700` and never commit to Git. If lost, simply re-authenticate via QR code on the **WhatsApp Connection** page.
3. **Encryption Master Key (`ENCRYPTION_KEY`):**
   - Back up `ENCRYPTION_KEY` in a secure secrets manager (AWS Secrets Manager / Vault / 1Password). Losing it prevents decrypting stored Gemini API keys in `AISettings` (which can be re-entered by a Super Admin).
4. **Media Uploads:**
   - Configure Cloudinary (`CLOUDINARY_*`) in production for redundant off-host media storage, or include `server/uploads` / `sgh_uploads` volume in daily backups.
#   S G H - D A S H B O A R D  
 