import json

import httpx
import pytest
import tiktoken
from openai import OpenAI

from app.config import Settings
from app.models.schemas import TriageResult
from app.services.openai_service import AIUnavailable, OpenAIService


@pytest.fixture(autouse=True)
def isolate_quota(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENAI_QUOTA_DIR", str(tmp_path))


def service(handler):
    config = Settings(_env_file=None, ai_enabled=True, openai_api_key="test-key", ai_service_token="internal-test")
    client = OpenAI(api_key="test-key", max_retries=0, http_client=httpx.Client(transport=httpx.MockTransport(handler)))
    return OpenAIService(config, client=client)


def output(text, status="completed"):
    return {"id": "resp_test", "object": "response", "created_at": 1, "status": status,
            "model": "gpt-4.1-mini", "output": [{"type": "message", "id": "msg_test", "role": "assistant",
            "status": "completed", "content": [{"type": "output_text", "text": text, "annotations": []}]}]}


def test_structured_generation_uses_schema_and_does_not_store_response():
    requests = []
    def handler(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json=output('{"priority":"high","category":"technical","reason":"Service unavailable"}'))
    result = service(handler).generate("Classify support ticket", "Printer offline", TriageResult)
    assert result.priority == "high"
    assert requests[0]["store"] is False
    assert requests[0]["max_output_tokens"] == 800
    assert requests[0]["text"]["format"]["type"] == "json_schema"


def test_embeddings_request_explicit_vectors():
    def handler(request):
        body = json.loads(request.content)
        assert body["model"] == "text-embedding-3-small"
        assert tiktoken.get_encoding("cl100k_base").decode(body["input"][0]) == "printer issue"
        return httpx.Response(200, json={"object":"list", "model":body["model"], "data":[{"object":"embedding", "index":0, "embedding":[0.1, 0.2]}], "usage":{"prompt_tokens":2,"total_tokens":2}})
    assert service(handler).embed(["printer issue"]) == [[0.1, 0.2]]


@pytest.mark.parametrize("status", [401, 429, 500])
def test_provider_errors_are_sanitized_and_not_retried(status):
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(status, json={"error":{"message":"secret provider detail", "type":"api_error"}})
    with pytest.raises(AIUnavailable) as error:
        service(handler).generate("classify", "ticket", TriageResult)
    assert "secret" not in str(error.value)
    assert len(calls) == 1


def test_timeout_is_sanitized():
    def handler(request):
        raise httpx.ReadTimeout("secret payload", request=request)
    with pytest.raises(AIUnavailable, match="unavailable"):
        service(handler).embed(["ticket"])


@pytest.mark.parametrize("text", ['not json', '{"priority":"impossible"}'])
def test_invalid_model_output_is_rejected(text):
    with pytest.raises(AIUnavailable):
        service(lambda request: httpx.Response(200, json=output(text))).generate("classify", "ticket", TriageResult)


def test_refusal_is_not_a_successful_result():
    response = output("")
    response["output"][0]["content"] = [{"type":"refusal", "refusal":"Unable to answer"}]
    with pytest.raises(AIUnavailable):
        service(lambda request: httpx.Response(200, json=response)).generate("classify", "ticket", TriageResult)


def test_disabled_provider_never_calls_transport():
    config = Settings(_env_file=None, ai_enabled=False)
    with pytest.raises(AIUnavailable):
        OpenAIService(config).embed(["ticket"])


def test_incomplete_result_is_not_returned():
    response = output('{"priority":"high","category":"technical","reason":"Issue"}', status="incomplete")
    with pytest.raises(AIUnavailable):
        service(lambda request: httpx.Response(200, json=response)).generate("classify", "ticket", TriageResult)


@pytest.mark.parametrize("payload", [{"data":None}, {}, {"data":[{"index":0,"embedding":None}]}])
def test_malformed_embedding_envelope_is_sanitized(payload):
    with pytest.raises(AIUnavailable):
        service(lambda request: httpx.Response(200, json=payload)).embed(["test"])


def test_malformed_generation_envelope_is_sanitized():
    response = output("")
    response["output"] = None
    with pytest.raises(AIUnavailable):
        service(lambda request: httpx.Response(200, json=response)).generate("classify", "ticket", TriageResult)


def test_embedding_input_fits_model_token_limit_and_keeps_resolution():
    import tiktoken
    encoding = tiktoken.get_encoding("cl100k_base")
    def handler(request):
        tokens = json.loads(request.content)["input"][0]
        text = encoding.decode(tokens)
        assert len(tokens) <= 8191
        assert text.startswith("Subject: Test")
        assert text.endswith("Resolution: Fixed the printer")
        return httpx.Response(200, json={"data":[{"index":0,"embedding":[0.1,0.2]}]})
    service(handler).embed(["Subject: Test\n" + "a " * 10000 + "\nResolution: Fixed the printer"])
