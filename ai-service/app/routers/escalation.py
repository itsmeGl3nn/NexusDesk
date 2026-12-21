from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from app.agents.escalation_agent import EscalationRequest, EscalationResult, assess
from app.services.rag_service import RagService

router = APIRouter()


def get_rag() -> RagService:
    return RagService()


@router.post("/escalation-risk", response_model=EscalationResult)
def escalation_risk(request: EscalationRequest, rag: RagService = Depends(get_rag)) -> EscalationResult:
    history = rag.get_customer_context(request.ticket, customer_history_limit=5, similar_resolution_limit=0)
    return assess(request, history, datetime.now(timezone.utc))
