# Chat-with-Agents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chat surface + agent config + session history in Agent OS, driven by pluggable drivers (OpenAI-compatible, Hermes), chat-only v1, non-streaming, Agent OS-owned transcripts.

**Architecture:** New server modules (`agents.ts` configs, `sessions.ts` transcripts, `agent-tools.ts` native tools, `drivers.ts` inference) exposed through the existing single `route()` if-chain behind `authMiddleware`, persisted via the existing `Store` JSON pattern. New `Chat` and `Agents` surfaces fill the disabled sidebar CONNECTIONS items via the established surface seams. One tool-calling loop; native tools are the app's own read-only APIs, gated through `domain/core/policy.ts`.

**Tech Stack:** React 19 + TypeScript + Tailwind v4 + shadcn/ui (existing, no new deps), Express 5 on Node ≥24, vitest, JSON-file stores, fetch against OpenAI-compatible and Hermes HTTP APIs.

**Spec:** `docs/specs/2026-12-08-agents-chat-design.md` (read with `2026-12-08-agents-chat-deferrals.md` and `docs/notes/agent-runtime-landscape.md`; UI specifics from `docs/notes/chat-ui-ux-patterns.md`).

## Global Constraints

- No new npm dependencies; React 19, Tailwind v4, shadcn/ui, `react-markdown` + `remark-gfm` already installed.
- All new routes go through the single `route()` if-chain in `domain/app.ts` behind `authMiddleware`; the global mutex queue serializes them — a turn must complete or fail inside one request.
- Secrets stay in process env (`OPENAI_API_KEY`, `HERMES_TOKEN`, `HERMES_URL`, `HERMES_HOME`); never persisted, never returned to the client — only a set/unset boolean.
- Native tools are read-only; agent principals (`agent:<driver>:<profile>`) get read verbs only through `domain/core/policy.ts`; no write verbs in v1.
- Deletes route through the existing `trash` store, never hard-delete.
- Transcripts live under `data/state/` via `store.json<T>` (atomic temp-write + fsync); this amends `docs/reference/ingestion-contract.md` (Task 11) — ingested harness reading stays non-retaining.
- Obsidian-valid links only: source chips use vault-relative paths rendered through the app's existing note-opening navigation.
- Dark default via existing tokens (`src/styles/tokens.css`); no second palette.
- Every new surface id must be added to `SURFACES` (`src/app/navigation.ts`) and any test enumerating surfaces updated in the same commit.
- Server DTOs in `shared/types.ts`; every client API method gets a demo twin in `src/client/demo.ts` (`VITE_DATA_MODE=demo` must keep working).

## Review Focus

1. **Session/driver drift** — a session is driver-bound; if the session's `driver` snapshot no longer matches its agent's current driver, the turn must fail with 409 and the UI must say "starts a new session", not silently run on the new driver. (Pinned in Task 6 test.)
2. **Transcript replay cost** — OpenAI-compatible turns replay the full history; a session with hundreds of turns must not send an unbounded payload. Cap replay at the most recent 100 messages per turn. (Pinned in Task 4 test.)
3. **Fabricated citations** — source chips may only come from `ToolEvent`s of native tools that returned vault paths; a model hallucinating a path in reply text must not produce a chip. (Pinned in Task 10 test.)
4. **Key leakage** — driver error bodies from upstream providers can echo auth headers; server must map upstream 401/403 to a generic 502 "driver authentication failed" and log the body server-side only. (Pinned in Task 6 test.)
5. **Concurrent turns on one session** — the mutex serializes requests, but a client retry could double-apply a user message; turns must be idempotent per client-supplied `clientTurnId`. (Pinned in Task 6 test.)

---

### Task 1: Agent config store

**Files:**

- Modify: `shared/types.ts` (append types below)
- Create: `domain/agents/agents.ts`
- Test: `tests/agents/agents.test.ts`

**Interfaces:**

