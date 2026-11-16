import json

from fastapi import APIRouter, Depends

from app.dependencies import get_provider
from app.models.schemas import CustomerContext, ResponseSuggestion, SuggestionRequest
from app.prompts.response_prompt import SYSTEM
from app.services.openai_service import AIUnavailable, OpenAIService
from app.services.rag_service import RagService

router = APIRouter()


def get_rag() -> RagService:
    return RagService()


@router.post("/suggest", response_model=ResponseSuggestion)
def suggest(request: SuggestionRequest, provider: OpenAIService = Depends(get_provider), rag: RagService = Depends(get_rag)):
    context = rag.get_customer_context(request.ticket, request.customer_history_limit, request.similar_resolution_limit)
    payload = json.dumps({"ticket": request.ticket.model_dump(exclude={"tenant_id", "customer_email"}),
                          "context": context.model_dump()})
    result = provider.generate(SYSTEM, payload, ResponseSuggestion)
    allowed_ids = {item.ticket_id for item in context.customer_history + context.similar_resolutions}
    if not set(result.source_ticket_ids).issubset(allowed_ids):
        raise AIUnavailable("AI returned unsupported source references")
    if not allowed_ids:
        result.insufficient_evidence = True
    return result


@router.post("/suggest/context", response_model=CustomerContext)
def get_suggestion_context(request: SuggestionRequest) -> CustomerContext:
	return RagService().get_customer_context(
		request.ticket,
		request.customer_history_limit,
		request.similar_resolution_limit,
	)
