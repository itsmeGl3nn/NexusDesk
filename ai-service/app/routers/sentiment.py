from fastapi import APIRouter, Depends

from app.dependencies import get_provider
from app.models.schemas import SentimentResult, TicketContext
from app.prompts.sentiment_prompt import SYSTEM
from app.services.openai_service import OpenAIService

router = APIRouter()


@router.post("/sentiment", response_model=SentimentResult)
def sentiment(ticket: TicketContext, provider: OpenAIService = Depends(get_provider)):
    return provider.generate(SYSTEM, ticket.model_dump_json(exclude={"tenant_id", "customer_email"}), SentimentResult)
