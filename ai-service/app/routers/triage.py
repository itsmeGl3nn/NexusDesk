from fastapi import APIRouter, Depends

from app.dependencies import get_provider
from app.models.schemas import TicketContext, TriageResult
from app.prompts.triage_prompt import SYSTEM
from app.services.openai_service import OpenAIService

router = APIRouter()


@router.post("/triage", response_model=TriageResult)
def triage(ticket: TicketContext, provider: OpenAIService = Depends(get_provider)):
    return provider.generate(SYSTEM, ticket.model_dump_json(exclude={"tenant_id", "customer_email"}), TriageResult)
