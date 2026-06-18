import { Schema, model, Types, type InferSchemaType } from "mongoose";

/** Raw time-series recognition records. TTL auto-expires after 30 days. */
const recognitionEventSchema = new Schema(
  {
    meetingId: { type: Types.ObjectId, ref: "Meeting", required: true },
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true },
    userId: { type: Types.ObjectId, ref: "User", default: null },
    displayNameSeen: { type: String, default: null },
    tileIndex: { type: Number },
    confidence: { type: Number },
    faceDetected: { type: Boolean, default: false },
    nameVerified: { type: Boolean, default: false },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

recognitionEventSchema.index({ meetingId: 1, timestamp: 1 });
// TTL: drop raw events after 30 days (aggregates live in attendance/analytics).
recognitionEventSchema.index({ timestamp: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export type RecognitionEventDoc = InferSchemaType<typeof recognitionEventSchema>;
export const RecognitionEvent = model("RecognitionEvent", recognitionEventSchema);
