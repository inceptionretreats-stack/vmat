export const UserRole = {
  SUPER_ADMIN: "super_admin",
  ORG_ADMIN: "org_admin",
  HOST: "host",
  EMPLOYEE: "employee",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

/** Role hierarchy used by RBAC: a role inherits permissions of all lower roles. */
export const ROLE_RANK: Record<UserRole, number> = {
  [UserRole.EMPLOYEE]: 0,
  [UserRole.HOST]: 1,
  [UserRole.ORG_ADMIN]: 2,
  [UserRole.SUPER_ADMIN]: 3,
};

export const AttendanceStatus = {
  PRESENT: "present",
  ABSENT: "absent",
  LATE: "late",
  LEFT_EARLY: "left_early",
} as const;
export type AttendanceStatus =
  (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const MeetingStatus = {
  SCHEDULED: "scheduled",
  LIVE: "live",
  ENDED: "ended",
} as const;
export type MeetingStatus = (typeof MeetingStatus)[keyof typeof MeetingStatus];

export const BotStatus = {
  IDLE: "idle",
  JOINING: "joining",
  RECORDING: "recording",
  LEFT: "left",
  FAILED: "failed",
} as const;
export type BotStatus = (typeof BotStatus)[keyof typeof BotStatus];

export const FaceAngle = {
  FRONT: "front",
  LEFT: "left",
  RIGHT: "right",
  UP: "up",
  DOWN: "down",
} as const;
export type FaceAngle = (typeof FaceAngle)[keyof typeof FaceAngle];

export const ReportType = {
  PDF: "pdf",
  EXCEL: "excel",
  CSV: "csv",
} as const;
export type ReportType = (typeof ReportType)[keyof typeof ReportType];
