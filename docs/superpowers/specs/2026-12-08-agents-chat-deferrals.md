# Chat-with-agents — deferred items

Status: committed deferral record for the Agents feature. Interview confirmed 2026-12-08. Spec: `2026-12-08-agents-chat-design.md`. Every item is deferred, not rejected — each has a named revisit point.

| Item | Why deferred | Revisit point |
|---|---|---|
| SSE streaming | First non-JSON path in a single-mutex `route()` dispatcher; driver interface already event-shaped | Immediately after v1 ships |
| Agent tools acting on Agent OS (write hands) | Chat-only v1; grants plumbing exists but nothing wired | Post-v1, one tool at a time |
| In-app skill system (full format, editable skill files) | Native built-in tools + playbooks cover the need first | After native tools prove out |
| Anthropic native, Gemini native, OpenAI Agents API, Claude Managed Agents drivers | OpenAI-compatible + Hermes cover v1; cloud beta APIs churn | Demand-driven |
| Codex CLI local driver (`app-server` JSON-RPC) | L effort; thread/Turn/Item model | Post-v1 |
| Claude Code local driver | L effort; JSONL transcripts | Post-v1 |
| Session fork/branch | History = list/open/delete for v1; Hermes `/fork` makes it cheap later | Post-v1 |
| Mid-session driver switch (T3-Code-style lossy handoff + read-history tool) | Context-budgeting feature deserving its own decision round | After streaming |
| Real API-key storage (encrypted-at-rest or secret store) | User decision 2026-12-08: defer; env-only interim with UI status | VPS migration — internet-adjacent shared-account deployment is the case where encryption stops being theater |
| Model-switch UX within a driver | Allowed semantically in v1 (stateless replay / Hermes accepts changes); UI polish follows | With chat surface iteration |
