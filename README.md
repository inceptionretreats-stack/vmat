# AI-Powered Virtual Meeting Attendance Tracker

Automatic attendance tracking for Google Meet using face detection & recognition.
See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design.

## Monorepo layout

```
packages/
  shared-types/   # TS DTOs, enums, zod schemas shared across Node services
  db/             # Mongoose models, connection, indexes
  auth-lib/       # JWT sign/verify + RBAC middleware
apps/
  api-gateway/    # Express BFF: auth, routing, Socket.IO fan-out
  auth-service/   # register/login/OAuth/MFA/password-reset
  meeting-service/    # (stub) orgs, meetings, roster
  attendance-engine/  # consumes recognition events → attendance rules
  web/            # Vite + React dashboard
services/
  ai-cv-service/  # Python FastAPI: /detect /embed /recognize (RetinaFace + ArcFace)
```

## Quick start (Phase 1 dev)

Prerequisites: Node 20+, Docker, Python 3.11+.

```bash
cp .env.example .env            # fill in secrets
npm install                     # installs all workspaces
npm run dev:infra               # starts mongo, redis, rabbitmq via docker-compose

# in separate terminals:
npm run dev:auth                # auth-service     :4001
npm run dev:gateway             # api-gateway      :4000
npm run dev:engine              # attendance-engine
npm run dev:web                 # web dashboard    :5173

# AI service (Python):
cd services/ai-cv-service
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Smoke test:

```bash
curl http://localhost:4000/health
curl -X POST http://localhost:4000/api/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"name":"Admin","email":"admin@acme.com","password":"Passw0rd!","organizationName":"Acme"}'
```

## Status

Phase 1 scaffold: auth, gateway, db models, AI skeleton, attendance engine, web shell.
Phase 2 (Meet bot, reporting) and beyond are described in ARCHITECTURE.md.
