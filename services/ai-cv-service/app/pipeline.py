"""
Face pipeline: detect -> align -> embed -> match.

In mock_mode (default) this returns deterministic pseudo-embeddings so the rest
of the stack runs without downloading the ~300MB model pack. Set MOCK_MODE=false
and `pip install insightface onnxruntime` to enable real RetinaFace + ArcFace.
"""
from __future__ import annotations

import base64
import hashlib
from typing import Optional

import numpy as np

from .config import settings

_app = None  # lazily-initialised insightface FaceAnalysis


def _decode_image(b64: str) -> "np.ndarray":
    import cv2

    raw = base64.b64decode(b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("could not decode image")
    return img


def _get_app():
    global _app
    if _app is None:
        from insightface.app import FaceAnalysis

        _app = FaceAnalysis(name=settings.insightface_pack)
        # ctx_id=-1 forces CPU; set 0 for the first GPU on the scale cutover.
        _app.prepare(ctx_id=-1, det_size=(settings.det_size, settings.det_size))
    return _app


def _mock_embedding(seed: str) -> list[float]:
    """Deterministic unit vector from a seed string (stable across calls)."""
    h = hashlib.sha256(seed.encode()).digest()
    rng = np.random.default_rng(int.from_bytes(h[:8], "big"))
    v = rng.standard_normal(512)
    v /= np.linalg.norm(v)
    return v.astype(float).tolist()


def detect(image_b64: str) -> list[dict]:
    if settings.mock_mode:
        return [{"bbox": {"x": 0, "y": 0, "w": 112, "h": 112}, "score": 0.99, "quality": 0.9}]
    img = _decode_image(image_b64)
    faces = _get_app().get(img)
    out = []
    for f in faces:
        x1, y1, x2, y2 = [int(v) for v in f.bbox]
        out.append(
            {
                "bbox": {"x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1},
                "score": float(f.det_score),
                "quality": float(min(1.0, f.det_score)),
            }
        )
    return out


def embed(image_b64: str) -> dict:
    if settings.mock_mode:
        return {"embedding": _mock_embedding(image_b64[:64]), "quality": 0.9, "model": "mock"}
    img = _decode_image(image_b64)
    faces = _get_app().get(img)
    if not faces:
        raise ValueError("no face detected")
    f = max(faces, key=lambda x: x.det_score)
    emb = np.asarray(f.normed_embedding, dtype=float)
    return {"embedding": emb.tolist(), "quality": float(min(1.0, f.det_score)), "model": "arcface-r100"}


def _cosine(a: "np.ndarray", b: "np.ndarray") -> float:
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))


def match(embedding: list[float], gallery: list[dict]) -> tuple[Optional[str], float]:
    """Return (best user_id, confidence) over candidate gallery embeddings."""
    if not gallery:
        return None, 0.0
    q = np.asarray(embedding, dtype=float)
    best_id, best_score = None, -1.0
    for entry in gallery:
        score = _cosine(q, np.asarray(entry["embedding"], dtype=float))
        if score > best_score:
            best_id, best_score = entry["user_id"], score
    if best_score < settings.recognition_threshold:
        return None, best_score
    return best_id, best_score


def segment_grid(frame_b64: str, cols: Optional[int], rows: Optional[int]) -> list[str]:
    """
    Split a Meet gallery grid into per-tile base64 crops.

    Meet's layout is deterministic; if cols/rows are not supplied we infer a
    near-square grid. Each returned crop is fed to detect+embed independently.
    """
    if settings.mock_mode:
        n = (cols or 1) * (rows or 1) or 1
        return [frame_b64 for _ in range(n)]

    import cv2

    img = _decode_image(frame_b64)
    h, w = img.shape[:2]
    if not cols or not rows:
        cols = rows = 2  # conservative default; bot should pass real grid dims
    tiles: list[str] = []
    th, tw = h // rows, w // cols
    for r in range(rows):
        for c in range(cols):
            crop = img[r * th : (r + 1) * th, c * tw : (c + 1) * tw]
            ok, buf = cv2.imencode(".jpg", crop)
            if ok:
                tiles.append(base64.b64encode(buf.tobytes()).decode())
    return tiles
