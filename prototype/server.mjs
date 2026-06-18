/**
 * Self-contained face-recognition attendance prototype.
 * No auth, no database, no message broker — in-memory only.
 *
 * The browser (public/app.js) computes 128-d face descriptors with face-api.js.
 * This server stores enrolled descriptors, matches incoming observations by
 * Euclidean distance, accumulates presence/duration, and pushes live updates
 * over Socket.IO. Swap the in-memory store for Mongo + add auth later.
 */
import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FACEAPI_DIR = join(__dirname, "node_modules", "@vladmandic", "face-api");

// ── Recognition tuning ────────────────────────────────────────────────
const MATCH_THRESHOLD = 0.55; // max Euclidean distance to count as the same face
const PRESENCE_GAP_MS = 8000; // gap before a person is considered to have left
const MIN_PRESENT_MS = 10_000; // accumulated time before status flips to "present"

// ── In-memory store ───────────────────────────────────────────────────
/** people: id → { id, name, descriptor:number[128], enrolledAt } */
const people = new Map();
/** attendance: personId → { name, firstSeen, lastSeen, totalMs, status } */
const attendance = new Map();
let meetingStartedAt = null;
let personSeq = 1;

function euclidean(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/** Best matching enrolled person for a descriptor, or null. */
function matchPerson(descriptor) {
  let best = null;
  let bestDist = Infinity;
  for (const p of people.values()) {
    const dist = euclidean(descriptor, p.descriptor);
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  if (best && bestDist <= MATCH_THRESHOLD) return { person: best, distance: bestDist };
  return null;
}

function rosterSnapshot() {
  const now = Date.now();
  return [...attendance.values()].map((a) => ({
    name: a.name,
    status: now - a.lastSeen > PRESENCE_GAP_MS ? "away" : a.status,
    durationSec: Math.round(a.totalMs / 1000),
    lastSeenSecAgo: Math.round((now - a.lastSeen) / 1000),
  }));
}

// ── App ───────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(join(__dirname, "public")));
// Serve the face-api browser bundle + model weights locally (no CDN at runtime).
// /vendor/face-api.js → dist/face-api.js ; /models/* → model weight files.
app.use("/vendor", express.static(join(FACEAPI_DIR, "dist")));
app.use("/models", express.static(join(FACEAPI_DIR, "model")));

app.get("/api/health", (_req, res) => res.json({ ok: true, enrolled: people.size }));

/** Enroll a person from a captured descriptor. */
app.post("/api/enroll", (req, res) => {
  const { name, descriptor } = req.body ?? {};
  if (!name || !Array.isArray(descriptor) || descriptor.length !== 128) {
    return res.status(400).json({ error: "name and a 128-length descriptor are required" });
  }
  const id = String(personSeq++);
  people.set(id, { id, name, descriptor, enrolledAt: Date.now() });
  io.emit("people", [...people.values()].map((p) => ({ id: p.id, name: p.name })));
  res.status(201).json({ ok: true, id, name });
});

app.get("/api/people", (_req, res) =>
  res.json([...people.values()].map((p) => ({ id: p.id, name: p.name })))
);

/** Start / reset the live meeting. */
app.post("/api/meeting/start", (_req, res) => {
  meetingStartedAt = Date.now();
  attendance.clear();
  io.emit("attendance", rosterSnapshot());
  res.json({ ok: true, startedAt: meetingStartedAt });
});

/**
 * Observe a frame's descriptor during the live meeting. Matches against the
 * enrolled gallery, updates presence/duration, and broadcasts the roster.
 */
app.post("/api/observe", (req, res) => {
  const { descriptor } = req.body ?? {};
  if (!Array.isArray(descriptor) || descriptor.length !== 128) {
    return res.status(400).json({ error: "128-length descriptor required" });
  }
  const match = matchPerson(descriptor);
  if (!match) return res.json({ recognized: false });

  const now = Date.now();
  const { person, distance } = match;
  let a = attendance.get(person.id);
  if (!a) {
    a = { name: person.name, firstSeen: now, lastSeen: now, totalMs: 0, status: "present" };
    attendance.set(person.id, a);
  } else {
    // Extend duration only if this is continuous presence (small gap).
    if (now - a.lastSeen <= PRESENCE_GAP_MS) a.totalMs += now - a.lastSeen;
    a.lastSeen = now;
  }
  a.status = a.totalMs >= MIN_PRESENT_MS ? "present" : "joining";

  io.emit("attendance", rosterSnapshot());
  res.json({
    recognized: true,
    name: person.name,
    confidence: Number((1 - distance).toFixed(3)),
    status: a.status,
    durationSec: Math.round(a.totalMs / 1000),
  });
});

app.get("/api/attendance", (_req, res) => res.json(rosterSnapshot()));

const server = http.createServer(app);
const io = new Server(server);
io.on("connection", (socket) => {
  socket.emit("people", [...people.values()].map((p) => ({ id: p.id, name: p.name })));
  socket.emit("attendance", rosterSnapshot());
});

const PORT = Number(process.env.PORT ?? 3000);
server.listen(PORT, () => {
  console.log(`\n  Attendance prototype → http://localhost:${PORT}\n`);
});
