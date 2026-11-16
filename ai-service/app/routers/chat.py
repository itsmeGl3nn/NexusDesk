from fastapi import APIRouter, Depends

from app.dependencies import get_provider
from app.models.schemas import ChatRequest, ChatResponse
from app.prompts.response_prompt import CHAT_SYSTEM
from app.services.openai_service import OpenAIService

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest, provider: OpenAIService = Depends(get_provider)):
    return provider.generate(CHAT_SYSTEM, request.message, ChatResponse)
