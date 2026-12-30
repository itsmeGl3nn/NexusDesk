# NexusDesk interactive hybrid RAG showcase

Option B selected by Joyce · 2026-12-30 · [Implementation plan](../plans/2026-12-30-hybrid-rag.md)

## The experience

Visitors open **AI demo** in the existing guest workspace, select a fictional request and explicitly choose **Show suggested reply**. The result shows up to three previous fixes, the matching evidence and an unsent draft with clickable source references. A label distinguishes live generation, a saved result and a prewritten example. No calls on page load, selection, ticket edits, health checks or CI.

The three cases are a payment failure with E4021, a sign-in problem described in different words, and an unrelated question with insufficient evidence. Visitors can switch cases and inspect sources. No free text, uploads, ticket IDs, editing, sending or automatic actions. Guest tickets never become part of a prompt or index. Replace the ambiguous “AI off” label with “AI demo uses sample tickets only”. The existing health flag continues to describe AI on guest tickets, which stays disabled.

## Approaches

| Choice | Reason |
| --- | --- |
| Public interactive example using fixed cases | Selected. A recruiter can try it directly. Restrict possible inputs, share safe results and bound provider usage globally. |
| Private command and published screenshots | Simpler spending control, but visitors cannot interact with results. Keep a prewritten fallback for unavailable service. |
| Native PostgreSQL full-text search + pgvector + RRF | Selected for Supabase Free. A code-match rule handles identifiers. This uses PostgreSQL `ts_rank_cd`, distinct from BM25. |
| Python BM25 or separately hosted neural reranking | Additional dependencies and deployment work for a small corpus. Reconsider only if evaluation justifies it. |

## Public and private boundaries

Use the current [guest deployment](../../public-deployment.md) with Vercel, the existing Supabase Edge Function and PostgreSQL. No second service or Chroma dependency. Keep the private FastAPI/AWS path unchanged. Guest AI indexing stays excluded by [the existing migration](../../../supabase/migrations/20261229234402_guest_guardrails.sql). Keep the public frontend free of keys.

The only new browser operation is `POST /api/showcase` with exactly one allowlisted `caseId`. Require the normal origin checks, workspace header and a valid unexpired guest cookie. Authenticate before cache reads. Reject extra fields, arbitrary prompts and URL parameters. Use the server's immutable fixture text. Never forward browser headers, guest details or workspace content to a model. Return only safe synthetic IDs, titles, fixes, match explanations and validated draft text.

Use a dedicated small synthetic corpus under the private `nexus` schema. This avoids guest-role access to real resolution tables, changing triggers or establishing a new tenant login. Use private functions scoped to that corpus, a fixed search path and explicit grants. Only the operator seeds data. Public requests cannot index, select a tenant, change ranking parameters or choose a model.

## Retrieval and evidence

Prepare 16 short fictional fixes and 12 labeled evaluation queries covering exact codes, paraphrases, mixtures and absent evidence. Embed these once in bounded batches including the three public queries. Store 1,536-dimensional vectors with their fixture version. Reject stale, missing or mismatched vectors for dense search. No embedding API calls from public traffic. For a small corpus, exact cosine search is sufficient.

Retrieve up to 10 results per branch. Use `simple` full-text search with OR across normalized terms and cosine distance for semantic matches. Fuse by unique fix ID. Each one-based rank contributes `1 / (60 + rank)`, with zero for an absent rank. Break ties by ID. Promote a complete matching error code ahead of other hits, preserving fused order inside each group. E4021 never matches E40210. Show the best three. A single fictional corpus needs no customer history lookup. Keep the private service's existing two customer groups untouched. See [Supabase hybrid search](https://supabase.com/docs/guides/ai/hybrid-search).

The unrelated example is explicitly marked as having no approved evidence. Display an explanation and skip generation. For the other cases, require at least one approved relevant fix among the retrieved results before generation. Submit only approved matches from the top three. Validate the structured answer, reject missing or invented citations and honor insufficient evidence. Render plain text. Highlight the distinction between pre-labeled examples and general relevance detection. No claim that citation membership proves factual accuracy.

## Model choices

| Operation | Model or method | Usage |
| --- | --- | --- |
| Seed documents and queries | [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small) | Operator only, up to 8 texts and 4,000 tokens per batch |
| Draft reply | [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna), structured output, reasoning effort none | At most one request on a cache miss |
| Search, fusion, reranking and citation validation | PostgreSQL and TypeScript | No paid calls |
| Private triage, sentiment and agent chat | Luna is a possible replacement for the [retiring default](https://developers.openai.com/api/docs/deprecations) | Separate work, disabled in public demo |
| Escalation, routing and analytics | Existing rules or deterministic queries | Outside this release |

## Strict usage limits

- Paid access defaults off. Require a dedicated OpenAI project or key with a confirmed enforced USD 1 monthly ceiling and a server-only enable switch. If unavailable, use prewritten examples. [Provider enforcement can lag](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform). Never put the key into Git, the browser or CI.
- Share **4 attempts per UTC minute and 10 per UTC day** across all showcase generation and operator indexing, including failures. Reserve in Postgres before each call, atomically, using database time and `nexus.reserve`. Denial rolls back both buckets. Fail closed on quota errors. No automatic retries. A new cookie or worker cannot reset global limits.
- Allow at most one paid generation attempt per case per UTC day across all visitors. Claim the case and reserve quota in the same transaction. Commit before making a provider request. Serve a validated cached result for the matching day and version, otherwise show a labeled fallback while another request is pending or after failure. No quota charge on a cache hit. A version change invalidates content without resetting the day's attempt. Two answerable cases mean at most two public generations per day.
- Keep generation under 4,000 input tokens including evidence and instructions, 500 output tokens and an 8-second provider timeout. No extra tools. The operator batches unchanged records only when a version must be rebuilt. Four short seed batches plus two drafts use six of ten slots. At published standard prices, these six calls at the token limits cost approximately USD 0.00162 before any other usage. Verify pricing and model access at activation.
- Keep one row per case for the current result and claim. Store no guest data. On missing secrets, unavailable storage, quota exhaustion, invalid output or timeouts, retain a useful sample labeled “Prewritten example”. No claims of live generation on fallback. The off switch blocks all new paid requests.

## Evidence and release

Test with fake provider responses and local Supabase. Verify two workers competing for one slot, cache behavior across sessions, unauthorized requests, citation checks, guest isolation, failure recovery and mobile layout. Compare keyword, dense, fused and reranked results using Recall@3 and MRR@3 on answerable queries. Show unmatched cases separately. Evaluate ranking before the approved-source filter and report regressions. Demonstrate an error code and a paraphrase with actual synthetic results. Never report mock-vector scores as retrieval quality.

Roll out disabled first. Check real model access only after limits are active and activation is authorized. Keep the prior guest workflow usable even when the showcase is unavailable. This is a design and execution plan. Deployment, paid calls and changes to the private AI service are outside the planning request.
