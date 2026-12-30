from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, settings
from app.main import app
from app.models.schemas import ChatResponse
from app.services.openai_service import AIUnavailable, OpenAIService
from app.services.quota import QuotaExceeded, reserve_request


@pytest.fixture
def config(tmp_path):
    return Settings(_env_file=None, ai_enabled=True, openai_api_key="test", ai_service_token="internal",
                    openai_quota_dir=tmp_path, openai_requests_per_minute=10, openai_requests_per_day=100)


def test_minute_window_spans_midnight_and_day_resets(config):
    config.openai_requests_per_minute = 2
    config.openai_requests_per_day = 3
    reserve_request(config, now=86200)
    reserve_request(config, now=86388)
    reserve_request(config, now=86399)
    with pytest.raises(QuotaExceeded) as exc:
        reserve_request(config, now=86399)
    assert exc.value.retry_after == 49
    with pytest.raises(QuotaExceeded) as exc:
        reserve_request(config, now=86400)
    assert exc.value.retry_after == 48
    reserve_request(config, now=86448)


def test_day_cap_survives_reopening_and_does_not_count_rejections(config):
    for i in range(100):
        reserve_request(config, now=i * 60)
    with pytest.raises(QuotaExceeded) as exc:
        reserve_request(config.model_copy(), now=6000)
    assert exc.value.retry_after == 80400
    reserve_request(config, now=86400)


def test_only_ten_concurrent_requests_get_slots(config):
    def attempt(_):
        try:
            reserve_request(config, now=123.5)
            return True
        except QuotaExceeded:
            return False

    with ThreadPoolExecutor(max_workers=12) as pool:
        assert sum(pool.map(attempt, range(24))) == 10
    reserve_request(config, now=183.5)


def test_generation_and_embeddings_share_budget_even_on_failure(config):
    config.openai_requests_per_minute = 1
    client = Mock()
    client.responses.parse.side_effect = ValueError("private")
    with pytest.raises(AIUnavailable):
        OpenAIService(config, client).generate("help", "test", ChatResponse)
    with pytest.raises(QuotaExceeded):
        OpenAIService(config, client).embed(["ticket"])
    client.responses.parse.assert_called_once()
    client.embeddings.create.assert_not_called()


def test_one_embedding_batch_consumes_one_generation_slot(config):
    config.openai_requests_per_minute = 1
    client = Mock()
    client.embeddings.create.return_value.data = [
        Mock(index=0, embedding=[0.5]), Mock(index=1, embedding=[0.1]),
    ]
    assert OpenAIService(config, client).embed(["one", "two"]) == [[0.5], [0.1]]
    with pytest.raises(QuotaExceeded):
        OpenAIService(config, client).generate("help", "test", ChatResponse)
    client.embeddings.create.assert_called_once()
    client.responses.parse.assert_not_called()


def test_unavailable_counter_fails_closed(config):
    config.openai_quota_dir = config.openai_quota_dir / "file"
    config.openai_quota_dir.touch()
    client = Mock()
    with pytest.raises(AIUnavailable, match="quota"):
        OpenAIService(config, client).generate("help", "test", ChatResponse)
    client.responses.parse.assert_not_called()


def test_private_api_returns_retry_after_without_contacting_provider(tmp_path, monkeypatch):
    provider = Mock()
    monkeypatch.setattr("app.services.openai_service.OpenAI", lambda **kwargs: nullcontext(provider))
    for key, value in dict(ai_enabled=True, openai_api_key="test", ai_service_token="internal",
                           openai_quota_dir=tmp_path, openai_requests_per_minute=1).items():
        monkeypatch.setattr(settings, key, value)
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.post("/ai/chat", json={"message": "test"}).status_code == 401
    assert not list(tmp_path.iterdir())
    reserve_request(settings)
    with pytest.raises(QuotaExceeded):
        reserve_request(settings)
    response = client.post("/ai/chat", headers={"Authorization": "Bearer internal"}, json={"message": "test"})
    assert response.status_code == 429
    assert 1 <= int(response.headers["retry-after"]) <= 60
    assert "internal" not in response.text
    provider.responses.parse.assert_not_called()
