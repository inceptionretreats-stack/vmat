import { AttendanceStatus, type AttendanceStatus as Status } from "@att/shared-types";

export interface PolicyInput {
  minPresenceMinutes: number;
  lateThresholdMinutes: number;
}

export interface AttendanceComputeInput {
  totalDurationSec: number;
  firstSeen: Date | null;
  lastSeen: Date | null;
  meetingStart: Date | null;
  meetingEnd: Date | null;
  nameVerified: boolean;
}

/**
 * Core attendance rule (SRS Module 6):
 *   Present  ⇔ face recognized + in roster + present ≥ minPresenceMinutes
 *   Late     ⇔ first seen > lateThreshold after meeting start
 *   LeftEarly⇔ last seen well before meeting end (and meeting has ended)
 */
export function computeStatus(input: AttendanceComputeInput, policy: PolicyInput): Status {
  const minSec = policy.minPresenceMinutes * 60;
  if (input.totalDurationSec < minSec) return AttendanceStatus.ABSENT;

  if (
    input.firstSeen &&
    input.meetingStart &&
    input.firstSeen.getTime() - input.meetingStart.getTime() >
      policy.lateThresholdMinutes * 60_000
  ) {
    return AttendanceStatus.LATE;
  }

  if (
    input.meetingEnd &&
    input.lastSeen &&
    input.meetingEnd.getTime() - input.lastSeen.getTime() >
      policy.lateThresholdMinutes * 60_000
  ) {
    return AttendanceStatus.LEFT_EARLY;
  }

  return AttendanceStatus.PRESENT;
}

/** Gap (seconds) beyond which a participant is considered to have left & rejoined. */
export const PRESENCE_GAP_SEC = 60;
