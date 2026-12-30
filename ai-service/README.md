# NexusDesk AI service

Phase 8 provides FastAPI, typed OpenAI generation, remote embeddings, and tenant-filtered Chroma retrieval. The first Phase 9 slice runs triage and sentiment analysis on newly created tickets.

## Start without spending credits

Run these commands from the repository root. Preserve any existing local `.env` file.

```powershell
if (!(Test-Path ai-service/.env)) { Copy-Item ai-service/.env.example ai-service/.env }
docker compose up -d --build ai-service chroma
Invoke-RestMethod http://localhost:8000/health
```

Keep `AI_ENABLED=false` and credentials blank. `/health` returns `status: ok`, `provider: openai`, and `ai_ready: false`. AI requests return 503. Health reports process/configuration state only; it does not test connectivity, API credit balance, or model quality. Chroma is a vector database, not a local inference provider.

## Enable OpenAI for a bounded live test

Edit the ignored `ai-service/.env` locally:

```dotenv
AI_ENABLED=true
OPENAI_API_KEY=<your-project-api-key>
OPENAI_MODEL=gpt-4.1-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
AI_SERVICE_TOKEN=<a-long-random-internal-token>
```

The empty `OPENAI_API_KEY` setting is the placeholder for future API access/credits; this project does not purchase credits or store a balance. Supply your API project's credentials when ready. Generate the internal token with `python -c "import secrets; print(secrets.token_urlsafe(32))"`. Keep the OpenAI key only in the Python service. Never add either secret to frontend environment variables, source control, screenshots, or notes.

Recreate the container after configuration changes:

```powershell
docker compose up -d --build ai-service
```

For production, inject secrets from your hosting platform's secret manager. Keep this service private behind your authenticated backend, with TLS between hosts. The Compose port is bound to localhost for development. `Authorization: Bearer <AI_SERVICE_TOKEN>` authenticates trusted internal callers; it is not an end-user login. Those callers must derive `tenant_id` from an authorized server-side record. Do not expose the token to browsers or pass tenant identity directly from public form input.

