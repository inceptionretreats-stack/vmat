import { Router, type Request, type Response } from "express";
import { EnrollSchema } from "@att/shared-types";
import { User, FaceEmbedding } from "@att/db";
import { encryptVector } from "@att/auth-lib";
import { aiEmbed } from "../lib/ai.js";
import { loadGallery } from "../lib/gallery.js";

export const facesRouter = Router();

const MIN_QUALITY = 0.4;
const DUPLICATE_COSINE = 0.95; // same face already enrolled by a different user

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
}

/** POST /users/me/face/enroll — embeds each angle, validates, stores encrypted. */
facesRouter.post("/me/face/enroll", async (req: Request, res: Response) => {
  const parsed = EnrollSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const userId = req.auth!.sub;
  const organizationId = req.auth!.org;

  // 1) Embed every image via the AI service; gate on quality.
  const embeddings: { angle: string; vector: number[]; quality: number }[] = [];
  for (const img of parsed.data.images) {
    let result;
    try {
      result = await aiEmbed(img.image);
    } catch (e) {
      return res.status(502).json({ error: `AI service unavailable: ${(e as Error).message}` });
    }
    if (result.quality < MIN_QUALITY) {
      return res.status(422).json({ error: `low quality image for angle ${img.angle}` });
    }
    embeddings.push({ angle: img.angle, vector: result.embedding, quality: result.quality });
  }

  // 2) Duplicate check: does this face already belong to someone else in the org?
  const others = await loadGallery(organizationId);
  const mine = embeddings[0]!.vector;
  for (const entry of others) {
    if (entry.user_id !== userId && cosine(mine, entry.embedding) > DUPLICATE_COSINE) {
      return res.status(409).json({ error: "this face is already enrolled to another user" });
    }
  }

  // 3) Replace any prior enrollment, store encrypted embeddings.
  await FaceEmbedding.deleteMany({ userId });
  await FaceEmbedding.insertMany(
    embeddings.map((e) => ({
      userId,
      organizationId,
      angle: e.angle,
      embeddingEnc: encryptVector(e.vector),
      quality: e.quality,
      model: "arcface-r100",
    }))
  );

  const avgQuality = embeddings.reduce((s, e) => s + e.quality, 0) / embeddings.length;
  await User.findByIdAndUpdate(userId, {
    "faceProfile.enrolled": true,
    "faceProfile.imageCount": embeddings.length,
    "faceProfile.qualityScore": avgQuality,
    "faceProfile.enrolledAt": new Date(),
  });

  return res.status(201).json({ ok: true, imageCount: embeddings.length, qualityScore: avgQuality });
});

/** GET /users/me/face/status */
facesRouter.get("/me/face/status", async (req: Request, res: Response) => {
  const user = await User.findById(req.auth!.sub).lean();
  return res.json({ faceProfile: user?.faceProfile ?? { enrolled: false } });
});

/** DELETE /users/me/face */
facesRouter.delete("/me/face", async (req: Request, res: Response) => {
  await FaceEmbedding.deleteMany({ userId: req.auth!.sub });
  await User.findByIdAndUpdate(req.auth!.sub, {
    "faceProfile.enrolled": false,
    "faceProfile.imageCount": 0,
    "faceProfile.qualityScore": 0,
    "faceProfile.enrolledAt": null,
  });
  return res.json({ ok: true });
});
