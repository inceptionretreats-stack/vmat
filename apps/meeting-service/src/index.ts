import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// Load the monorepo-root .env regardless of the service's cwd.
config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env") });

import express from "express";
import cors from "cors";
import { connectMongo } from "@att/db";
import { requireAuth } from "@att/auth-lib";
import { facesRouter } from "./routes/faces.js";
import { meetingsRouter } from "./routes/meetings.js";
import { initPublisher } from "./lib/rabbit.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "8mb" })); // face images arrive as base64

app.get("/health", (_req, res) => res.json({ ok: true, service: "meeting" }));

// Every route below requires a valid access token (forwarded by the gateway).
app.use("/api/v1/users", requireAuth, facesRouter);
app.use("/api/v1/meetings", requireAuth, meetingsRouter);

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    // eslint-disable-next-line no-console
    console.error("[meeting] error", err);
    res.status(500).json({ error: "internal error" });
  }
);

const port = Number(process.env.MEETING_PORT ?? 4002);

connectMongo()
  .then(async () => {
    await initPublisher().catch((e) =>
      // eslint-disable-next-line no-console
      console.warn("[meeting] rabbit publisher not ready:", (e as Error).message)
    );
    app.listen(port, () => {
      // eslint-disable-next-line no-console
      console.log(`[meeting] listening on :${port}`);
    });
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("[meeting] failed to start", err);
    process.exit(1);
  });
