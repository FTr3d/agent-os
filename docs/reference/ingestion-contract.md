# Ingestion contract (Day 0)

Status: implemented and covered by tests; awaiting user confirmation of the
source-side details in "Open confirmations". Nothing here is copied into X or
Git — the cache holds extracted entries, references and session metadata only.

## Levels

```
Session  source · externalId · title · model · cwd · gitBranch
         startedAt · endedAt · archived · tokens · messageCount
   Turn  externalId · status · error · startedAt · completedAt · durationMs
      Item  id · ordinal · kind · role · text · toolName · filePath
```

Rules:

- **Session identity** is `source + externalId`, e.g.
  `hermes-local:01J8…` or `codex:<thread uuid>`. The composite key is stable
  across syncs and is what proposals and grants reference.
- **Turn identity** is the source's own turn id when it has one (Codex
  `thread_turns`); Hermes derives `hermes:<session>:<user-message-id>` because
  Hermes stores a flat message stream. Derived ids are deterministic, never
  random.
- **Item identity** is `source:session:itemId` with an `ordinal` that only
  orders items inside one session. Ordinals are recomputed from source order on
  every read; they are not persisted as identity.
- **Timestamps** are ISO-8601 UTC. Missing source timestamps stay `null`, never
  `now`.
- **Unknown data is tolerated.** Unknown item types normalise to
  `kind: "unknown"` with no text; missing columns are `null`; a session with no
  assistant output is not "successful".

## Turn status

`completed | failed | interrupted | usage_limited | unknown`

- Codex: `thread_turns.status` is authoritative; `error_json` becomes `error`.
- Hermes: no `complete_status`/`status` column exists in the verified schema.
  The adapter reads, in order: `complete_status`, `status`, JSON
  `metadata.status`, `display_kind` containing `failed` (`failed_turn` is the
  observed value), `finish_reason = error`, then `finish_reason = stop`.
  Otherwise `completed` only when a non-empty assistant message follows the user
  message; `unknown` when there is no assistant output. `finished` is never
  reported as `completed` on inference alone. Quota text in an error message maps
  to `usage_limited` and keeps the message.
- Token totals: `tokens` when present, else `input_tokens + output_tokens`
  (the verified schema has the split counters and no single total).

## Cursor semantics

State lives in `data/state/ingest.json` (gitignored; outside X).

```
cursor = {
  perSession: { "<source>:<externalId>": { syncedThrough: ISO, proposalKey: string } },
  perSource:  { "<source>": { lastSyncAt: ISO, lastError?, lastSessionCount } }
}
```

- `syncedThrough` is the maximum item/message timestamp successfully processed
  for that session.
- A read selects items with `timestamp > syncedThrough` (strictly greater) and
  `timestamp <= runStartedAt` (a sync never admits rows written after it began,
  so the next run sees them).
- Sessions are listed when the source reports activity at or after the earliest
  `syncedThrough` of that source, minus a 10-minute overlap window. The overlap
  is safe because proposals are deduplicated.
- A proposal key is `source:session:lastItemId`. If a proposal with that key
  already exists (pending, applied or rejected), the session is skipped instead
  of producing a duplicate.
- Unchanged sessions produce no new proposal. Edited transcripts (new items)
  produce a new proposal keyed by the new last item.

## Extraction

Only user and assistant text feeds the digest. Tool rows are summarised:
count, per-tool counts, distinct file paths, error count. No tool output,
reasoning or raw rows are stored.

- Summary: the session's first user request, trimmed to 280 characters, plus
  assistant turn count.
- Decisions: assistant lines matching an explicit decision marker
  (`decided`, `decision:`, `we will`, `I chose`, `agreed`) — maximum 5.
- Next actions: checkbox/TODO lines plus `Next:` lines in assistant or user
  text — maximum 8.
- Note references: existing workspace-relative `.md` paths mentioned in text,
  and files touched by edits. Rendered with the vault's Obsidian settings.

## What is never done

- No writes to Hermes `state.db` or any Codex database. Both open read-only
  (`mode=ro`, never `immutable`, never copied).
- No `SELECT *`.
- No raw transcript, tool output, token or credential on disk in the app, in X
  or in Git.
- No fabricated provider data: if a source is unreachable the UI says so.

## Amendment 2026-12-08 — Agent OS-owned chat transcripts

By user decision 2026-12-08, Agent OS-owned chat sessions store transcripts
under `data/state/chat_messages.json` + `data/state/chat_sessions.json`: the
`chat_messages` and `chat_sessions` Store JSON keys (see `server/agents/sessions.ts`),
one file per key under `data/state/`, alongside the `agents` store
(`data/state/agents.json`, `server/agents/agents.ts`). These are app-owned writes, not
ingestion, and deleted sessions move into the trash flow rather than being hard
deleted. Ingestion readers remain non-retaining: they read external sources
read-only and never copy transcripts into the workspace, X or Git.

## Open confirmations (need the user)

1. Hermes REST: exact list/detail parameters are assumed (`/api/sessions`,
   `/api/sessions/:id/messages`). The UI marks cloud ingestion unconfigured
   until a base URL and token exist in the environment.
2. Codex item column names beyond `thread_id`, `turn_id`, `item_type`,
   `item_json` are discovered via `PRAGMA table_info`, so an ordinal/timestamp
   column that differs is tolerated.
3. A probe run on the user's Omarchy settles Codex column drift; the hosted
   Hermes schema is already confirmed (`state.db`: sessions 67 columns, messages
   30 columns, 12 sessions / 1,992 messages, roles user 67 / assistant 871 /
   tool 1,054, `display_kind=failed_turn` on 6 rows).
