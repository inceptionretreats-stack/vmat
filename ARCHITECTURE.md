# Production Architecture — AI-Powered Virtual Meeting Attendance Tracker (Google Meet)

## Context

The goal is a production-grade architecture for a SaaS + internal tool that automatically tracks attendance in Google Meet sessions using face detection and recognition, scaling from a pilot to enterprise 100–500-participant meetings. This document is a blueprint a dev team can execute.

Three foundational decisions drive everything below:

1. **Video capture = headless meeting bot.** A server-side bot joins each meeting as a real participant and captures the gallery video grid. This is necessary because **Google Meet exposes no public API for raw per-participant video streams** — the bot is the only self-hosted, legitimate way to get pixels for face recognition.
2. **AI hosting = CPU-only (pilot).** Designed GPU-ready so scaling to 500 participants is a config/infra change, not a redesign.

### The one hard truth that shapes the whole system
Google Meet does **not** give you isolated participant video. The headless bot sees a single composited **gallery grid** (the same pixels a human sees). So the pipeline must: capture the grid → segment it into participant tiles → detect/recognize a face per tile → map each tile to a Google Meet display name (read from the DOM) → fuse face identity + name into an attendance event. This "grid segmentation + name binding" step is the part the SRS omits and the part most likely to be underestimated. It is called out explicitly in the AI pipeline section.

---

## 1. High-Level System Architecture (Microservices)

```
                         ┌───────────────────────────┐
   React Dashboard ◄────►│   API Gateway / BFF        │◄──── Socket.IO (live metrics)
   (Vercel)              │   (Node/Express, JWT, RBAC)│
                         └─────┬───────────────┬──────┘
                               │ REST          │ events (RabbitMQ/SQS)
        ┌──────────────┬───────┴───────┬───────┴──────────┬───────────────┐
        ▼              ▼               ▼                  ▼               ▼
 ┌────────────┐ ┌─────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────────┐
 │ Auth &     │ │ Org/Meeting │ │ Attendance   │ │ Analytics &  │ │ Reporting  │
 │ Identity   │ │ Service     │ │ Engine       │ │ Realtime     │ │ Service    │
 │ (Node)     │ │ (Node)      │ │ (Node)       │ │ (Node)       │ │ (Node)     │
 └─────┬──────┘ └──────┬──────┘ └──────▲───────┘ └──────▲───────┘ └─────┬──────┘
       │               │               │                │               │
       └───────────────┴───────┬───────┴────────────────┴───────────────┘
                                ▼
                       ┌──────────────────┐        ┌──────────────────────┐
                       │ MongoDB Atlas    │        │ Meeting Bot Service  │
                       │ + Redis (cache/  │◄──────►│ (Node + headless     │
                       │   pub-sub/queue) │        │  Chromium / Puppeteer)│
                       └──────────────────┘        └──────────┬───────────┘
                                                              │ frames + roster (gRPC/HTTP)
                                                              ▼
                                                   ┌──────────────────────┐
                                                   │ AI / CV Service       │
                                                   │ (Python, FastAPI)     │
                                                   │ detect→align→embed→   │
                                                   │ recognize             │
                                                   └──────────┬───────────┘
                                                              ▼
                                                   ┌──────────────────────┐
                                                   │ Vector store for      │
                                                   │ embeddings (Mongo     │
                                                   │ Atlas Vector / Qdrant)│
                                                   └──────────────────────┘
```

**Service responsibilities**

| Service | Tech | Responsibility |
|---|---|---|
| API Gateway / BFF | Node, Express | AuthN/Z, request routing, rate limiting, WebSocket fan-out |
| Auth & Identity | Node, Passport, JWT | Email/password, Google OAuth, MFA (TOTP), password reset, RBAC |
| Org/Meeting Service | Node | Orgs, users, meeting CRUD, scheduling, roster (expected attendees) |
| Meeting Bot Service | Node + Puppeteer (headless Chromium) | Joins Meet, captures gallery grid frames, scrapes participant names/join-leave from DOM, streams to AI service |
| AI / CV Service | Python, FastAPI, OpenCV | Face detection, alignment, embedding, recognition, quality/liveness checks |
| Attendance Engine | Node | Consumes recognition + presence events, applies attendance rules, computes duration/status |
| Analytics & Realtime | Node, Socket.IO, Redis | Live dashboard metrics, historical aggregations |
| Reporting | Node, worker | PDF/Excel/CSV generation, async jobs |

Communication: synchronous **gRPC/HTTP** for bot→AI (low-latency frames), asynchronous **message queue** (RabbitMQ or AWS SQS) for recognition→attendance→analytics events, **Redis pub/sub** for live dashboard pushing.

---

## 2. Database Schema (MongoDB Atlas)

Multi-tenant via `organizationId` on every collection + Atlas database-per-tier option later. Face embeddings stored encrypted at rest.

