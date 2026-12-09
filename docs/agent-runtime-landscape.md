# Agent runtime landscape — programmatic chat backends

Research brief, 2026-12-08. Scope: what a web app backend (Agent OS) can call programmatically to run an agent turn and keep a conversation. Prices and model names change; API *shape* and history semantics are the durable part.

Evidence labels follow the wiki vocabulary: **Verified** = read in vendor documentation or installed source during this research; **Source-inspected** = seen in source but not exercised against a live endpoint. Nothing here was executed against a provider in this pass.

## The one distinction that matters

Every option answers one question differently: **who owns the transcript, and for how long.**

- **Provider-owned, durable** — you keep an id and the provider keeps the messages (OpenAI Conversations, Gemini Interactions, Hermes sessions, LangGraph threads, Managed Agents sessions, Codex threads).
- **Provider-owned, ephemeral** — the server holds history as a *latency cache* that expires (Anthropic message threads; OpenAI responses default to 30 days).
- **Nobody owns it** — the call is stateless and your app must resend or persist history (OpenRouter, Groq, Ollama, vLLM, raw Messages/Chat Completions).

A driver abstraction that conflates these will either lose conversations or duplicate them.

---

## Tier A — inference providers

| Provider | What you get | You must host | Auth | Resumable history via API |
|---|---|---|---|---|
| **OpenAI** | Responses API with `store` + `previous_response_id` chaining, or a **Conversations** object passed as `conversation` — a durable id reusable across sessions and devices; conversation items are exempt from the 30-day response TTL.[1] Chat Completions remains stateless and OpenAI's docs steer new work to Responses;[1] the Assistants API shut down 2026-08-26.[28] | App backend only | API key (org/project scoped) | **Yes** — Conversations = durable; bare responses = 30 days by default, `store:false` to opt out |
| **Anthropic** | Messages API, stateless by design — you resend the full transcript each call.[3] **Message threads** (beta header `message-threads-2026-08-12`) let you send only new messages by referencing the previous response id, but a thread expires 5 minutes after its last request and is deleted within 1 hour; there is no API to list or read threads, and a continue returns 404 once it is gone.[2] | App backend only | `x-api-key`, or Bedrock / Vertex / Foundry | **No durable history.** Threads are a TTFT cache, not storage — the docs say your app stays the source of truth and you must build the replay path.[2] |
| **Google Gemini** | **Interactions API**: one `Interaction` per turn, `previous_interaction_id` to continue, `interactions.get` / `interactions.list`, SSE streaming resumable with `last_event_id`, `store=false` for stateless.[4] Stored interactions live 7 days on the Gemini platform.[5] | App backend only | API key, or Vertex/ADC | **Yes, 7 days** — a real session record with execution steps, not just a cache |
| **OpenRouter** | OpenAI-compatible Responses and Chat Completions across many models. Responses is **stateless only**: `store:true` or a non-null `previous_response_id` is rejected with HTTP 400.[6] | App backend only | Bearer API key | **No** |
| **Groq** | OpenAI-compatible Chat Completions and a beta Responses API. Responses does not support stateful conversations; no `previous_response_id` / `store`.[8] | App backend only | Bearer API key | **No** |
| **Ollama** | `/api/chat` with a caller-supplied `messages` array; OpenAI-compatible `/v1` routes. Documented: Responses requests are stateless, `previous_response_id` and `conversation` unsupported; the server keeps no conversation state.[9] | The model server (laptop/GPU host) | None locally; API key for Ollama cloud | **No** |
| **vLLM** | `vllm serve` exposes `/v1/chat/completions`, `/v1/completions`, Responses and batch routes. Stateless for history; the `session_id` request field is a stable identity for related requests (routing/prefix-cache affinity), **not** stored history.[10] | GPU server + model weights | Optional server API key | **No** |

