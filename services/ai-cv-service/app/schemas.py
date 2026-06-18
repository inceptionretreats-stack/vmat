from typing import Optional

from pydantic import BaseModel, Field


class DetectRequest(BaseModel):
    image: str = Field(..., description="base64-encoded image (no data: prefix)")


class BBox(BaseModel):
    x: int
    y: int
    w: int
    h: int


class DetectedFace(BaseModel):
    bbox: BBox
    score: float
    quality: float


class DetectResponse(BaseModel):
    faces: list[DetectedFace]


class EmbedRequest(BaseModel):
    image: str = Field(..., description="base64 face crop or full image")


class EmbedResponse(BaseModel):
    embedding: list[float]
    quality: float
    model: str


class GalleryEntry(BaseModel):
    """A candidate identity: user id + their centroid embedding."""
    user_id: str
    embedding: list[float]


class RecognizeRequest(BaseModel):
    meeting_id: str
    organization_id: str
    frame: str = Field(..., description="base64 gallery-grid frame")
    grid_cols: Optional[int] = None
    grid_rows: Optional[int] = None
    # Candidate identities for this meeting (the org roster subset).
    gallery: list[GalleryEntry] = []
    # Per-tile display names scraped from the Meet DOM (index-aligned to tiles).
    tile_names: list[Optional[str]] = []


class RecognizedFace(BaseModel):
    user_id: Optional[str]
    display_name_seen: Optional[str]
    tile_index: int
    confidence: float
    face_detected: bool
    name_verified: bool


class RecognizeResponse(BaseModel):
    meeting_id: str
    faces: list[RecognizedFace]
    processed_at: str