```js
// organizations
{ _id, name, domain, subscriptionTier, settings: {
    attendancePolicy: { minPresenceMinutes: 5, lateThresholdMinutes: 10, recognitionThreshold: 0.85 }
  }, createdAt }

// users
{ _id, organizationId, name, email, passwordHash, department, designation,
  role: "super_admin"|"org_admin"|"host"|"employee",
  googleId, mfa: { enabled, secret(encrypted) },
  faceProfile: { enrolled: Bool, imageCount, qualityScore, enrolledAt },
  createdAt, lastLoginAt }

// face_embeddings   (separated from users; encrypted; vector-indexed)
{ _id, userId, organizationId,
  embedding: [Number x512],        // ArcFace 512-d, AES-256 encrypted blob + plaintext index copy in vector store
  angle: "front"|"left"|"right"|"up"|"down",
  model: "arcface-r100", quality, createdAt }

// meetings
{ _id, organizationId, hostId, meetingName, meetingLink, meetingCode,
  scheduledStart, scheduledEnd, actualStart, actualEnd,
  status: "scheduled"|"live"|"ended",
  botStatus: "idle"|"joining"|"recording"|"left"|"failed",
  expectedAttendees: [userId],     // roster for participant verification
  config: { /* overrides org policy */ } }

// attendance   (one doc per user per meeting)
{ _id, meetingId, organizationId, userId, displayNameSeen,
  status: "present"|"absent"|"late"|"left_early",
  firstSeen, lastSeen, totalDurationSec,
  sessions: [ { joinTime, leaveTime, durationSec } ],   // handles rejoins
  recognitionConfidenceAvg, nameVerified: Bool, anomalies: [String] }

// recognition_events  (raw, time-series; TTL/archival)
{ _id, meetingId, userId|null, displayNameSeen, tileIndex,
  confidence, faceDetected: Bool, timestamp }

// reports
{ _id, organizationId, meetingId, type:"pdf"|"excel"|"csv",
  status:"pending"|"ready"|"failed", fileUrl(S3), generatedBy, createdAt }

// audit_logs   (security/compliance)
{ _id, organizationId, actorId, action, target, ip, timestamp }
```

**Indexes:** `users{organizationId,email}` (unique), `attendance{meetingId,userId}` (unique), `recognition_events{meetingId,timestamp}` (+ TTL), `meetings{organizationId,status}`. **Vector index** on embeddings (Atlas Vector Search or Qdrant) for k-NN identity match.

---

## 3. API Design (REST + WebSocket)

REST base `/api/v1`, JWT bearer, RBAC-guarded. Representative endpoints:

```
Auth:        POST /auth/register · /auth/login · /auth/google · /auth/refresh
             POST /auth/mfa/setup · /auth/mfa/verify · /auth/password/reset
Enrollment:  POST /users/me/face/enroll  (multipart, 5+ images)
             GET  /users/me/face/status   · DELETE /users/me/face
Orgs/Users:  CRUD /orgs · /orgs/:id/users · POST /orgs/:id/users/import (bulk)
Meetings:    CRUD /meetings · POST /meetings/:id/roster
             POST /meetings/:id/bot/start · /bot/stop   (host triggers bot)
Attendance:  GET  /meetings/:id/attendance · GET /users/:id/attendance/history
Analytics:   GET  /analytics/live/:meetingId · /analytics/historical?range=...
Reports:     POST /meetings/:id/reports {type} · GET /reports/:id (poll/download)
Internal:    (bot→AI) POST /recognize  · (AI→engine via queue) recognition.event
```

**WebSocket (Socket.IO)** rooms per meeting: `attendance:update`, `participant:joined`, `participant:left`, `metrics:tick`, `anomaly:detected`.

---

## 4. AI / CV Pipeline

```
Gallery grid frame (from bot, ~1–2 fps)
      │
      ▼  [1] Tile segmentation — divide Meet grid into participant cells
      │        (Meet layout is deterministic; compute cell rects from grid size,
      │         OR detect tile borders. Each cell ≈ one participant.)
      ▼  [2] Face detection per tile — RetinaFace (or YOLOv8-face); >95% target
      ▼  [3] Quality gate — blur/size/pose check; skip bad crops
      ▼  [4] Alignment — 5-point landmark align to 112×112
      ▼  [5] Embedding — ArcFace (r100) → 512-d vector
      ▼  [6] Match — cosine k-NN vs org's enrolled embeddings; threshold ≥0.85
      ▼  [7] Name binding — OCR/DOM display-name for tile → verify vs matched identity
      ▼  Emit recognition_event {userId, displayNameSeen, confidence, nameVerified}
```

**Enrollment pipeline:** capture 5 angles → per-image quality (blur Laplacian, face size, single-face) → duplicate check (cosine vs existing org embeddings) → store 5 embeddings + averaged centroid.

