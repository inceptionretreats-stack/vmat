/**
 * End-to-end MVP slice test (no RabbitMQ required).
 *
 * HTTP path (real):   register → enroll face → create meeting → start →
 *                     ingest a gallery frame → AI /recognize matches the user.
 * Engine path:        the recognition events are fed straight into the engine's
 *                     exported core (processRecognition) — the same function the
 *                     broker consumer calls — simulating ~6 min of presence, then
 *                     attendance is read back via the meeting API.
 *
 * Mock-mode note: the AI service runs with MOCK_MODE=true, where an embedding is
 * a deterministic function of the image bytes. So we enroll with one synthetic
 * image and send that same image as the frame → guaranteed match. Real models do
 * real face matching; the wiring proven here is identical.
 */
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../.env") });

import { connectMongo, disconnectMongo, Attendance } from "@att/db";
import type { RecognitionEventMsg } from "@att/shared-types";
import { processRecognition } from "../apps/attendance-engine/src/process.js";

const GW = "http://localhost:4000/api/v1";
// A long synthetic "image" (≥100 chars). In mock mode it's hashed, not decoded.
const IMG = "iVBORw0KGgoAAAANSUhEUgABBB".repeat(8);

let token = "";
async function call(path: string, body?: unknown, method = "POST") {
  const res = await fetch(`${GW}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(json)}`);
  return json as any;
}

function ok(label: string, cond: boolean, extra = "") {
  console.log(`${cond ? "✅" : "❌"} ${label}${extra ? "  " + extra : ""}`);
  if (!cond) process.exitCode = 1;
}

async function main() {
  const stamp = Date.now();
  const email = `e2e_${stamp}@acme.com`;

  // 1) Register (new org → org_admin)
  const reg = await call("/auth/register", {
    name: "E2E User",
    email,
    password: "Passw0rd!",
    organizationName: `Acme_${stamp}`,
  });
  token = reg.accessToken;
  const userId = reg.user.id;
  ok("register", !!token && reg.user.role === "org_admin", `userId=${userId}`);

  // 2) Enroll face (same image x5 → deterministic mock centroid)
  const enroll = await call("/users/me/face/enroll", {
    images: ["front", "left", "right", "up", "down"].map((angle) => ({ angle, image: IMG })),
  });
  ok("enroll face", enroll.ok && enroll.imageCount === 5, `quality=${enroll.qualityScore?.toFixed?.(2)}`);

  // 3) Create meeting + roster + start
  const meeting = await call("/meetings", {
    meetingName: "Q3 All-Hands",
    meetingLink: "https://meet.google.com/abc-defg-hij",
    scheduledStart: new Date().toISOString(),
    scheduledEnd: new Date(Date.now() + 3600_000).toISOString(),
    expectedAttendees: [userId],
  });
  const meetingId = meeting._id;
  await call(`/meetings/${meetingId}/roster`, { userIds: [userId] });
  const started = await call(`/meetings/${meetingId}/bot/start`, {});
  ok("create + start meeting", started.ok && started.status === "live", `meetingId=${meetingId}`);

  // 4) Ingest one real frame through the AI pipeline
  const ingest = await call(`/meetings/${meetingId}/frame`, {
    frame: IMG,
    gridCols: 1,
    gridRows: 1,
    tileNames: ["E2E User"],
  });
  ok("frame → AI /recognize", ingest.ok && ingest.recognized === 1,
    `tiles=${ingest.tiles} recognized=${ingest.recognized}`);

  // 5) Engine leg: simulate ~6 min of continuous presence (frames every 50s)
  await connectMongo();
  const t0 = Date.now();
  const collected: any[] = [];
  const publish = (_topic: string, payload: unknown) => collected.push(payload);
  for (let i = 0; i < 8; i++) {
    const msg: RecognitionEventMsg = {
      meetingId,
      organizationId: reg.user.organizationId ?? "",
      userId,
      displayNameSeen: "E2E User",
      tileIndex: 0,
      confidence: 0.99,
      faceDetected: true,
      nameVerified: true,
      timestamp: new Date(t0 + i * 50_000).toISOString(),
    };
    // organizationId may not be in the register response; backfill from the meeting.
    if (!msg.organizationId) msg.organizationId = String((meeting as any).organizationId);
    await processRecognition(msg, publish);
  }
  ok("engine processed events", collected.length === 8, `attendance.updated emitted=${collected.length}`);

  // 6) Read attendance back through the API
  const rows = await call(`/meetings/${meetingId}/attendance`, undefined, "GET");
  const row = rows.find((r: any) => String(r.userId) === String(userId));
  ok("attendance present", !!row && row.status === "present",
    `status=${row?.status} duration=${Math.round((row?.totalDurationSec ?? 0) / 60)}m verified=${row?.nameVerified}`);

  await disconnectMongo();
  console.log(process.exitCode ? "\nSLICE FAILED" : "\n🎉 SLICE PASSED — enroll → recognize → attendance");
}

main().catch((e) => {
  console.error("e2e error:", e);
  process.exit(1);
});
