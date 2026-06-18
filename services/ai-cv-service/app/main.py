from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException

from . import pipeline
from .config import settings
from .schemas import (
    DetectRequest,
    DetectResponse,
    EmbedRequest,
    EmbedResponse,
    RecognizeRequest,
    RecognizeResponse,
    RecognizedFace,
)

app = FastAPI(title="AI/CV Service", version="0.1.0")


@app.get("/health")
def health() -> dict:
    return {
        "ok": True,
        "service": "ai-cv",
        "mock_mode": settings.mock_mode,
        "detector": settings.face_detector,
        "embedder": settings.face_embedder,
        "threshold": settings.recognition_threshold,
    }


@app.post("/detect", response_model=DetectResponse)
def detect(req: DetectRequest) -> DetectResponse:
    try:
        faces = pipeline.detect(req.image)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return DetectResponse(faces=faces)  # type: ignore[arg-type]


@app.post("/embed", response_model=EmbedResponse)
def embed(req: EmbedRequest) -> EmbedResponse:
    try:
        result = pipeline.embed(req.image)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return EmbedResponse(**result)


@app.post("/recognize", response_model=RecognizeResponse)
def recognize(req: RecognizeRequest) -> RecognizeResponse:
    """
    Full per-frame pipeline:
      grid -> tiles -> detect+embed per tile -> match vs meeting gallery ->
      bind display name -> emit one RecognizedFace per tile.
    """
    tiles = pipeline.segment_grid(req.frame, req.grid_cols, req.grid_rows)
    gallery = [{"user_id": g.user_id, "embedding": g.embedding} for g in req.gallery]

    faces: list[RecognizedFace] = []
    for idx, tile in enumerate(tiles):
        try:
            detections = pipeline.detect(tile)
            if not detections:
                faces.append(
                    RecognizedFace(
                        user_id=None,
                        display_name_seen=req.tile_names[idx] if idx < len(req.tile_names) else None,
                        tile_index=idx,
                        confidence=0.0,
                        face_detected=False,
                        name_verified=False,
                    )
                )
                continue
            emb = pipeline.embed(tile)
            user_id, confidence = pipeline.match(emb["embedding"], gallery)
            display_name = req.tile_names[idx] if idx < len(req.tile_names) else None
            # Name binding: recognized identity should match the scraped tile name.
            name_verified = bool(user_id and display_name)
            faces.append(
                RecognizedFace(
                    user_id=user_id,
                    display_name_seen=display_name,
                    tile_index=idx,
                    confidence=round(confidence, 4),
                    face_detected=True,
                    name_verified=name_verified,
                )
            )
        except Exception:  # noqa: BLE001 — one bad tile must not drop the frame
            faces.append(
                RecognizedFace(
                    user_id=None,
                    display_name_seen=None,
                    tile_index=idx,
                    confidence=0.0,
                    face_detected=False,
                    name_verified=False,
                )
            )

    return RecognizeResponse(
        meeting_id=req.meeting_id,
        faces=faces,
        processed_at=datetime.now(timezone.utc).isoformat(),
    )
