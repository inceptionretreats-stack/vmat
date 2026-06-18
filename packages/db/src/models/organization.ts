import { Schema, model, type InferSchemaType } from "mongoose";

const attendancePolicySchema = new Schema(
  {
    minPresenceMinutes: { type: Number, default: 5 },
    lateThresholdMinutes: { type: Number, default: 10 },
    recognitionThreshold: { type: Number, default: 0.85 },
  },
  { _id: false }
);

const organizationSchema = new Schema(
  {
    name: { type: String, required: true },
    domain: { type: String, index: true },
    subscriptionTier: { type: String, default: "free" },
    settings: {
      attendancePolicy: { type: attendancePolicySchema, default: () => ({}) },
    },
  },
  { timestamps: true }
);

export type OrganizationDoc = InferSchemaType<typeof organizationSchema>;
export const Organization = model("Organization", organizationSchema);
