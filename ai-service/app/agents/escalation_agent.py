from datetime import datetime, timedelta
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field

from app.models.schemas import CustomerContext, TicketContext


Score = Annotated[int, Field(strict=True, ge=0, le=100)]


class EscalationRequest(BaseModel):
    ticket: TicketContext
    status: Literal["open", "in_progress", "reopened"]
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    sentiment_score: Score | None = None
    previous_sentiment_score: Score | None = None
    sla_due_at: AwareDatetime | None = None


class EscalationResult(BaseModel):
    risk: Score
    reason: str


def assess(request: EscalationRequest, context: CustomerContext, now: datetime) -> EscalationResult:
    risk = 0
    evidence = []
    current = request.sentiment_score
    previous = request.previous_sentiment_score
    if current is None:
        evidence.append("No sentiment score available")
    else:
        risk += round(current * 0.4)
        evidence.append(f"Frustration score {current}/100")

    if current is None or previous is None:
        evidence.append("Trend unavailable")
    else:
        risk += round((current - previous) * 0.2)
        evidence.append(f"Frustration changed from {previous} to {current}")

    if request.sla_due_at is None:
        evidence.append("No SLA deadline")
    elif request.sla_due_at <= now:
        risk += 25
        evidence.append("SLA deadline overdue")
    elif request.sla_due_at - now <= timedelta(hours=4):
        risk += 15
        evidence.append("SLA deadline within four hours")

    if request.priority in ("high", "urgent"):
        risk += 15 if request.priority == "urgent" else 10
        evidence.append(f"{request.priority.capitalize()} priority")
    if request.status == "reopened":
        risk += 15
        evidence.append("Ticket reopened")

    subject = request.ticket.subject.strip().casefold()
    if any(item.subject.strip().casefold() == subject for item in context.customer_history):
        risk += 15
        evidence.append("Same subject in this customer's resolved tickets")

    return EscalationResult(risk=max(0, min(100, risk)), reason=". ".join(evidence) + ".")
