import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// Load the monorepo-root .env regardless of the service's cwd.
config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env") });
import http from "node:http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createProxyMiddleware } from "http-proxy-middleware";
import { requireAuth } from "@att/auth-lib";
import { initSocket } from "./socket.js";
import { startEventBridge } from "./eventBridge.js";

const app = express();
app.use(helmet());
app.use(cors());

app.get("/health", (_req, res) => res.json({ ok: true, service: "gateway" }));

// Rate limit auth endpoints (brute-force protection).
const authLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true });

const AUTH_URL = process.env.AUTH_SERVICE_URL ?? "http://localhost:4001";
const MEETING_URL = process.env.MEETING_SERVICE_URL ?? "http://localhost:4002";

// Edge middleware runs on sub-path mounts (rate-limit on auth, JWT on the rest).
// The proxies are mounted at app level with pathFilter so the FULL original
// path (e.g. /api/v1/auth/register) reaches the upstream unchanged.
app.use("/api/v1/auth", authLimiter);
app.use(["/api/v1/meetings", "/api/v1/users"], requireAuth);

// Public auth routes → auth-service.
app.use(
  createProxyMiddleware({
    pathFilter: "/api/v1/auth/**",
    target: AUTH_URL,
    changeOrigin: true,
  })
);

// Protected routes → meeting-service (JWT already enforced above).
app.use(
  createProxyMiddleware({
    pathFilter: ["/api/v1/meetings/**", "/api/v1/users/**"],
    target: MEETING_URL,
    changeOrigin: true,
  })
);

const server = http.createServer(app);
const io = initSocket(server);
startEventBridge(io).catch((err) => {
  // eslint-disable-next-line no-console
  console.error("[gateway] event bridge failed", err);
});

const port = Number(process.env.GATEWAY_PORT ?? 4000);
server.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`[gateway] listening on :${port}`);
});
