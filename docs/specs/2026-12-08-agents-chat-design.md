# Agent OS Chat — chat with agents, configure them, check session history

Status: proposed design for approval. User confirmed the scope in the grilling interview (rounds 1–3, 2026-12-08); implementation is NOT authorized by this document. Date: 2026-12-08.
Baseline: canonical `/opt/data/agent-os/starter`, branch `Agents`, commit `5a1073d`. Deferrals live in `2026-12-08-agents-chat-deferrals.md` beside this file. Runtime landscape research: `docs/notes/agent-runtime-landscape.md` (copied from `wiki/14-agent-runtime-landscape.md` per project rule).

## Intent and established requirements

Give Agent OS a chatbot-style surface where the user talks to agents, configures them, and browses session history. Agents are pluggable: major inference providers and agent harnesses become drivers. Two agent kinds exist side by side from v1:

1. **Config-driven agents** — a stored config record (driver + model + base URL + system prompt + playbook references + settings) executed inside the Agent OS backend.
2. **Account-proxy agents** — existing account agents (Hermes cloud, Hermes local) driven through their verified APIs.

A user who only brings an API key still gets agent features **built into the app** — native tools and prompt-level playbooks. No MCP import, no mirroring of external skill systems.

Chat-only in v1: agents answer in the chat window. The driver interface carries tool-hook plumbing, but nothing inside Agent OS is wired to agent hands yet. Non-streaming (send → wait → full reply), with explicit upgrade intent to SSE streaming. Agent OS owns every transcript in its own store; the Agents page shows per-driver key status read-only (env-only keys in v1).

## Decisions confirmed by the user

| #   | Decision           | Choice                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Agent abstraction  | Both kinds (config-driven + account-proxy)                                                                                                                                                                                                                                                                                                                                                                          |
| 2   | App interaction    | Chat-only v1; tools acting on Agent OS deferred                                                                                                                                                                                                                                                                                                                                                                     |
| 3   | Transport          | Non-streaming, upgrade intent, deferred-not-rejected                                                                                                                                                                                                                                                                                                                                                                |
| 4   | History ownership  | Agent OS stores all transcripts; provider thread ids kept as expiring cache keys (`{adapter_id, provider_thread_id, retention_expires_at}`)                                                                                                                                                                                                                                                                         |
| 5   | Built-in skills    | 2–4 native tools behind existing grants/policy + prompt-level playbooks; full in-app skill system deferred                                                                                                                                                                                                                                                                                                          |
| 6   | v1 drivers         | OpenAI-compatible (key + base URL; covers OpenAI, OpenRouter, Groq, Ollama, vLLM) + Hermes (cloud + local)                                                                                                                                                                                                                                                                                                          |
| 7   | Wiki conflicts     | Explicitly overturn "Hermes is the sole agent backend" (`wiki/01-product.md`) and amend "no raw transcripts on disk" (`docs/reference/ingestion-contract.md`) — transcripts allowed for Agent OS-owned chat sessions only; ingested-harness reading stays non-retaining                                                                                                                                             |
| 8   | Key storage        | Env-only interim (`OPENAI_API_KEY`, existing `HERMES_TOKEN`/`HERMES_URL`); UI shows set/unset status; real storage solution deferred to VPS migration                                                                                                                                                                                                                                                               |
| 9   | Session model      | Session bound to one driver for its life; model/settings switch freely within a driver; driver switch = new session; T3-Code-style lossy agent handoff deferred                                                                                                                                                                                                                                                     |
| 10  | History management | List, open, delete (routed through existing `trash.json` store); fork deferred                                                                                                                                                                                                                                                                                                                                      |
| 11  | Artifact workflow  | This spec + deferral doc on branch `Agents`, PR to `main`; no implementation until separately approved                                                                                                                                                                                                                                                                                                              |
| 12  | Message rendering  | Perplexity-style: agent answers render as cards with source chips; user messages as subtle right-aligned bubbles. Chips link to vault files the agent actually read via native tools (Obsidian-valid references); turns without tool use render the same card without chips — citations are never fabricated. User picked this over the recommended Claude-style rows after reviewing rendered mockups (2026-12-08) |

## v1 scope (effort-rated; confirmed in interview)

| Group          | Item                                                                                                                                                              | Effort |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Infra          | Transcript store (JSON-file store per existing `Store` pattern) + contract amendment                                                                              | S      |
| Infra          | Env-only key handling + status display                                                                                                                            | S      |
| Drivers        | OpenAI-compatible client (non-streaming, full replay)                                                                                                             | S      |
| Drivers        | Hermes driver (cloud + local, non-streaming via `/api/sessions` + `/chat`)                                                                                        | S      |
| UI             | Chat surface (fills the disabled "Chat" sidebar item)                                                                                                             | S      |
| UI             | Agent config page (fills the disabled "Agents" sidebar item)                                                                                                      | M      |
| UI             | Session-history browser                                                                                                                                           | S      |
| Agent features | 2–4 native tools (e.g. vault note read/search, web search, date) behind `domain/core/policy.ts` grants; one shared tool-calling loop, tools are the app's own API | M      |
| Agent features | Prompt-level playbooks (text injected into system prompt)                                                                                                         | S      |

## Approaches considered and selected

1. **Hermes-only backend (wiki status quo)**: rejected — the user explicitly chose "both and all" pluggability; Hermes becomes the strongest driver, not the sole backend.
2. **Provider-native thread storage as source of truth**: rejected — research shows only OpenAI Conversations and Gemini Interactions are durable; Anthropic and the OpenAI-compatible tier are stateless. Canonical transcript must be client-owned uniformly.
3. **Streaming from day one**: rejected for v1 — every driver then needs stream normalization against a single-mutex JSON `route()` dispatcher that has never carried a non-JSON path. The driver interface is shaped as an event list (`sendTurn → events`) so streaming is an upgrade, not a rewrite.
4. **Mid-session driver switching (T3-Code-style)**: verified feasible (lossy budgeted handoff + read-history tool) and deferred — it is a context-budgeting feature deserving its own decision round.
5. **Skill files / skill marketplace / MCP import for bare-API agents**: rejected in v1; native built-in tools + prompt playbooks deliver the same value with no new format.

## Integration points (from codebase survey)

- Surfaces: `SURFACES` in `src/app/navigation.ts`, `Sidebar.tsx` (disabled CONNECTIONS items "Chat"/"Agents" already exist), copy + mount block in `App.tsx`, client methods in `src/client/api.ts` + demo twin in `src/client/demo.ts`.
- Server: new module classes (pattern: `domain/tasks/tasks.ts`), branches in the single `route()` if-chain, DTOs in `shared/types.ts`.
- Permissions: native tools gate through `domain/core/policy.ts` grants with `principal: agent:<driver>:<profile>`; write verbs stay fail-closed.
- Execution seam: driver registry parallels the existing `WorkAdapter` seam; the simulated adapter stays untouched.
- Persistence: transcripts under `data/state/` via `store.json<T>` (atomic temp-write + fsync); deletes route through `trash`.
- Tests: `tests/shell/navigation.test.tsx`, `tests/client/api.test.ts` and any test enumerating `SURFACES` must gain the new surface ids.

## Out of scope for v1

Everything in the deferral doc. Nothing in this document authorizes: streaming SSE, agent tools writing to Agent OS, the in-app skill system, Anthropic/Gemini/Agents-API/Managed-Agents drivers, Codex/Claude Code local drivers, session fork, mid-session driver handoff, or the real key-storage solution.
