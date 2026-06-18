from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ai_port: int = 8000
    recognition_threshold: float = 0.85
    face_detector: str = "retinaface"
    face_embedder: str = "arcface"

    # insightface model pack; "buffalo_l" = RetinaFace + ArcFace r100 (ONNX, CPU-capable)
    insightface_pack: str = "buffalo_l"
    det_size: int = 640

    rabbitmq_url: str = "amqp://guest:guest@localhost:5672"

    # When True, the heavy models are NOT loaded and endpoints return mock
    # embeddings — lets the rest of the stack run without the model download.
    mock_mode: bool = True


settings = Settings()
