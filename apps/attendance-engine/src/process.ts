import { Attendance, Meeting, Organization, RecognitionEvent } from "@att/db";
import {
  Topics,
  type RecognitionEventMsg,
  type AttendanceUpdatedMsg,
} from "@att/shared-types";
import { computeStatus, PRESENCE_GAP_SEC } from "./rules.js";

export type PublishFn = (topic: string, payload: unknown) => void;

async function defaultPolicy(organizationId: string) {
  const org = await Organization.findById(organizationId).lean();
  const p = org?.settings?.attendancePolicy;
  return {
    minPresenceMinutes: p?.minPresenceMinutes ?? 5,
    lateThresholdMinutes: p?.lateThresholdMinutes ?? 10,
  };
}

/**
 * Apply one recognition event to a user's attendance record:
 * extend the current session or open a new one (rejoin), recompute duration
 * and status, then publish an attendance.updated event for live dashboards.
 *
 * This is the engine's pure core — called by the RabbitMQ consumer in
 * index.ts and directly by tests/harnesses (no broker required).
 */
export async function processRecognition(
  msg: RecognitionEventMsg,
  publish: PublishFn
): Promise<void> {
  if (!msg.userId || !msg.faceDetected) return; // unrecognized tiles are ignored here

  const now = new Date(msg.timestamp);
  const att =
    (await Attendance.findOne({ meetingId: msg.meetingId, userId: msg.userId })) ??
    new Attendance({
      meetingId: msg.meetingId,
      organizationId: msg.organizationId,
      userId: msg.userId,
      sessions: [],
    });

  att.displayNameSeen = msg.displayNameSeen ?? att.displayNameSeen;
  att.nameVerified = att.nameVerified || msg.nameVerified;
  att.firstSeen = att.firstSeen ?? now;
  att.lastSeen = now;

  const sessions = att.sessions ?? [];
  const last = sessions[sessions.length - 1];
  if (!last || (last.leaveTime && now.getTime() - last.leaveTime.getTime() > PRESENCE_GAP_SEC * 1000)) {
    sessions.push({ joinTime: now, leaveTime: now, durationSec: 0 });
  } else {
    // Same continuous presence window — extend it.
    if (!last.leaveTime || now.getTime() - last.leaveTime.getTime() <= PRESENCE_GAP_SEC * 1000) {
      last.leaveTime = now;
      last.durationSec = Math.round((now.getTime() - last.joinTime.getTime()) / 1000);
    }
  }
  att.sessions = sessions;
  att.totalDurationSec = sessions.reduce((s, x) => s + (x.durationSec ?? 0), 0);

  // Rolling average of recognition confidence.
  const prev = att.recognitionConfidenceAvg ?? 0;
  att.recognitionConfidenceAvg = prev === 0 ? msg.confidence : (prev + msg.confidence) / 2;

  const meeting = await Meeting.findById(msg.meetingId).lean();
  const policy = await defaultPolicy(msg.organizationId);
  const asDate = (v: unknown): Date | null => (v instanceof Date ? v : null);
  att.status = computeStatus(
    {
      totalDurationSec: att.totalDurationSec,
      firstSeen: att.firstSeen ?? null,
      lastSeen: att.lastSeen ?? null,
      meetingStart: asDate(meeting?.actualStart) ?? asDate(meeting?.scheduledStart),
      meetingEnd: asDate(meeting?.actualEnd),
      nameVerified: att.nameVerified ?? false,
    },
    policy
  );

  await att.save();
  await RecognitionEvent.create({
    meetingId: msg.meetingId,
    organizationId: msg.organizationId,
    userId: msg.userId,
    displayNameSeen: msg.displayNameSeen,
    tileIndex: msg.tileIndex,
    confidence: msg.confidence,
    faceDetected: msg.faceDetected,
    nameVerified: msg.nameVerified,
    timestamp: now,
  });

  const update: AttendanceUpdatedMsg = {
    meetingId: msg.meetingId,
    organizationId: msg.organizationId,
    userId: msg.userId,
    status: att.status,
    totalDurationSec: att.totalDurationSec,
    nameVerified: att.nameVerified ?? false,
    timestamp: now.toISOString(),
  };
  publish(Topics.ATTENDANCE_UPDATED, update);
}
