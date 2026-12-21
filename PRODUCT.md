# NexusDesk

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Support agents work through incoming customer tickets. Supervisors set deadlines and review escalations. Administrators manage users. The first hosted version is a personal demonstration for visitors exploring the product with synthetic examples.

## Product Purpose

Help a support team decide which request to work on first, understand the customer's experience and bring the right context to a resolution. The agent remains responsible for the decision.

## Operating Context

A signed-in agent can create, filter, assign, annotate and resolve tickets. Teams can review simulated calls and audit events within their own organization. The public showcase introduces this workflow without revealing private tickets.

## Capabilities and Constraints

AI can suggest priority and category and assess sentiment and frustration. A rules-based score estimates escalation risk on active ticket edits. The AI service can retrieve same-customer history and similar past resolutions within a tenant. Ticket work must remain possible when AI is offline.

Keep public examples synthetic. Avoid invented performance claims. Live telephony and an agent-facing reply assistant are outside the current feature set. The hosted demo must coexist with the AWS and ChromaDB deployment path.

## Brand Commitments

Use the NexusDesk name. Joyce chose a light showcase and an interactive ticket queue with explanations of the AI assessments.

## Evidence on Hand

- [Current product capabilities](README.md)
- [AI service contracts and limitations](ai-service/README.md)
- [Ticket workspace](frontend/src/pages/TicketsPage.tsx)
- [Escalation rules](ai-service/app/agents/escalation_agent.py)

## Product Principles

- Explain the evidence behind each suggestion.
- Distinguish example data, model assessments and rules-based estimates.
- Keep customer and tenant data private.
- Preserve manual workflows when AI is unavailable.
