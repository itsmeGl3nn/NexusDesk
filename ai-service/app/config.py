from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ai_enabled: bool = False
    openai_api_key: str = Field(default="", repr=False)
    ai_service_token: str = Field(default="", repr=False)
    openai_model: str = "gpt-4.1-mini"
    openai_requests_per_minute: int = Field(default=10, gt=0)
    openai_requests_per_day: int = Field(default=100, gt=0)
    openai_quota_dir: Path = Path(__file__).resolve().parents[1] / ".quota"
    openai_embedding_model: Literal["text-embedding-3-small", "text-embedding-3-large"] = "text-embedding-3-small"
    ai_timeout_seconds: float = Field(default=15, gt=0, le=60)
    ai_max_output_tokens: int = Field(default=800, ge=100, le=4000)
    chroma_host: str = "http://localhost:8001"

    @property
    def ai_ready(self) -> bool:
        return bool(self.ai_enabled and self.openai_api_key.strip() and self.ai_service_token.strip())


settings = Settings()