**Tier A read:** only OpenAI (Conversations) and Gemini (Interactions) sell you storage. Everything else — including Anthropic, the vendor most people assume is symmetric with OpenAI — makes you the database.

---

## Tier B — agent harnesses (loop + tools run somewhere you control)

| Harness | What you get | You must host | Auth | History API? |
|---|---|---|---|---|
| **OpenAI Agents SDK** | `Runner.run(agent, input, session=...)` with pluggable sessions: `SQLAlchemySession` (Postgres/MySQL/SQLite), `OpenAIConversationsSession`, plus other backends. Session objects replace manual `to_input_list()` bookkeeping.[11] | Your process **and** a database — unless you delegate to `OpenAIConversationsSession`, which borrows the provider store | Model-provider key; OpenAI key for the Conversations-backed session | **Library-level, resumable if persisted.** `session_id` is yours; there is no hosted thread API unless you picked the OpenAI-backed session |
| **Claude Agent SDK** | `query()` yields a message stream; `ResultMessage.session_id`; resume with `resume=<id>`; `fork_session()` branches history (optionally `up_to_message_id`) into a new session id.[12] Sessions are transcripts on disk, one `.jsonl` per session | Your process (SDK drives the `claude` binary) + local disk | Claude subscription login **or** API key | **Yes, but local**: ids resume from disk anywhere on the machine; no HTTP endpoint to list or read sessions |
| **Codex CLI (`codex app-server`)** | JSON-RPC 2.0 over stdio / WebSocket / unix socket with three primitives — **Thread**, **Turn**, **Item**. `thread/start`, `thread/resume`, `thread/fork`, `thread/list`, `turn/start`, streamed `turn/started` / `item/*` / `turn/completed` notifications, plus approval requests. Explicitly built to power rich UIs (the VS Code extension uses it); the TS/Python SDKs are thin clients over it.[13][14] | Your machine; spawn the process, keep its thread store | ChatGPT login or API key | **Yes** — threads persist locally (SQLite), listable and resumable by id |
| **OpenClaw** (open-source personal-agent gateway) | One long-lived gateway process: WebSocket RPC control plane (`sessions.*`, `chat.send`/`chat.abort`, `agent`, approvals, `exec.approval.resolve`) **and** OpenAI-compatible HTTP on the same port (`/v1/models`, `/v1/chat/completions`, `/v1/responses`, `/v1/embeddings`). Agent runs are serialized per session key ("session lane").[15][16] | The gateway process (Node), its channels and state | Shared-secret token/password, or trusted-proxy mode; loopback by default | **Yes** — session control and a session-list bootstrap are part of the RPC surface.[16] Also reachable through the OpenAI-compatible routes |
| **smolagents** | `agent.run(task, stream=..., reset=False)`; `AgentMemory` holds the system prompt and every step; streaming yields step objects.[17] | Your process | Any model provider key | **No** — memory is in-process; the docs say to persist `get_full_steps()` yourself and rebuild context |
| **Pydantic AI** | `message_history=` on `run`/`run_stream`, `conversation_id` surfaced on the result, a `ConversationStore` protocol (five primitives) for app-owned storage, and AG-UI / Vercel AI adapters for UI streaming. Its server-side surfaces are explicitly stateless: a run is reconstructed from the history in the request.[18] | Your process + your store (or Temporal/DBOS for durability) | Any model provider key | **Library-level.** Ids and serialization are provided; persistence is your job |
| **LangGraph** | Graph runtime with checkpointer + `thread_id`; OSS for durable execution and human-in-the-loop; the LangGraph/LangSmith **Agent Server** exposes `threads.create`, `POST /threads/{id}/runs/stream`, run join, and thread streaming that is resumable from the last event id or a checkpoint.[19][20] | OSS: your process + checkpointer DB. Agent Server: a deployed server (LangSmith or self-hosted) | Server-level auth for the API; model keys for the graph | **Yes** when you run the Agent Server (threads, state, checkpoints); OSS gives you the same via the checkpointer |

