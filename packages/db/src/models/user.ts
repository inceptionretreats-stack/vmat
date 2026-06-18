import { Schema, model, Types, type InferSchemaType } from "mongoose";
import { UserRole } from "@att/shared-types";

const userSchema = new Schema(
  {
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    department: { type: String },
    designation: { type: String },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.EMPLOYEE,
    },
    googleId: { type: String, index: true, sparse: true },
    mfa: {
      enabled: { type: Boolean, default: false },
      // AES-256 encrypted TOTP secret; never returned by default
      secret: { type: String, select: false },
    },
    faceProfile: {
      enrolled: { type: Boolean, default: false },
      imageCount: { type: Number, default: 0 },
      qualityScore: { type: Number, default: 0 },
      enrolledAt: { type: Date },
    },
    passwordReset: {
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
    },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

// One email per organization (multi-tenant uniqueness).
userSchema.index({ organizationId: 1, email: 1 }, { unique: true });

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model("User", userSchema);
