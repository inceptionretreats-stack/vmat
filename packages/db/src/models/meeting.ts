import { Schema, model, Types, type InferSchemaType } from "mongoose";
import { MeetingStatus, BotStatus } from "@att/shared-types";

const meetingSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
    hostId: { type: Types.ObjectId, ref: "User", required: true },
    meetingName: { type: String, required: true },
    meetingLink: { type: String, required: true },
    meetingCode: { type: String },
    scheduledStart: { type: Date },
    scheduledEnd: { type: Date },
    actualStart: { type: Date },
    actualEnd: { type: Date },
    status: {
      type: String,
      enum: Object.values(MeetingStatus),
      default: MeetingStatus.SCHEDULED,
    },
    botStatus: {
      type: String,
      enum: Object.values(BotStatus),
      default: BotStatus.IDLE,
    },
    expectedAttendees: [{ type: Types.ObjectId, ref: "User" }],
    config: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

meetingSchema.index({ organizationId: 1, status: 1 });

export type MeetingDoc = InferSchemaType<typeof meetingSchema>;
export const Meeting = model("Meeting", meetingSchema);