---

## Tier C — existing user-account agents

| Agent | Programmatic path | You must host | Auth | History API? |
|---|---|---|---|---|
| **OpenAI — Codex harness, managed** | **Agents API** (public beta since 2026-09-10): `POST /v1/agents/sessions` with `OpenAI-Beta: agents=v1`; concepts are Agent / Environment / Session / Events. OpenAI runs the Codex harness, compaction, recovery and optionally the sandbox; you stream events or take webhooks, send follow-up tasks, steer mid-turn, resume.[21][22] | App backend (or a self-hosted sandbox executor) | **API key** with `api.agents.read`/`write` + `api.responses.write` — not a ChatGPT subscription | **Yes** — durable sessions; US-only residency, not ZDR-eligible[21] |
| **OpenAI — Codex cloud on a ChatGPT plan** | Private `chatgpt.com/backend-api/wham` endpoints (task list/detail/create, environments) used by OpenAI's own CLI. Third-party notes describe it as private and able to change without notice; treat as unsupported.[32] | — | ChatGPT plan session | Exists but **unsupported**; do not build on it |
| **Anthropic — Claude Code** | `claude -p` headless: `--output-format json` (result, `session_id`, cost) or `stream-json` (NDJSON events, `--include-partial-messages` for token deltas); `--resume <id>` / `--continue`; session ids also resolve from a `.jsonl` transcript path.[23][24] | Your machine or server; the CLI plus its transcript directory | Claude subscription login or API key | **Yes, local** — ids resume, picker/`--resume` works across directories on the machine |
| **Anthropic — Claude Managed Agents** | Beta (`managed-agents-2026-04-01`): `/v1/agents`, `/v1/environments`, `/v1/sessions`; sessions are stateful with persistent filesystem and conversation history, an event stream with `session.status_*` events, and transcripts that persist until you delete them.[7] | Nothing (Anthropic sandbox) or a self-hosted sandbox worker | Claude API key | **Yes** — server-side event history you can fetch in full |
| **Anthropic — Claude Cowork** | No conversation/session API. Cowork runs in Anthropic's cloud from claude.ai / Desktop; the only programmatic surface is an Enterprise **Analytics API** for aggregated daily usage.[25] | — | Claude paid plan | **No** |
| **Hermes (Nous Research)** | **Verified locally in installed source and in this project's probe history.** API server (`API_SERVER_KEY`, documented on port 8642): `GET/POST /api/sessions`, `GET/PATCH/DELETE /api/sessions/{id}`, `GET /api/sessions/{id}/messages`, `POST /api/sessions/{id}/fork`, `POST /api/sessions/{id}/chat`, `POST /api/sessions/{id}/chat/stream` (SSE: `assistant.delta`, `assistant.commentary`, `tool.started`, `tool.completed`, `tool.failed`, terminal `run.completed`/`run.failed`/`run.cancelled`), plus `POST /v1/chat/completions`, `POST /v1/responses`, `POST /v1/runs` with `GET /v1/runs/{id}`, `/events`, `/approval`, `/steer`, `/stop`, and `GET /v1/capabilities`. Continuity headers `X-Hermes-Session-Id` / `X-Hermes-Session-Key`.[26] Dashboard REST additionally serves `/api/sessions`, `/api/sessions/{id}/messages`, `/api/sessions/search`, `/api/sessions/{id}/export`.[27] Project-verified on the hosted instance: `/api/plugins/kanban`, `/api/cron`, `/api/ws` (TUI gateway, ticket auth) | Backend or laptop; the Hermes process and its `state.db` | `API_SERVER_KEY` bearer / dashboard token; WS ticket | **Yes** — native, durable, with fork lineage and a capability table to probe for feature support |

