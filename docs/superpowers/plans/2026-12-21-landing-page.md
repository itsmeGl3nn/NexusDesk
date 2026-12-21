# NexusDesk landing page implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish the approved light preview at the public root in both deployment profiles.

**Architecture:** A React route owns a local sample ticket selector and evidence view. The application continues to authorize all workspace routes independently.

**Tech Stack:** React, Vite, TypeScript, React Router, Lucide and locally served variable fonts.

**Spec:** [Landing page design](../specs/2026-12-20-landing-page-design.md)

## Global Constraints

- Work directly in `D:\NexusDesk` without staging, commits, pushes, branches or worktrees. Preserve existing work.
- Mirror the approved Impeccable revision at all sizes. Keep all examples synthetic. No calls to a database, API, tracker or remote font server from the public example.
- Retain `/login`, the protected workspace and existing authentication behavior. No public registration.

## Review Focus

- Switching between examples resets the highlight and updates all explanations.
- Each selected insight highlights supporting evidence, including when using a keyboard.
- Small screens show the whole message and explanations without horizontal scrolling.
- The public sample works with a disconnected backend and never spends credits.
- Authenticated visitors can open the dashboard. Anonymous visitors can try the workspace immediately without credentials.

---

### Task 1. Interactive landing page

**Files:** Modify `frontend/src/App.tsx`, `frontend/index.html` and frontend package manifests. Add `frontend/src/pages/LandingPage.tsx`, `frontend/src/components/landing/TicketDemo.tsx`, `frontend/src/components/landing/samples.ts`, `frontend/src/pages/landing.css` and `frontend/scripts/landing.test.mjs`. Use Fontsource variable packages for Bricolage Grotesque and Hanken Grotesk or include local files with their licenses.

**Interfaces:** `LandingPage({signedIn}: {signedIn: boolean})` renders the hero, demo, handoff history and links. `TicketDemo` consumes three typed examples and handles the selected ticket and evidence within the page. Do not load protected data.

- [ ] Add a failing render and interaction test. Assert `heading === 'Which ticket comes first?'`, that “Double charge” changes the priority to “High”, negative sentiment selects the receipts phrase and the third example shows 4/100. Verify sign-in and dashboard links, and assert zero outbound requests.
- [ ] Run `node frontend/scripts/landing.test.mjs` before implementation. Expect a missing page or interaction.
- [ ] Build the approved light ticket queue. Retain its blue underlined headline, linked highlights, similar-resolution disclosure, role-neutral workflow, keyboard controls and responsive stacking. Label rules-based estimates and sample data. Replace preview-only sign-in notices with real navigation.
- [ ] Run `npm --prefix frontend test`, `npm --prefix frontend run build` and the focused landing test. Verify at 1440, 850 and 390 pixels, across all sample states, with motion reduced, keyboard focus, deep links and no horizontal overflow. Hand over the visual review and code review before completion.

### Task 2. Guest workspace for initial testing

Joyce requested testing without sign-in. This supersedes the earlier anonymous sign-in buttons. Only edit frontend files. Keep the public landing page, remove all anonymous sign-in prompts there and make both prominent links say “Try workspace” or “Try the workspace”. Open the actual React ticket workspace with no authentication step at `/try/tickets`. Preserve the direct login route for real accounts and authentication on every operational workspace route. Keep the signed-in dashboard link.

- [ ] Add failing tests for guest navigation, local ticket, note and call operations, audit history, reset and isolation. Then implement the trial in the existing frontend build using the same workspace components and synthetic examples. Show a clear sample-data indicator, an exit to the public home and a reset option. Keep trial state in this tab only, surviving refresh. Provide a usable layout on mobile and desktop. Avoid nonfunctional controls and remote avatars in trial mode.
- [ ] Isolate guest routes, services and identity from real sessions. A fresh document with a fixed `/try` basename is one option. Guest operations never send API requests, create credentials, read real workspace data or call a live model. Never add anonymous access to protected API routes. Show sample assessment results only as examples, clear stale results on edits. Reuse the ticket forms and filters, editable deadlines and status, notes, simulated calls, and audit pages. Keep backend and real sign-in unchanged.
- [ ] Run frontend tests, production build and real browser checks. Verify both home actions, direct trial links, no login prompt, create and update, notes, calls, audit, reload, reset, and exit. Confirm no external or API traffic in guest mode and that `/tickets` still requires authentication. Check mobile and keyboard use. Record evidence in the report.
