import { Schema, model, Types, type InferSchemaType } from "mongoose";
import { FaceAngle } from "@att/shared-types";

/**
 * Face embeddings are stored separately from the user PII.
 * `embeddingEnc` is the AES-256-GCM encrypted 512-d vector (at rest).
 * `embeddingPlain` is an optional plaintext copy used to build the vector
 * index (Atlas Vector Search / Qdrant). In production the plaintext copy
 * lives in the dedicated vector store, NOT in this collection.
 */
const faceEmbeddingSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: "User", required: true, index: true },
    organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
    angle: { type: String, enum: Object.values(FaceAngle), required: true },
    embeddingEnc: { type: String, required: true, select: false },
    embeddingPlain: { type: [Number], select: false },
    model: { type: String, default: "arcface-r100" },
    quality: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export type FaceEmbeddingDoc = InferSchemaType<typeof faceEmbeddingSchema>;
export const FaceEmbedding = model("FaceEmbedding", faceEmbeddingSchema);