**Tier C read:** both vendors now ship a managed-harness answer alongside the CLI — Agents API (beta) and Managed Agents (beta) — and both bill an API key and keep your transcripts server-side.[21][7] Cowork, the consumer product, has no conversation API at all.[25] The subscription-authenticated CLIs (Claude Code, Codex CLI) remain the only sanctioned way to spend a consumer plan — and both keep history *on your disk*, not behind an HTTP API.

### Interop layers

- **MCP** is a tool/resource protocol, not a chat protocol. The 2026-07-28 revision removed protocol-level sessions and `Mcp-Session-Id` entirely, removed SSE resumability (`Last-Event-ID`), and moved tasks into an `io.modelcontextprotocol/tasks` extension driven by `tasks/get` / `tasks/update` / `tasks/cancel`.[29][30] Persistent state across MCP calls is now an explicit handle the model passes back — i.e. your problem, by design.
- **A2A v1.0** is agent-to-agent task exchange over JSON-RPC, gRPC or REST: `SendMessage` / `SendStreamingMessage`, `GetTask`, `ListTasks`, `SubscribeToTask` (reconnect to a task stream), with Task / status-update / artifact-update events.[31] It models *tasks*, not conversations — good for delegating to a remote agent, useless as a chat-history store.

---

## Takeaways for a pluggable "agent driver"

- **Pick a history owner per adapter and declare it.** Three values cover everything: `provider_durable` (OpenAI Conversations, Gemini Interactions, Hermes, Managed Agents, Codex threads, LangGraph threads), `provider_ephemeral` (OpenAI responses 30-day, Anthropic threads 5 min/1 h), `client_owned` (OpenRouter, Groq, Ollama, vLLM, raw Messages). This flag decides whether your UI can reopen a thread after a restart.
- **"Resumable" is not "durable".** Anthropic threads 404 after an hour and Gemini interactions expire at 7 days;[2][5] OpenAI responses default to 30.[1] MCP now refuses to redeliver a broken stream at all.[29] Keep your own canonical transcript and treat every provider thread id as a *cache key with an expiry*, never as storage.
- **The model tier collapses to one client.** OpenRouter, Groq and Ollama all speak `/v1/chat/completions`.[6][8][9] vLLM serves the same OpenAI routes, and OpenClaw and Hermes expose them too.[10][15][26] One OpenAI-compatible adapter plus per-backend capability flags (`supports_store`, `supports_previous_response_id`, `supports_tools`, `max_context`) covers the whole tier.
- **Smallest common interface that fits all three tiers:** `createThread()`, `sendTurn(threadId, input) → AsyncIterable<Event>`, `getHistory(threadId)`, `cancel(runId)`, `steer(runId, text)`, `respondToApproval(requestId, decision)`. Every system above exposes some subset — OpenAI `conversation`/`response`, Codex `thread/*` + `turn/*`, Hermes `sessions/{id}/chat/stream` + `/v1/runs/{id}/steer`, LangGraph `threads` + `runs`, OpenClaw `sessions.*` + `chat.*`, A2A `Task` + `SubscribeToTask`. Model capabilities as a descriptor, not as runtime feature-detection guesswork.
- **Normalize to ~six event types and keep the raw payload.** Message delta, reasoning/commentary, tool call started, tool result, run ended (with status + error), approval requested. Hermes, Codex and Managed Agents emit roughly this vocabulary under different names;[26][13][7] LangGraph adds thread/run events with checkpoint resumption.[19] Storing the raw event alongside the normalized one is what lets you add a driver without a migration.
- **Auth is per-adapter and not interchangeable.** Consumer subscriptions are not APIs: Claude Code and Codex CLI can spend a plan *locally*; every hosted path (Agents API, Managed Agents, Conversations) bills an API key. Design the driver around `auth: {kind: api_key | oauth_cli | none}` and never promise "any subscription" — promise "any supported auth path".
- **Own the thread table.** `{id, adapter_id, provider_thread_id, retention_expires_at, last_seq, title}` in your DB, with the provider id nullable. That single table is what makes swapping a driver non-destructive, and it is where "resume after the provider expired my thread" is implemented (replay the transcript into a fresh thread).
- **MCP and A2A are interop, not transport.** Expose the app's own services over MCP so any harness can call them, and use A2A only if you actually delegate to a remote agent. Neither gives you conversation history, and the 2026-07-28 MCP revision deliberately pushed state back to the application.[30]

