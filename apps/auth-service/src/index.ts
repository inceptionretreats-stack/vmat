import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// Load the monorepo-root .env regardless of the service's cwd.
config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env") });
import express from "express";
import cors from "cors";
import { connectMongo } from "@att/db";
import { authRouter } from "./routes/auth.js";
import { googleRouter } from "./routes/google.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => res.json({ ok: true, service: "auth" }));
app.use("/api/v1/auth", googleRouter);
app.use("/api/v1/auth", authRouter);

// Centralized error handler.
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    // eslint-disable-next-line no-console
    console.error("[auth] error", err);
    res.status(500).json({ error: "internal error" });
  }
);

const port = Number(process.env.AUTH_PORT ?? 4001);

connectMongo()
  .then(() => {
    app.listen(port, () => {
      // eslint-disable-next-line no-console
      console.log(`[auth] listening on :${port}`);
    });
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error("[auth] failed to start", err);
    process.exit(1);
  });
