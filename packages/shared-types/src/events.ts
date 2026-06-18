/** Message-queue topic names (RabbitMQ routing keys). */
export const Topics = {
  RECOGNITION_EVENT: "recognition.event",
  ATTENDANCE_UPDATED: "attendance.updated",
  PARTICIPANT_JOINED: "participant.joined",
  PARTICIPANT_LEFT: "participant.left",
  ANOMALY_DETECTED: "anomaly.detected",
} as const;
export type Topic = (typeof Topics)[keyof typeof Topics];

export const RECOGNITION_EXCHANGE = "attendance.events";

/** Emitted by AI service per recognized tile, consumed by attendance-engine. */
export interface RecognitionEventMsg {
  meetingId: string;
  organizationId: string;
  userId: string | null;
  displayNameSeen: string | null;
  tileIndex: number;
  confidence: number;
  faceDetected: boolean;
  nameVerified: boolean;
  timestamp: string; // ISO
}

/** Emitted by attendance-engine, consumed by analytics/socket fan-out. */
export interface AttendanceUpdatedMsg {
  meetingId: string;
  organizationId: string;
  userId: string;
  status: string;
  totalDurationSec: number;
  nameVerified: boolean;
  timestamp: string;
}

/** Socket.IO event names (server → client). */
export const SocketEvents = {
  ATTENDANCE_UPDATE: "attendance:update",
  PARTICIPANT_JOINED: "participant:joined",
  PARTICIPANT_LEFT: "participant:left",
  METRICS_TICK: "metrics:tick",
  ANOMALY_DETECTED: "anomaly:detected",
} as const;
