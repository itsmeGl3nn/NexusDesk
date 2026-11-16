# Phase 8 OpenAI infrastructure implementation plan

**Goal:** Finish the Python AI foundation with OpenAI generation and embeddings, with credentials left blank and AI disabled by default. Phase 7 remains deferred by the user's instruction.

**Authority:** `Plan.md` Phase 8, the user's OpenAI substitution, the MyOS project workflow at `D:/CODEX/MyOS/_meta/project-skills.md`, and the canonical Senior AI Engineer skill. Current project status belongs in the MyOS project card, not this implementation plan.

## Design and boundaries

Reuse FastAPI, Pydantic, the existing tenant-filtered RAG contracts, and Chroma storage. Replace the empty Ollama integration with the official OpenAI SDK. Direct SDK calls are sufficient; LangChain and Instructor add no needed behavior here. Keep OpenAI credentials server-side. An explicit `AI_ENABLED` switch plus a separate internal service token gates model access. No real credentials or paid model calls are needed for implementation verification.

The service starts without credentials. `/health` describes configuration without contacting OpenAI or claiming credit availability. AI endpoints return 503 when disabled or unconfigured, 401 for invalid service credentials, and sanitized dependency errors. Internal callers supply tenant identity from already-authorized records; the service must not be exposed as a public browser API.

Generation uses typed responses, bounded timeouts, no automatic retry, bounded output, and versioned prompts. RAG passes explicit OpenAI vectors to Chroma, disables its embedding function, and uses a model-specific collection to avoid mixing existing local-model vectors. Existing historical collections remain untouched. The Node client keeps ticket writes successful on indexing failure.

Basic triage, sentiment, chat, and suggestion endpoints exercise the infrastructure; automatic agents, UI wiring, assignment, and WebSockets remain later phases. Add Docker packaging, server-only example configuration, and instructions for a later paid pilot. Retain no Ollama runtime dependency.

## Acceptance criteria and tasks

- [x] A1 — Service boots with empty credentials; health is truthful and AI calls are disabled. Add tests in `ai-service/tests/test_api.py`, then implement settings, dependencies, routers, and error handling.
- [x] A2 — OpenAI generation and embeddings obey contracts without local inference. Add mocked SDK transport tests in `tests/test_openai.py`, then implement `services/openai_service.py`, prompts, and response schemas. Cover timeout, quota/auth errors, refusal, incomplete and malformed output.
- [x] A3 — RAG remains tenant-scoped and uses explicit remote vectors. Extend `tests/test_rag.py` for tenant isolation, repeated upsert, disabled embedding function, and empty results; implement embedding and Chroma adapters and reuse the context endpoints.
- [x] A4 — Lambda can call the internal service with a timeout/token; absent configuration is a no-op. Add `backend/scripts/ai.test.mjs`, implement the client and SAM environment parameters, and run backend tests/typecheck/build.
- [x] A5 — Compose and documentation provide a no-Ollama startup and explicit live enablement. Validate Compose and Python tests; record Docker/live checks separately if unavailable.

## Review focus and evidence

Check disabled startup, unauthorized spending, tenant filter preservation, vector-model changes, refusal/provider failures, and partial indexing failure. Software tests and mocked provider integration are not model-quality evaluations. A later bounded pilot must check representative support cases, missing evidence, injection text, unsupported answers, and tenant isolation, and record model/prompt versions, latency, token usage, and actual spend. No production quality claim is made by this task.

Sources: [OpenAI structured output](https://developers.openai.com/api/docs/guides/structured-outputs), [OpenAI embeddings](https://developers.openai.com/api/docs/guides/embeddings), [Chroma explicit vectors](https://docs.trychroma.com/docs/collections/add-data).

## Dated verification

[Implementation evidence, review fixes, and remaining live checks](<D:/CODEX/Obs/10 - Projects/NexusDesk AI Powered/Sessions/Phase 8 OpenAI infrastructure - 2026-11-16.md>).