- Produces: `AgentDriver = "openai-compatible" | "hermes-cloud" | "hermes-local"`, `AgentToolId = "note_search" | "note_read" | "date"`, `AgentConfig = { id: string; name: string; driver: AgentDriver; model: string; baseUrl: string; systemPrompt: string; playbook: string; tools: AgentToolId[]; createdAt: string; updatedAt: string }` (baseUrl empty string for hermes drivers), class `Agents` with `list(): AgentConfig[]`, `get(id): AgentConfig | undefined`, `create(input: Omit<AgentConfig, "id" | "createdAt" | "updatedAt">): AgentConfig`, `update(id, patch: Partial<Omit<AgentConfig, "id" | "createdAt">>): AgentConfig` (throws 404 `ApiError`), `remove(id): void` (404 if missing). Persisted as `store.json<AgentConfig[]>("agents", [])`.

- [ ] **Step 1: Write the failing test** — create/get round-trip, `update` changes `updatedAt` and persists across re-instantiation (same data dir), `update`/`remove` on unknown id throw `ApiError` with status 404, `create` rejects empty `name` and rejects `driver: "openai-compatible"` with empty `baseUrl` (400).
- [ ] **Step 2: Run** `npx vitest run tests/agents/agents.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `domain/agents/agents.ts` following the construction pattern of `domain/tasks/tasks.ts` (class takes `Store` from `domain/core/store.ts`; validation via `required` helper style used in `app.ts`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: agent config store with validation`

### Task 2: Session + transcript store

**Files:**

- Create: `domain/agents/sessions.ts`
- Test: `tests/agents/sessions.test.ts`

**Interfaces:**

- Consumes: `Store` (Task-independent, existing).
- Produces: types `ChatSession = { id: string; agentId: string; agentName: string; driver: AgentDriver; title: string; providerThreadId: string | null; createdAt: string; updatedAt: string }` (the `driver` field is the drift snapshot per Review Focus 1), `ChatMessage = { id: string; role: "user" | "assistant"; content: string; model: string | null; toolEvents: ToolEvent[]; clientTurnId: string | null; createdAt: string }`, `ToolEvent = { tool: AgentToolId; input: unknown; sources: SourceRef[]; summary: string }`, `SourceRef = { path: string; label: string }`. Class `Sessions`: `list(): ChatSession[]` (newest first), `get(id)`, `create(agent: AgentConfig): ChatSession` (title = `""`, providerThreadId null), `appendMessages(sessionId, msgs: Omit<ChatMessage, "id" | "createdAt">[]): ChatMessage[]`, `rename(id, title)`, `setProviderThread(id, providerThreadId)`, `touch(id)`, `remove(id)` → moves the session and its messages into the existing trash flow (`TrashItem` shape extended by a `kind: "chat-session"` discriminator in `shared/types.ts`). Messages persisted as `store.json<Record<sessionId, ChatMessage[]>>("chat_messages", {})`.

- [ ] **Step 1: Failing test** — create → append → list ordering; `remove` writes a trash item and drops messages; `touch` bumps `updatedAt`; unknown ids 404.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** per `Store` pattern.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: chat session and transcript stores`

### Task 3: Native tools (read-only) + policy gating

**Files:**

- Create: `domain/agents/agent-tools.ts`
- Modify: `shared/types.ts` (nothing — types already in Task 2)
- Test: `tests/agents/agent-tools.test.ts`

**Interfaces:**

- Consumes: the same note-read and note-search internals the `/note/meta` GET and `/search/notes` GET handlers in `domain/app.ts` use (via `domain/workspace/files.ts` / search implementation — do not duplicate logic; extract-call or call the same functions).
- Produces: `AgentTool = { id: AgentToolId; description: string; parameters: Record<string, { type: string; description: string }> }`, `runTool(id: AgentToolId, input: unknown, ctx: { workspaceRoot: string; principal: string; gate: Gate }): Promise<{ summary: string; sources: SourceRef[]; content: string }>`. Behavior: `date` → current date in ISO + user locale, no gate call; `note_search` → query param, returns up to 10 `NoteSearchHit`s, `sources` = hit paths; `note_read` → path param, returns ≤8000 chars of the note, `sources` = [that path]. Every vault access goes through the existing gate with principal `agent:<driver>:<profile>`; read verb required — a principal without it throws the gate's 403. `AGENT_TOOLS` exported array (for the OpenAI tools parameter in Task 4).

- [ ] **Step 1: Failing test** — date returns today (inject a fixed clock); note_read on a fixture vault file returns content + one source; note_search finds a fixture hit; gate denial for a principal with no read grant throws; unknown tool id throws 400.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: native read-only agent tools behind policy gate`

