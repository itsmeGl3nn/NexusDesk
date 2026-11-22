from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.agents import escalation_agent
from app.models.schemas import CustomerContext, HistoryItem
from app.routers import escalation


NOW = datetime(2026, 11, 20, tzinfo=timezone.utc)
TICKET = {"tenant_id": "tenant-one", "ticket_id": "ticket-a", "customer_email": " USER@example.COM ",
          "subject": "Cannot get refund", "description": "Please investigate"}
REPEAT = HistoryItem(ticket_id="older", subject="  cannot GET refund  ", resolution="Fixed",
                     resolved_at="2026-11-01T00:00:00Z")


def predict(**evidence):
    request = escalation_agent.EscalationRequest(ticket=TICKET, status="open", **evidence)
    return escalation_agent.assess(request, CustomerContext(), NOW)


def test_missing_evidence_is_explicit():
    result = predict()
    assert result.risk == 0
    assert "no sentiment" in result.reason.lower()
    assert "trend unavailable" in result.reason.lower()
    assert "no sla deadline" in result.reason.lower()


def test_rising_frustration_and_real_deadlines_increase_risk():
    baseline = predict(sentiment_score=65)
    rising = predict(sentiment_score=65, previous_sentiment_score=20)
    falling = predict(sentiment_score=65, previous_sentiment_score=95)
    assert falling.risk < baseline.risk < rising.risk
    due_soon = predict(sentiment_score=65, sla_due_at=NOW + timedelta(hours=2))
    overdue = predict(sentiment_score=65, sla_due_at=NOW - timedelta(minutes=1))
    assert baseline.risk < due_soon.risk < overdue.risk
    assert "overdue" in overdue.reason.lower()


def test_high_risk_is_capped_and_explains_repeat_issue():
    request = escalation_agent.EscalationRequest(ticket=TICKET, status="reopened", priority="urgent",
        sentiment_score=100, previous_sentiment_score=0, sla_due_at=NOW)
    result = escalation_agent.assess(request, CustomerContext(customer_history=[REPEAT]), NOW)
    assert result.risk == 100
    assert "same subject" in result.reason.lower()
    assert "reopened" in result.reason.lower()


def test_only_same_customer_history_affects_recurrence():
    request = escalation_agent.EscalationRequest(ticket=TICKET, status="open")
    generic = escalation_agent.assess(request, CustomerContext(similar_resolutions=[REPEAT]), NOW)
    same = escalation_agent.assess(request, CustomerContext(customer_history=[REPEAT]), NOW)
    assert same.risk > generic.risk


def test_endpoint_scopes_retrieval_to_the_customer(monkeypatch):
    from app.config import settings
    from app.main import app
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", "test")
    monkeypatch.setattr(settings, "ai_service_token", "internal-token")

    class Rag:
        def get_customer_context(self, ticket, customer_history_limit, similar_resolution_limit):
            assert (ticket.tenant_id, ticket.ticket_id, ticket.customer_email) == ("tenant-one", "ticket-a", "user@example.com")
            assert customer_history_limit <= 5 and similar_resolution_limit == 0
            return CustomerContext(customer_history=[REPEAT])

    client = TestClient(app)
    data = {"ticket": TICKET, "status": "open"}
    assert client.post("/ai/escalation-risk", json=data).status_code == 401
    app.dependency_overrides[escalation.get_rag] = Rag
    try:
        headers = {"authorization": "Bearer internal-token"}
        response = client.post("/ai/escalation-risk", json=data, headers=headers)
        assert response.status_code == 200
        assert "same subject" in response.json()["reason"].lower()
        for invalid in [{"status": "resolved"}, {"sentiment_score": 101}, {"sla_due_at": "2026-11-20"}]:
            assert client.post("/ai/escalation-risk", json=data | invalid, headers=headers).status_code == 422
    finally:
        app.dependency_overrides.pop(escalation.get_rag)
