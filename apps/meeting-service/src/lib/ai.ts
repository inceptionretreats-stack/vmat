const AI_URL = process.env.AI_SERVICE_URL ?? "http://localhost:8000";

export interface EmbedResult {
  embedding: number[];
  quality: number;
  model: string;
}

export interface RecognizedFace {
  user_id: string | null;
  display_name_seen: string | null;
  tile_index: number;
  confidence: number;
  face_detected: boolean;
  name_verified: boolean;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${AI_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`AI ${path} ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

/** Generate a 512-d embedding for a single face image (base64, no data: prefix). */
export function aiEmbed(image: string): Promise<EmbedResult> {
  return post<EmbedResult>("/embed", { image });
}

/** Run the full grid→tiles→detect→embed→match pipeline on a gallery frame. */
export function aiRecognize(input: {
  meetingId: string;
  organizationId: string;
  frame: string;
  gridCols?: number;
  gridRows?: number;
  gallery: { user_id: string; embedding: number[] }[];
  tileNames?: (string | null)[];
}): Promise<{ meeting_id: string; faces: RecognizedFace[]; processed_at: string }> {
  return post("/recognize", {
    meeting_id: input.meetingId,
    organization_id: input.organizationId,
    frame: input.frame,
    grid_cols: input.gridCols,
    grid_rows: input.gridRows,
    gallery: input.gallery,
    tile_names: input.tileNames ?? [],
  });
}
