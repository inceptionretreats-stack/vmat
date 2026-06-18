import { Schema, model, Types, type InferSchemaType } from "mongoose";
import { ReportType } from "@att/shared-types";

const reportSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
    meetingId: { type: Types.ObjectId, ref: "Meeting", required: true },
    type: { type: String, enum: Object.values(ReportType), required: true },
    status: {
      type: String,
      enum: ["pending", "ready", "failed"],
      default: "pending",
    },
    fileUrl: { type: String },
    generatedBy: { type: Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export type ReportDoc = InferSchemaType<typeof reportSchema>;
export const Report = model("Report", reportSchema);
