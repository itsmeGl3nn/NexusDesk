from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def enable(monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", "test-key")
    monkeypatch.setattr(settings, "ai_service_token", "internal-test")


def test_chat_route_returns_typed_result(monkeypatch):
    from app.dependencies import get_provider
    from app.models.schemas import ChatResponse
    enable(monkeypatch)
    class Provider:
        def generate(self, instructions, text, schema):
            assert text == "Hello"
            return ChatResponse(reply="How can I help?")
    app.dependency_overrides[get_provider] = Provider
    try:
        response = TestClient(app).post("/ai/chat", headers={"Authorization":"Bearer internal-test"}, json={"message":"Hello"})
        assert response.status_code == 200
        assert response.json() == {"reply":"How can I help?"}
    finally:
        app.dependency_overrides.clear()


def test_suggestion_rejects_invented_sources(monkeypatch):
    from app.dependencies import get_provider
    from app.models.schemas import CustomerContext, ResponseSuggestion
    from app.routers.suggest import get_rag
    enable(monkeypatch)
    class Provider:
        def generate(self, *args):
            return ResponseSuggestion(reply="Unsupported claim", insufficient_evidence=False, source_ticket_ids=["another-tenant-ticket"])
    class Rag:
        def get_customer_context(self, *args):
            return CustomerContext()
    app.dependency_overrides.update({get_provider:Provider, get_rag:Rag})
    try:
        response = TestClient(app).post("/ai/suggest", headers={"Authorization":"Bearer internal-test"}, json={"ticket":{
            "tenant_id":"tenant-1", "ticket_id":"id", "customer_email":"a@b", "subject":"Help", "description":"Issue"}})
        assert response.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_health_and_disabled_route_without_credentials(monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", False)
    monkeypatch.setattr(settings, "openai_api_key", "")
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["ai_ready"] is False
    assert response.json()["provider"] == "openai"
    assert client.post("/ai/chat", json={"message":"Hello"}).status_code == 503


def test_ai_endpoints_require_internal_token(monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", "test-key")
    monkeypatch.setattr(settings, "ai_service_token", "internal-test")
    client = TestClient(app)
    for path in ["chat", "triage", "sentiment", "suggest", "customer-context", "resolved-tickets"]:
        assert client.post(f"/ai/{path}", json={}).status_code == 401
    assert client.post("/ai/chat", headers={"Authorization":"Bearer internal-test"}, json={"message":""}).status_code == 422


def test_no_token_config_cannot_enable_ai(monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", "test-key")
    monkeypatch.setattr(settings, "ai_service_token", "")
    client = TestClient(app)
    assert client.get("/health").json()["ai_ready"] is False
    assert client.post("/ai/chat", json={"message":"hello"}).status_code == 503
