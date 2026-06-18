import { z } from "zod";
import { FaceAngle, ReportType } from "./enums.js";

/** ── Auth ─────────────────────────────────────────── */
export const RegisterSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  organizationName: z.string().min(2).max(120).optional(),
  organizationId: z.string().optional(),
  department: z.string().optional(),
  designation: z.string().optional(),
});
export type RegisterDto = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  mfaCode: z.string().length(6).optional(),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const RefreshSchema = z.object({
  refreshToken: z.string().min(10),
});
export type RefreshDto = z.infer<typeof RefreshSchema>;

export const PasswordResetRequestSchema = z.object({
  email: z.string().email(),
});

export const PasswordResetConfirmSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(128),
});

export const MfaVerifySchema = z.object({
  code: z.string().length(6),
});

/** ── Face enrollment ──────────────────────────────── */
export const FaceAngleEnum = z.nativeEnum(FaceAngle);

export const EnrollImageSchema = z.object({
  angle: FaceAngleEnum,
  /** base64-encoded JPEG/PNG without data: prefix */
  image: z.string().min(100),
});

export const EnrollSchema = z.object({
  images: z.array(EnrollImageSchema).min(5),
});
export type EnrollDto = z.infer<typeof EnrollSchema>;

/** ── Meetings ─────────────────────────────────────── */
export const CreateMeetingSchema = z.object({
  meetingName: z.string().min(2),
  meetingLink: z.string().url(),
  scheduledStart: z.coerce.date(),
  scheduledEnd: z.coerce.date(),
  expectedAttendees: z.array(z.string()).default([]),
});
export type CreateMeetingDto = z.infer<typeof CreateMeetingSchema>;

export const ReportRequestSchema = z.object({
  type: z.nativeEnum(ReportType),
});

/** ── AI service contracts ─────────────────────────── */
export const RecognizeRequestSchema = z.object({
  meetingId: z.string(),
  organizationId: z.string(),
  /** base64 gallery-grid frame */
  frame: z.string().min(100),
  capturedAt: z.coerce.date().optional(),
});

export interface RecognizedFace {
  userId: string | null;
  displayNameSeen: string | null;
  tileIndex: number;
  confidence: number;
  faceDetected: boolean;
  nameVerified: boolean;
}

export interface RecognizeResponse {
  meetingId: string;
  faces: RecognizedFace[];
  processedAt: string;
}