**CPU-only reality (pilot) & GPU path:** With ONNX Runtime on CPU, expect ~5–15 faces/sec/worker. For a 30-person internal meeting at 1 frame/3s that is comfortable. For 100–500 participants at <2s latency you will **not** meet target on CPU — the design keeps the AI service stateless and horizontally scalable, with model files swappable to TensorRT/GPU. **Recommendation:** ship pilot on CPU (≤50 faces), document the GPU cutover (EC2 g4dn / ECS GPU task) as the scale milestone. This trade-off is flagged, not hidden.

**Optimizations:** recognize each identity once then **track** (lightweight IoU tracker) between full-recognition frames; sample at 1 frame/2–3s not full video; cache per-meeting embedding subset in Redis; batch tiles per inference call.

---

## 5. Google Meet Integration Strategy (Headless Bot)

- **Join:** Bot service launches headless Chromium (Puppeteer/Playwright) with a dedicated Google Workspace service account, navigates to `meetingLink`, auto-admits (host pre-approves the bot account or org-internal auto-join).
- **Capture:** Grab the gallery `<video>`/canvas region via screen/tab capture at 1–2 fps; push frames to AI service.
- **Roster scraping:** Read the participant panel DOM for display names + join/leave to drive presence and name verification. This is the ground-truth participant list (Module 8).
- **Lifecycle:** Host triggers `bot/start`; bot reports `botStatus`; on meeting end (or host `bot/stop`) it leaves and finalizes.
- **Risks & mitigations:** Meet DOM/layout changes → isolate selectors in a versioned adapter module + monitoring; bot admission → use internal Workspace accounts with auto-admit policy; ToS → document that this is for first-party/consented org use, show on-screen "recording/attendance bot" notice for compliance.

> Fallback option documented for resilience: **Google Meet REST API / Workspace Events** for authoritative join/leave metadata to cross-check the bot's scraped roster (improves reliability even though it has no video).

---

## 6. Cloud Infrastructure

| Layer | Choice |
|---|---|
| Frontend | React on **Vercel** |
| Node services | **AWS ECS Fargate** (containers), behind ALB |
| Meeting Bot | **ECS/EC2** (needs headed-ish Chromium + bandwidth); 1 bot task per live meeting, autoscaled |
| AI Service | **ECS CPU tasks** (pilot) → **EC2 g4dn / ECS GPU** (scale) |
| DB | **MongoDB Atlas** (+ Vector Search) |
| Cache/Queue | **Redis (ElastiCache)** + **RabbitMQ/SQS** |
| Object storage | **AWS S3** (enrollment images, reports) — encrypted, signed URLs |
| Secrets | AWS Secrets Manager / SSM |
| CI/CD | GitHub Actions → ECR → ECS; Vercel for FE |
| Observability | CloudWatch + OpenTelemetry; Sentry |

Scaling model: stateless services scale on CPU/queue depth; **one bot container per meeting**; AI workers scale on frame-queue depth.

---

## 7. Security Architecture

- **Transport:** HTTPS/TLS everywhere; WSS for sockets.
- **AuthN:** JWT (short-lived access + refresh), Google OAuth, TOTP MFA.
- **AuthZ:** RBAC (super_admin / org_admin / host / employee), tenant isolation enforced at query layer (`organizationId` guard middleware).
- **Biometric data:** face embeddings AES-256 encrypted at rest, stored separately from PII, never returned via API; raw enrollment images in S3 with SSE + lifecycle deletion; **consent + retention policy** per org (GDPR/biometric-law compliance, e.g. BIPA-style).
- **Network:** services in private subnets, DB not publicly exposed, least-privilege IAM, security groups.
- **App:** input validation, rate limiting, audit logs, secrets in Secrets Manager.

---

## 8. UI Wireframes (key screens)

```
LOGIN                          FACE ENROLLMENT
┌──────────────────┐           ┌───────────────────────────┐
│   [Logo]         │           │  Enroll your face         │
│  Email  [______] │           │ ┌───────┐  Front  ✔       │
│  Pass   [______] │           │ │ live  │  Left   ✔       │
│  [ Login ]       │           │ │ camera│  Right  ●capture│
│  [G] Sign in w/  │           │ └───────┘  Up     ○       │
│      Google      │           │  Quality: Good            │
└──────────────────┘           │  [ Capture ] [ Finish ]   │
                               └───────────────────────────┘

LIVE MEETING DASHBOARD
┌───────────────────────────────────────────────────────────┐
│ Meeting: Q3 All-Hands         ● LIVE  Duration 00:42:17     │
│ ┌──────────┬──────────┬──────────┬──────────┐              │
│ │Total 128 │Active 119│Present % │Late 6    │  Early-left 3│
│ │          │          │   93%    │          │              │
│ └──────────┴──────────┴──────────┴──────────┘              │
│ Live roster                          [ Bar | Pie | Heatmap]│
│ ✔ John Smith    Present  10:01  84m   ████████████         │
│ ⚠ Jane Doe      Late     10:14  ...   ██████               │
│ ✖ A. Khan       Absent   —      —                          │
│ [ Export PDF ] [ Excel ] [ CSV ]   [ Stop Bot ]            │
└───────────────────────────────────────────────────────────┘

HISTORICAL ANALYTICS                ADMIN — USERS/ORG
┌────────────────────────────┐      ┌────────────────────────────┐
│ Range [Daily|Weekly|Month] │      │ Employees   [+ Add] [Import]│
│  Line: attendance trend    │      │ Name  Dept  Enrolled Role   │
│  Bar:  by department       │      │ ...   ...   ✔        admin  │
│  Heatmap: presence by hour │      │ Attendance Policy [edit]    │
└────────────────────────────┘      └────────────────────────────┘
```

