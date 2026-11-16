from fastapi import APIRouter, Path, Query, status

from app.models.schemas import ResolvedTicket
from app.services.rag_service import RagService

router = APIRouter()


@router.post("/resolved-tickets", status_code=status.HTTP_204_NO_CONTENT)
def index_resolved_ticket(ticket: ResolvedTicket) -> None:
	RagService().index_resolved_ticket(ticket)


@router.delete("/resolved-tickets/{ticket_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resolved_ticket(
    ticket_id: str = Path(min_length=1, max_length=128),
    tenant_id: str = Query(min_length=1, max_length=128),
) -> None:
    RagService().delete_resolved_ticket(tenant_id, ticket_id)
