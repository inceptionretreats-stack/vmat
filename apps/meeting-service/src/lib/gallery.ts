import { FaceEmbedding } from "@att/db";
import { decryptVector } from "@att/auth-lib";

export interface GalleryEntry {
  user_id: string;
  embedding: number[];
}

function centroid(vectors: number[][]): number[] {
  const dim = vectors[0]?.length ?? 0;
  const out = new Array<number>(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) out[i]! += v[i]! / vectors.length;
  // L2-normalize so cosine matching is stable.
  const norm = Math.hypot(...out) || 1;
  return out.map((x) => x / norm);
}

/**
 * Load enrolled embeddings for the given users (or whole org) and collapse each
 * user's multiple angle-embeddings into one normalized centroid. This is the
 * candidate set passed to the AI /recognize call.
 */
export async function loadGallery(
  organizationId: string,
  userIds?: string[]
): Promise<GalleryEntry[]> {
  const filter: Record<string, unknown> = { organizationId };
  if (userIds?.length) filter.userId = { $in: userIds };

  const docs = await FaceEmbedding.find(filter).select("+embeddingEnc userId").lean();

  const byUser = new Map<string, number[][]>();
  for (const d of docs) {
    const enc = (d as { embeddingEnc?: string }).embeddingEnc;
    if (!enc) continue;
    const uid = String(d.userId);
    const vec = decryptVector(enc);
    (byUser.get(uid) ?? byUser.set(uid, []).get(uid)!).push(vec);
  }

  return [...byUser.entries()].map(([user_id, vecs]) => ({
    user_id,
    embedding: centroid(vecs),
  }));
}
