import { Router, type Request, type Response } from "express";
import {
  CreateMeetingSchema,
  MeetingStatus,
  BotStatus,
  Topics,
  UserRole,
  type RecognitionEventMsg,
} from "@att/shared-types";
import { Meeting, Attendance } from "@att/db";
import { requireRole } from "@att/auth-lib";
import { z } from "zod";
import { loadGallery } from "../lib/gallery.js";
import { aiRecognize } from "../lib/ai.js";
import { publish } from "../lib/rabbit.js";

export const meetingsRouter = Router();

/** POST /meetings — host/admin creates a meeting. */
meetingsRouter.post("/", requireRole(UserRole.HOST), async (req: Request, res: Response) => {
  const parsed = CreateMeetingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = await Meeting.create({
    ...parsed.data,
    organizationId: req.auth!.org,
    hostId: req.auth!.sub,
  });
  return res.status(201).json(m);
});

/** GET /meetings — list meetings in the caller's org. */
meetingsRouter.get("/", async (req: Request, res: Response) => {
  const list = await Meeting.find({ organizationId: req.auth!.org })
    .sort({ createdAt: -1 })
    .lean();
  return res.json(list);
});

/** GET /meetings/:id */
meetingsRouter.get("/:id", async (req: Request, res: Response) => {
  const m = await Meeting.findOne({ _id: req.params.id, organizationId: req.auth!.org }).lean();
  if (!m) return res.status(404).json({ error: "not found" });
  return res.json(m);
});

/** GET /meetings/:id/attendance — current attendance rows for the meeting. */
meetingsRouter.get("/:id/attendance", async (req: Request, res: Response) => {
  const rows = await Attendance.find({
    meetingId: req.params.id,
    organizationId: req.auth!.org,
  }).lean();
  return res.json(rows);
});

const RosterSchema = z.object({ userIds: z.array(z.string()) });

/** POST /meetings/:id/roster — set expected attendees. */
meetingsRouter.post("/:id/roster", requireRole(UserRole.HOST), async (req: Request, res: Response) => {
  const parsed = RosterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = await Meeting.findOneAndUpdate(
    { _id: req.params.id, organizationId: req.auth!.org },
    { expectedAttendees: parsed.data.userIds },
    { new: true }
  );
  if (!m) return res.status(404).json({ error: "not found" });
  return res.json({ ok: true, expectedAttendees: m.expectedAttendees });
});

/** POST /meetings/:id/bot/start — mark meeting live (real bot lands in Phase 2). */
meetingsRouter.post("/:id/bot/start", requireRole(UserRole.HOST), async (req: Request, res: Response) => {
  const m = await Meeting.findOneAndUpdate(
    { _id: req.params.id, organizationId: req.auth!.org },
    { status: MeetingStatus.LIVE, botStatus: BotStatus.RECORDING, actualStart: new Date() },
    { new: true }
  );
  if (!m) return res.status(404).json({ error: "not found" });
  return res.json({ ok: true, status: m.status, botStatus: m.botStatus });
});

/** POST /meetings/:id/bot/stop — end the meeting. */
meetingsRouter.post("/:id/bot/stop", requireRole(UserRole.HOST), async (req: Request, res: Response) => {
  const m = await Meeting.findOneAndUpdate(
    { _id: req.params.id, organizationId: req.auth!.org },
    { status: MeetingStatus.ENDED, botStatus: BotStatus.LEFT, actualEnd: new Date() },
    { new: true }
  );
  if (!m) return res.status(404).json({ error: "not found" });
  return res.json({ ok: true, status: m.status });
});

const FrameSchema = z.object({
  frame: z.string().min(50),
  gridCols: z.number().int().positive().optional(),
  gridRows: z.number().int().positive().optional(),
  tileNames: z.array(z.string().nullable()).optional(),
});

/**
 * POST /meetings/:id/frame — ingest one gallery-grid frame.
 * This is what the Phase-2 Meet bot will call. For the MVP slice it's driven by
 * a webcam/test harness: load the meeting's gallery → AI /recognize → publish a
 * recognition.event per detected tile for the attendance-engine to consume.
 */
meetingsRouter.post("/:id/frame", async (req: Request, res: Response) => {
  const parsed = FrameSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const meeting = await Meeting.findOne({
    _id: req.params.id,
    organizationId: req.auth!.org,
  }).lean();
  if (!meeting) return res.status(404).json({ error: "meeting not found" });

  const roster = (meeting.expectedAttendees ?? []).map(String);
  const gallery = await loadGallery(req.auth!.org, roster.length ? roster : undefined);

  let recognition;
  try {
    recognition = await aiRecognize({
      meetingId: String(meeting._id),
      organizationId: req.auth!.org,
      frame: parsed.data.frame,
      gridCols: parsed.data.gridCols,
      gridRows: parsed.data.gridRows,
      gallery,
      tileNames: parsed.data.tileNames,
    });
  } catch (e) {
    return res.status(502).json({ error: `AI service unavailable: ${(e as Error).message}` });
  }

  const now = new Date().toISOString();
  let published = 0;
  for (const face of recognition.faces) {
    if (!face.face_detected) continue;
    const msg: RecognitionEventMsg = {
      meetingId: String(meeting._id),
      organizationId: req.auth!.org,
      userId: face.user_id,
      displayNameSeen: face.display_name_seen,
      tileIndex: face.tile_index,
      confidence: face.confidence,
      faceDetected: face.face_detected,
      nameVerified: face.name_verified,
      timestamp: now,
    };
    if (publish(Topics.RECOGNITION_EVENT, msg)) published++;
  }

  return res.json({
    ok: true,
    tiles: recognition.faces.length,
    recognized: recognition.faces.filter((f) => f.user_id).length,
    published,
    brokerConnected: published > 0 || recognition.faces.length === 0,
  });
});
