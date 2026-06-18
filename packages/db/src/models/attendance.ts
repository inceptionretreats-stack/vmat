import { Schema, model, Types, type InferSchemaType } from "mongoose";
import { AttendanceStatus } from "@att/shared-types";

const sessionSchema = new Schema(
  {
    joinTime: { type: Date, required: true },
    leaveTime: { type: Date },
    durationSec: { type: Number, default: 0 },
  },
  { _id: false }
);

const attendanceSchema = new Schema(
  {
    meetingId: { type: Types.ObjectId, ref: "Meeting", required: true, index: true },
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
    userId: { type: Types.ObjectId, ref: "User", required: true },
    displayNameSeen: { type: String },
    status: {
      type: String,
      enum: Object.values(AttendanceStatus),
      default: AttendanceStatus.ABSENT,
    },
    firstSeen: { type: Date },
    lastSeen: { type: Date },
    totalDurationSec: { type: Number, default: 0 },
    sessions: { type: [sessionSchema], default: [] },
    recognitionConfidenceAvg: { type: Number, default: 0 },
    nameVerified: { type: Boolean, default: false },
    anomalies: { type: [String], default: [] },
  },
  { timestamps: true }
);

// One attendance record per user per meeting.
attendanceSchema.index({ meetingId: 1, userId: 1 }, { unique: true });

export type AttendanceDoc = InferSchemaType<typeof attendanceSchema>;
export const Attendance = model("Attendance", attendanceSchema);