### Task 4: Driver interface + OpenAI-compatible driver

**Files:**

- Create: `domain/agents/drivers.ts`
- Test: `tests/agents/drivers-openai.test.ts`

**Interfaces:**

- Consumes: Task 1 `AgentConfig`, Task 2 message types, Task 3 `runTool`/`AGENT_TOOLS`.
- Produces: `DriverTurnInput = { agent: AgentConfig; history: ChatMessage[]; userMessage: string; signal?: AbortSignal }`, `DriverTurnResult = { reply: string; toolEvents: ToolEvent[]; model: string }`, `runTurn(driver: AgentDriver, input: DriverTurnInput, deps: { fetchImpl?: typeof fetch; now?: () => Date }): Promise<DriverTurnResult>`. OpenAI-compatible behavior: `POST ${agent.baseUrl}/chat/completions` (baseUrl is the full root, e.g. `https://api.openai.com/v1`), body `{ model, messages: [system(systemPrompt + playbook), ...last 100 of history (Review Focus 2 cap), user], tools: AGENT_TOOLS in OpenAI function format when agent.tools non-empty }`, `Authorization: Bearer ${process.env.OPENAI_API_KEY}`. Tool-call loop: while response has `tool_calls` (max 6 iterations), execute via `runTool`, append tool results, re-request; collect `toolEvents`. Upstream 401/403 → throw `ApiError(502, "driver authentication failed")`; other non-2xx → `ApiError(502, "driver request failed")` with upstream body logged server-side only (Review Focus 4).

- [ ] **Step 1: Failing test** (mock `fetchImpl`): plain reply; tool-call loop executes `date` and returns toolEvents + final reply; replay cap — a 150-message history sends exactly system + last 100 + user in the request body; 401 upstream → 502 `driver authentication failed`; upstream error body never appears in the thrown error message.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: openai-compatible driver with tool loop`

### Task 5: Hermes driver (cloud + local)

**Files:**

- Modify: `domain/agents/drivers.ts`
- Test: `tests/agents/drivers-hermes.test.ts`

**Interfaces:**

- Consumes/Produces: same `runTurn` signature; `hermes-local` reads `HERMES_HOME`-adjacent config only via env (base URL `http://127.0.0.1` + Hermes' local port from env if provided), `hermes-cloud` uses `HERMES_URL` + `HERMES_TOKEN`. Behavior: on first turn `POST ${base}/api/sessions` → session id; `POST ${base}/api/sessions/:id/chat` with the message (Hermes owns context — history is NOT replayed, only the new user message); capture `X-Hermes-Session-Id` as `providerThreadId` (caller persists it via `Sessions.setProviderThread`). Subsequent turns include the stored provider thread id. Model field: agent.model passed through when Hermes accepts it, else Hermes default. Same 401→502 mapping.