Suggested first slice for Agent OS: Tier A OpenAI-compatible client (covers local + OpenRouter + Groq) plus two runtime adapters that already expose threads over a socket — **Hermes** (HTTP/SSE, verified in this project) and **Codex app-server** (JSON-RPC, threads/turns/items). Both fit the interface above with no local transcript parsing, and defer the beta managed harnesses until their auth model is settled.

## Sources

[1] https://developers.openai.com/api/docs/guides/conversation-state — OpenAI: Conversation state
[2] https://platform.claude.com/docs/en/build-with-claude/message-threads — Anthropic: Message threads (beta)
[3] https://platform.claude.com/docs/en/build-with-claude/working-with-messages — Anthropic: Using the Messages API
[4] https://ai.google.dev/gemini-api/docs/interactions — Gemini: Interactions API
[5] https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions — Gemini platform: Interactions API overview
[6] https://openrouter.ai/docs/api_reference/responses/overview — OpenRouter: Responses API (stateless only)
[7] https://platform.claude.com/docs/en/managed-agents/overview — Anthropic: Claude Managed Agents overview
[8] https://console.groq.com/docs/responses-api — Groq: Responses API (no stateful conversations)
[9] https://docs.ollama.com/api/chat — Ollama: /api/chat
[10] https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server — vLLM: OpenAI-compatible server
[11] https://openai.github.io/openai-agents-python/sessions — OpenAI Agents SDK: Sessions
[12] https://code.claude.com/docs/en/agent-sdk/sessions — Claude Agent SDK: Work with sessions
[13] https://learn.chatgpt.com/docs/app-server — Codex App Server
[14] https://learn.chatgpt.com/docs/codex-sdk — Codex SDK
[15] https://docs.openclaw.ai/gateway — OpenClaw: Gateway runbook
[16] https://docs.openclaw.ai/gateway/protocol — OpenClaw: Gateway protocol
[17] https://huggingface.co/docs/smolagents/en/reference/agents — smolagents: Agents / AgentMemory
[18] https://pydantic.dev/docs/ai/core-concepts/message-history — Pydantic AI: Messages and chat history
[19] https://docs.langchain.com/langsmith/streaming — LangSmith Agent Server: Streaming API
[20] https://docs.langchain.com/oss/python/langgraph/overview — LangGraph overview
[21] https://developers.openai.com/api/docs/guides/agents-api/overview.md — OpenAI: Agents API
[22] https://openai.com/index/introducing-the-agents-api — OpenAI: Introducing the Agents API
[23] https://code.claude.com/docs/en/headless — Claude Code: Run programmatically (headless)
[24] https://code.claude.com/docs/en/sessions — Claude Code: Manage sessions
[25] https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork — Claude Cowork: Get started
[26] https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server — Hermes Agent: API Server
[27] https://hermes-agent.nousresearch.com/docs/user-guide/features/web-dashboard — Hermes Agent: Web Dashboard REST API
[28] https://developers.openai.com/api/docs/deprecations — OpenAI: Deprecations (Assistants sunset)
[29] https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http — MCP: Streamable HTTP (2026-07-28)
[30] https://modelcontextprotocol.io/specification/2026-07-28/changelog — MCP: Key changes 2026-07-28
[31] https://a2a-protocol.org/v1.0.0/specification — A2A Protocol Specification v1.0.0
[32] https://github.com/codecast-sh/codecast/blob/main/docs/proposals/codex-cloud-support.md — Codex Cloud API: private/undocumented (third-party notes)