---

## 9. Folder Structure (monorepo)

```
attendance-tracker/
├─ apps/
│  ├─ web/                    # React + Tailwind + Chart.js + Socket.IO client
│  ├─ api-gateway/            # Express BFF, JWT, RBAC, socket fan-out
│  ├─ auth-service/
│  ├─ meeting-service/        # orgs, meetings, roster
│  ├─ attendance-engine/
│  ├─ analytics-service/
│  ├─ reporting-service/
│  └─ meeting-bot/            # Puppeteer headless Chromium capture + DOM scrape
├─ services/
│  └─ ai-cv-service/          # Python FastAPI: detect/align/embed/recognize
│     ├─ models/  pipeline/  api/  requirements.txt
├─ packages/
│  ├─ shared-types/           # TS DTOs/schemas shared across Node apps
│  ├─ db/                     # Mongo models, migrations, indexes
│  └─ auth-lib/               # JWT/RBAC middleware
├─ infra/                     # Terraform (ECS, ALB, Redis, S3, IAM), Dockerfiles
├─ .github/workflows/         # CI/CD
└─ docker-compose.yml         # local dev (mongo, redis, rabbit, services)
```

---

## 10. Development Roadmap (aligned to SRS phases)

- **Phase 1 — MVP (core AI loop):** auth + MFA, face enrollment, AI detect/recognize (CPU), attendance engine rules, basic React dashboard. *Validated against webcam, not yet Meet.*
- **Phase 2 — Meet integration & reporting:** headless bot join + grid capture + DOM roster, name verification, duration/rejoin tracking, PDF/Excel/CSV reports, live Socket.IO dashboard.
- **Phase 3 — Multi-tenant SaaS:** org management, subscription/billing, per-tenant isolation hardening, GPU cutover for 100–500 scale.
- **Phase 4 — Integrity/anti-cheat:** photo-spoof/liveness, mobile-screen detection, multiple-face & camera-off events, engagement insights.

---

## 11. Implementation Plan (Phase 1 build order)

1. Scaffold monorepo + docker-compose (Mongo, Redis, RabbitMQ) + shared-types/db packages.
2. Auth service: register/login/OAuth/MFA/reset + JWT/RBAC middleware in api-gateway.
3. AI-CV service skeleton (FastAPI): `/detect`, `/embed`, `/recognize` with RetinaFace + ArcFace via ONNX Runtime (CPU).
4. Face enrollment flow end-to-end (web capture → quality/dup checks → store embeddings + S3 images).
5. Recognition loop against a webcam test harness → recognition_events → Attendance Engine (5-min rule, statuses).
6. React dashboard: live roster + metrics via Socket.IO.
7. Then Phase 2: meeting-bot service (Puppeteer) capturing real Meet grid + DOM roster.

---

## 12. Verification

Verification is design-level, with concrete acceptance gates for the eventual build:

- **Design review:** confirm each SRS module (1–11) maps to a service/section above (traceability checklist).
- **Accuracy gate (Phase 1):** on a labeled internal test set, detection recall >95%, recognition precision at ≥0.85 threshold, measured before any Meet integration.
- **Latency gate:** measure faces/sec/worker on target CPU instance; confirm pilot meeting size fits; document the participant count at which GPU cutover is required.
- **Integration gate (Phase 2):** bot reliably joins a real Meet, segments the grid, and binds ≥95% of visible tiles to correct display names across Meet's grid layouts.
- **End-to-end:** schedule meeting → bot joins → known enrolled users recognized → attendance doc shows correct status/duration/rejoin → PDF/Excel/CSV export matches dashboard.

### Open items to revisit
- Confirm Google Workspace service-account availability for the bot (required for reliable auto-admit).
- Confirm biometric-consent/retention obligations for target regions (GDPR / BIPA-style laws).
- Decide the exact participant-count threshold that triggers the CPU→GPU cutover.