- [ ] **Step 1: Failing test** (mock fetch): first turn creates upstream session and maps providerThreadId; second turn reuses it and does not resend history; toolEvents always empty (Hermes executes its own tools — surface its tool summary text as part of `reply`, no ToolEvent, no chips).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** (branch on driver inside `runTurn`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: hermes cloud/local driver`

### Task 6: HTTP routes

**Files:**

- Modify: `domain/app.ts` (route() branches; construct `Agents`, `Sessions`, tool deps in `createApp`), `shared/types.ts` (request/response DTOs)
- Test: `tests/agents/api-agents.test.ts`

**Interfaces:**

- Consumes: Tasks 1–5.
- Produces (all under `/api`, auth'd):
  - `GET /agents` → list; `POST /agents` → create; `PATCH /agents/:id` → update; `DELETE /agents/:id` → remove (agents with existing sessions: 409 unless `?force=1`, which also trashes sessions).
  - `GET /agents/keys` → `[{ driver, env: string, set: boolean }]` (openai-compatible→`OPENAI_API_KEY`, hermes-cloud→`HERMES_TOKEN`, hermes-local→`HERMES_TOKEN`; `set` = non-empty env value).
  - `GET /chat/sessions` → list; `POST /chat/sessions {agentId}` → create; `GET /chat/sessions/:id` → `{ session, messages }`; `PATCH /chat/sessions/:id {title}`; `DELETE /chat/sessions/:id` → trash.
  - `POST /chat/sessions/:id/turns {message, clientTurnId}` → `{ messages: [userMsg, assistantMsg] }`. Flow: load session + agent → drift check: `agent.driver !== session.driver` → 409 `driver-drift` (Review Focus 1) → dedupe: a stored user message with same `clientTurnId` (store `clientTurnId` on the message) returns the already-stored pair (Review Focus 5) → `runTurn` → persist user+assistant → return. `clientTurnId` required (400 if missing).

- [ ] **Step 1: Failing test** (supertest-style through the existing app test harness in `tests/client/api.test.ts` pattern, with drivers mocked via injected `fetchImpl`): full create-agent → create-session → turn happy path persists 2 messages; drift 409; duplicate `clientTurnId` returns identical messages without re-calling the driver; `/agents/keys` reports env set/unset without values; unauthenticated request → 401.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** branches in `route()`.
- [ ] **Step 4: Run** full suite `npx vitest run` — PASS (nothing existing regressed).
- [ ] **Step 5: Commit** `feat: agent and chat HTTP API`

### Task 7: Client API + demo twin

**Files:**

- Modify: `src/client/api.ts` (httpApi method group `agents` + `chat`), `src/client/demo.ts` (createDemoApi twin with seeded demo agent + one demo session using canned replies)
- Test: `tests/client/client-api.test.ts`

**Interfaces:**

- Produces: typed client methods mirroring Task 6 endpoints exactly (same names/paths/payloads), returning the shared DTOs. Demo twin: same signatures, in-memory, demo agent "Demo · openai-compatible", one seeded session; demo turn returns a canned Perplexity-style answer with two fake source chips pointing at demo workspace files.

- [ ] **Step 1: Failing test** — httpApi method set matches endpoint contract (assert paths/payload shapes); demo mode returns non-empty session list and a turn with sources.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: client api methods and demo twin for chat`

### Task 8: Surfaces wiring (Chat, Agents)

**Files:**

- Modify: `src/app/navigation.ts` (SURFACES + param handling: `sessionId` for Chat, `agentId` for Agents), `src/components/Sidebar.tsx` (enable the two CONNECTIONS items, move to a new "AGENTS" group per `wiki/10-life-os-surfaces.md`: Chat under Doing, Agents under System — final placement: both under one new "AGENTS" group in the sidebar WORKSPACE list), `src/App.tsx` (copy record, mount blocks, surfaceMemory/surfaceEpochs keys)
- Test: `tests/shell/navigation.test.tsx` (update any SURFACES enumeration)

**Interfaces:**

- Produces: surface ids `"Chat"` and `"Agents"` addressable via `?surface=Chat&sessionId=…` / `?surface=Agents&agentId=…`, Back/Forward-safe through the existing scheme.

- [ ] **Step 1: Failing test** — both surfaces normalize from URL, unknown ids ignored, hrefFor round-trips.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** full suite — PASS.
- [ ] **Step 5: Commit** `feat: chat and agents surfaces wired into shell`

### Task 9: Agents surface (cards + editor + key status)

**Files:**

- Create: `src/components/Agents.tsx`, `src/components/agents.css`
- Modify: `src/App.tsx` (mount)
- Test: `tests/agents-ui.test.tsx`

**Interfaces:**

- Consumes: Task 7 client methods, Task 8 surface params.
- Produces: grid of agent cards (name, driver badge, model, tool count, last-used not tracked in v1 — omit) → editor form (name, driver select, baseUrl shown only for openai-compatible, model, systemPrompt textarea, playbook textarea, tool checkboxes from a static list, read-only key-status row per driver with set/unset from `/agents/keys`); Duplicate and Delete (with confirm; 409 from server surfaces "has sessions" dialog with force option); "New session" button on a card navigates to `?surface=Chat&sessionId=<new>`.

- [ ] **Step 1: Failing test** — renders cards from mocked api; editor creates via api and navigates; key status shows "set"/"not set" and never an env value; driver switch to openai-compatible with empty baseUrl disables save.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** (shadcn primitives: card, dialog, input, select, checkbox; colocated css per house pattern).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: agents surface with editor and key status`

### Task 10: Chat surface (rail, thread, composer, cards)

**Files:**

- Create: `src/components/chat/Chat.tsx`, `src/components/chat/chat.css`
- Modify: `src/App.tsx` (mount)
- Test: `tests/agents/chat-ui.test.tsx`

**Interfaces:**

- Consumes: Task 7 client, Task 8 params, existing `NoteSearchHit` navigation for chips.
- Produces (layout per `docs/notes/chat-ui-ux-patterns.md` takeaways 1–5, 7, 12): left session panel 248px (collapsible; `Sheet` <1280px; full-screen list <768px), reading column max 720px centered; panel = New-chat button, search input, sessions grouped Today/Yesterday/Previous 7 days, rows with auto-title (first ~8 words of first user message, set client-side on first send), hover `⋯` Rename/Delete (always visible on touch widths; Delete → confirm → trash). Composer: docked card at column width, autogrow to ~8 lines, agent chip left (opens agent picker: agents list; choosing a different-driver agent while a session is open shows "Starts a new session" and does it), model chip right, send button; Enter sends, Shift+Enter newline. Messages: user = subtle right bubble (max 80%); assistant = Perplexity-style card (spec decision 12): model label header, markdown body (`react-markdown` + `remark-gfm`, code blocks with header + copy button, tables `overflow-x-auto`), source chips row rendered ONLY from `toolEvents[].sources` (Review Focus 3 — never from reply text); no chips row when no sources. Turn states: optimistic user message + pending card ("Working…") → result replaces card → error card with Retry; disabled send while a turn is pending.

- [ ] **Step 1: Failing test** — send flow appends optimistic user message then assistant card from mocked api; chips render from toolEvents sources only (reply text containing a path produces no chip); grouped session list ordering; rename/delete call api and update list; agent picker driver-switch confirms new session; composer disabled during pending turn; Enter/Shift+Enter behavior.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** full suite — PASS.
- [ ] **Step 5: Commit** `feat: chat surface with session rail and answer cards`

### Task 11: Contract amendment + env docs

**Files:**

- Modify: `docs/reference/ingestion-contract.md` (add dated section: Agent OS-owned chat sessions store transcripts under `data/state/chat_messages.json` + `chat_sessions.json` by user decision 2026-12-08; ingestion readers remain non-retaining), `.env.example` (`OPENAI_API_KEY=` with comment), `docs/reference/api.md` (endpoint table additions), deferral doc unchanged
- Outside repo (manual, not a code task): `wiki/01-product.md` sole-backend note and wiki index already carry the research; amend wiki/01's "Hermes is the sole agent backend" line with a dated pointer to the spec.

- [ ] **Step 1: Amend docs as above.**
- [ ] **Step 2: Run** full suite + `npm run build` — PASS.
- [ ] **Step 3: Commit** `docs: amend ingestion contract for owned chat transcripts, env docs`

---

## Execution notes

- Tasks 1–5 are backend and mostly sequential (2 depends on 1's types; 4–5 depend on 1–3). Tasks 6–7 unblock 8–10. Task 9 and 10 are independent of each other once 8 lands.
- Review Focus items 1, 4, 5 are pinned in Task 6's tests; 2 in Task 4; 3 in Task 10.
- Worktree: execute on branch `Agents` (already pushed); a fresh `superpowers:using-git-worktrees` checkout may be created from it at execution time.
