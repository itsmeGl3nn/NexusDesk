# Choosing a lightweight OpenAI model for NexusDesk

**Pilot [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) for private ticket analysis.** It supports Structured Outputs on the Responses API and targets focused, high-volume work. [OpenAI recommends Luna](https://developers.openai.com/api/docs/deprecations) to replace the [current default](../ai-service/app/config.py), `gpt-4.1-mini`, before its January 14, 2027 shutdown. Skip `gpt-5.4-nano` too. It retires April 1, 2027.

The [public guest beta](../backend/src/demo/router.ts) stores tickets in Supabase and reports `aiEnabled: false`. Its [ticket handler](../backend/src/demo/tickets.ts) never calls the Python AI service. Changing the private model leaves guest behavior unchanged.

## Cost per 1,000 new tickets

The [backend](../backend/src/module/ticket/ticket.ai.ts) requests triage and sentiment in parallel. At 500 uncached input tokens and 100 billable output tokens per call, 2,000 calls use 1 million input and 200,000 output tokens. These December 2026 estimates use standard USD rates and exclude embeddings, edits, chat and drafts.

| Model | Input / 1M | Output / 1M | Total | When to use |
|---|---:|---:|---:|---|
| [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | $0.10 | $0.50 | **$0.20** | First pilot |
| [GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) | $0.40 | $1.60 | $0.72 | Existing baseline until shutdown |
| [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) | $0.75 | $4.50 | $1.65 | Fallback with reasoning off by default |
| [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | $1.00 | $5.00 | $2.00 | Compare if reply quality falls short |

## Before switching

1. Set `OPENAI_MODEL=gpt-6-luna` for the pilot and pass `reasoning={"effort": "none"}` explicitly to [`responses.parse`](../ai-service/app/services/openai_service.py) for Luna. Changing only the model leaves [Luna at medium effort](https://developers.openai.com/api/docs/models/gpt-6-luna). [Reasoning tokens](https://developers.openai.com/api/docs/guides/reasoning) count toward both cost and the [800-token cap](../ai-service/app/config.py).
2. Replay a small labeled set of synthetic tickets. Measure missed urgent cases, category and sentiment accuracy, frustration score error, invalid or incomplete responses and actual token spend. Check how often **both** results arrive within the [backend’s five seconds](../backend/src/module/ticket/ticket.ai.ts), even though the [provider timeout is 15 seconds](../ai-service/app/config.py). Record p95 latency and timeouts separately.
3. Check [chat](../ai-service/app/routers/chat.py) and [drafts](../ai-service/app/routers/suggest.py) for unsupported claims before changing the shared model. Keep [embeddings](../ai-service/app/services/openai_service.py) separate. Review score changes because [escalation rules](../ai-service/app/agents/escalation_agent.py) use priority and frustration.

Keep [`text-embedding-3-small`](https://developers.openai.com/api/docs/models/text-embedding-3-small) for resolution search. Its standard rate is $0.02 per million input tokens. No live OpenAI calls were made for this comparison. Ticket quality and latency remain unmeasured.