The OpenAI adapter uses the [Responses API with typed output](https://developers.openai.com/api/docs/guides/structured-outputs) and the [embeddings API](https://developers.openai.com/api/docs/guides/embeddings). Requests disable response storage, use a 15-second provider timeout, no automatic retries, and an 800-token output limit by default. Model refusals, incomplete output, malformed output, unavailable storage, and provider/quota errors produce a sanitized 503. A valid configuration does not establish credit availability.

## OpenAI request limits

The private service reserves a slot before each generation or embedding request. All callers and models share the following defaults.

```dotenv
OPENAI_REQUESTS_PER_MINUTE=10
OPENAI_REQUESTS_PER_DAY=100
```

The minute limit covers a rolling 60 seconds. The daily limit resets at midnight UTC. Triage and sentiment each use one request, so 100 attempts cover up to 50 new tickets if no other operation uses the budget. Retrieval, indexing, chat and drafts use the same allowance. Failed provider attempts count. Health checks and requests rejected before reaching the provider do not.

When either limit is reached, the service returns HTTP 429 with `Retry-After` in seconds. If the quota store is unavailable, the service returns HTTP 503 without contacting OpenAI. These are application request limits. Token usage, spending controls and the OpenAI project's own limits remain separate.

SQLite stores request timestamps in `ai-service/.quota/` during local Python runs and the `ai_quota` volume in Compose. Workers sharing one local file use the same budget across restarts. Separate hosts or Compose projects with independent volumes each have their own allowance. Run the pilot on one host with one shared volume. Use a shared transactional counter before distributing the service across hosts.

## HTTP contracts

All `/ai/*` routes require the internal token and enabled/configured AI. `/health` is public. Inspect `/docs` for complete schemas.

| Route | Input | Result |
|---|---|---|
| `POST /ai/chat` | `{ "message": "..." }` | `{ "reply": "..." }`; general assistance without private retrieval |
| `POST /ai/triage` | `TicketContext` | priority, category, reason |
| `POST /ai/sentiment` | `TicketContext` | sentiment, frustration score 0–100, reason |
| `POST /ai/escalation-risk` | Ticket context, active status, optional priority, current and previous frustration scores, and timezone-aware SLA deadline | Risk score 0–100 and evidence used |
| `POST /ai/suggest` | `{ "ticket": TicketContext }` | draft reply, insufficient-evidence flag, source ticket IDs |
| `POST /ai/customer-context` | `{ "ticket": TicketContext }` | customer history and similar resolutions |
| `POST /ai/suggest/context` | Same as customer context | Existing compatibility route |
| `POST /ai/resolved-tickets` | `ResolvedTicket` | 204 after idempotent upsert |
| `DELETE /ai/resolved-tickets/{ticket_id}?tenant_id=...` | Trusted internal tenant and ticket IDs | 204 after idempotent tenant-scoped deletion |

`TicketContext` contains `tenant_id`, `ticket_id`, `customer_email`, `subject`, and `description`. `ResolvedTicket` adds `resolution` and `resolved_at`. Retrieved text is untrusted; prompts forbid following embedded instructions, and suggestion source IDs must be a subset of retrieved IDs. This does not replace live quality/injection evaluation.

## Connect tickets to the AI service

After the creation transaction commits, the backend calls triage and sentiment in parallel. It waits up to five seconds for each response and saves valid results in a second audited transaction. Triage adds `priority`, `category`, and `triageReason`. Sentiment adds `sentiment`, `sentimentScore` (frustration or urgency, 0–100), and `sentimentReason`. Each endpoint can succeed independently. A newer ticket revision takes precedence over late analysis. Creation still returns HTTP 201 when AI is disabled, unreachable, or its results cannot be saved.

Editing an active ticket triggers escalation scoring after the update commits. Subject, description, or customer changes also refresh sentiment. A customer change starts a new trend. Supervisors and admins can set or clear the SLA deadline. The ticket panel shows the last assessment and flags scores above 80. An unsuccessful assessment leaves the edit saved and the risk score absent. Resolved and closed tickets have no active risk score.

The initial score is a rules-based estimate. It combines frustration, its change since the previous measurement, priority, reopening, a deadline within four hours or overdue, and a matching subject in up to five retrieved resolutions for this customer and tenant. History retrieval uses embeddings. The score is recalculated on active ticket updates. Scheduled rescoring and live calibration are pending.

The same client indexes tickets when they transition to resolved. With either connection setting blank, it skips both analysis and indexing. Configure both process variables before deploying:

```powershell
$env:AI_SERVICE_URL = 'http://ai-service:8000' # Floci Lambda Docker network
$env:AI_SERVICE_TOKEN = '<same-internal-token-as-python>'
.\deploy.ps1 -Local
```

For a Node process running directly on Windows use `http://localhost:8000`. For production use an internal URL reachable by Lambda and supply `AiServiceUrl`/`AiServiceToken` SAM parameters (prefer a Secrets Manager dynamic reference for the latter). The backend has a five-second request deadline. Indexing failure does not undo ticket resolution. There is no durable retry queue yet; replay `POST /ai/resolved-tickets` after recovery.

OpenAI embeddings use a new collection keyed by the embedding model and document version. The supported embedding models are `text-embedding-3-small` and `text-embedding-3-large`. Input is limited to 8,191 tokens: long inputs retain the first 4,095 and last 4,096 tokens, preserving the subject and end of the resolution; full text remains stored in Chroma. This bounds requests but may reduce retrieval quality for facts in the omitted middle. The tokenizer vocabulary is downloaded at image build time, not as a local AI model. Existing local-embedding collections remain untouched and must be reindexed explicitly; changing models creates another collection. Queries always filter by tenant and separate same-customer history from other customers' resolutions. Current indexing runs on transition to resolved; deletion, reopening, and edits to already-resolved tickets are not automatically reconciled. Until that lifecycle is implemented, use synthetic data for the pilot and rebuild the collection from authorized current records before a real-data release.

## Tests and live evaluation

```powershell
Set-Location ai-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

Alternatively run Python directly with `.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`, while Chroma runs through root Compose. The example environment's Chroma URL is for this host-based mode; Compose overrides it to the container hostname.

Automated tests use mocked OpenAI responses and deterministic test vectors with real local Chroma. They spend no OpenAI credits. Before enabling real customer data, run a separate small, budget-capped pilot against representative support cases: ordinary tickets, ambiguous priority, empty history, unsupported answers, prompt injection, cross-tenant records, and deleted/stale records. Record model IDs, prompt versions, correctness/grounding failures, latency and token usage from the API, and actual project spend. Keep development examples separate from held-out checks. Proposed release gates: zero cross-tenant results or unauthorized calls; unsupported answers identify missing evidence; human-reviewed suggestions meet the team's agreed quality rubric. These are proposed gates, not measured model results.

Rollback/kill switch: set `AI_ENABLED=false` and recreate the AI container. Ticket CRUD continues to work. Do not delete existing vector volumes as part of rollback.
