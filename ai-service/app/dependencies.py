from hmac import compare_digest

from fastapi import Header, HTTPException

from app.config import settings
from app.services.openai_service import AIUnavailable, OpenAIService


def require_service_access(authorization: str = Header(default="")) -> None:
    if not settings.ai_ready:
        raise AIUnavailable("AI is disabled or not configured")
    expected = f"Bearer {settings.ai_service_token}"
    if not compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Invalid AI service credentials")


def get_provider() -> OpenAIService:
    return OpenAIService()
