import { Schema, model, Types, type InferSchemaType } from "mongoose";

const auditLogSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: "Organization", index: true },
    actorId: { type: Types.ObjectId, ref: "User" },
    action: { type: String, required: true },
    target: { type: String },
    ip: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

auditLogSchema.index({ organizationId: 1, timestamp: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export const AuditLog = model("AuditLog", auditLogSchema);
