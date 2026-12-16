# Workspace contract freeze — bounded reads, links, recovery policy and task-bound inspection

Status: frozen shared contract for UI consumers. Owner: the sole writer of
`domain/app.ts`, `shared/types.ts`, `src/client/api.ts`, `src/client/demo.ts`,
`domain/workspace/files.ts`, `domain/history*.ts`, `domain/core/store.ts`, `domain/workspace/links.ts`,
`domain/core/policy.ts` and `domain/workspace/recovery.ts`. Baseline: `b1060f0`
(`parallel/workspace-contracts`). This document is published before the
implementation commits it describes.

No route below changes an existing success shape. Additive fields are allowed;
existing callers that omit the new options keep working. Byte routes remain
authenticated by the same single-user middleware and never JSON-stringify bytes.

## 1. Bounded reads (current file, snapshot file, note)

### DTOs (`shared/types.ts`)

```ts
export type WorkspaceFileMetadata = {
  path: string;
  kind: "text" | "binary";
  size: number;
  mediaType: string;
  /** Full-content SHA-256, or null when the metadata hash cap was exceeded. */
  revision: string | null;
  revisionDeferred: boolean;
};

export type SnapshotFileMetadata = WorkspaceFileMetadata & {
  snapshotId: string;
};

export type NoteMetadata = {
  path: string;
  size: number;
  revision: string | null;
  revisionDeferred: boolean;
  mediaType: "text/markdown";
};

export type WorkspaceFileContents = {
  file: WorkspaceFile;
  bytes: Uint8Array;
  /** Server-enforced cap that admitted this read. */
  readLimit?: number;
};
```

`WorkspaceFile` keeps `revision: string`. A metadata probe is the only place a
revision may be `null`; a byte response always hashes the exact bytes it sends.

### Routes

| Route                                                   | Method | Result                                                            |
| ------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| `/workspaces/:id/file/meta?path=`                       | GET    | `WorkspaceFileMetadata`                                           |
| `/workspaces/:id/file?path=[&maxBytes=]`                | GET    | exact bytes + `X-Agent-OS-Read-Limit`; metadata headers unchanged |
| `/workspaces/:id/snapshots/:sid/file/meta?path=`        | GET    | `SnapshotFileMetadata`                                            |
| `/workspaces/:id/snapshots/:sid/file?path=[&maxBytes=]` | GET    | exact bytes + `X-Agent-OS-Read-Limit`                             |
| `/note/meta?path=`                                      | GET    | `NoteMetadata`                                                    |
| `/file?path=[&maxBytes=]`                               | GET    | `Note` (existing shape)                                           |

### Limits (server-owned constants)

| Limit                                             | Value  |
| ------------------------------------------------- | ------ |
| `WORKSPACE_FILE_READ_MAX` (full download ceiling) | 64 MiB |
| `WORKSPACE_FILE_METADATA_HASH_MAX`                | 4 MiB  |
| `SNAPSHOT_FILE_READ_MAX`                          | 64 MiB |
| `NOTE_READ_MAX` (public note read)                | 8 MiB  |
| `NOTE_WRITE_MAX` (public create/save admission)   | 8 MiB  |
| note metadata hash cap                            | 1 MiB  |

`maxBytes` must be a positive safe integer no larger than the corresponding hard
ceiling; otherwise the route returns 400. A file larger than the effective cap
returns 413 **before its bytes are buffered**. The 413 body is:

```json
{ "error": "...", "code": "FILE_TOO_LARGE", "size": 123, "limit": 456 }
```

Codes: `FILE_TOO_LARGE`, `SNAPSHOT_FILE_TOO_LARGE`, `NOTE_TOO_LARGE`.
Snapshot size is checked from the actual Git object before any blob read, and
must equal the manifest; an oversized or understated manifest is refused
without buffering. Metadata revisions for snapshots are SHA-256 of the bytes
when within the 4 MiB metadata cap, otherwise null/deferred. A grown file that exceeds the cap during the read also returns 413;
the server never silently truncates bytes. Deliberate full download remains the
existing byte route, bounded by the 64 MiB ceiling.

**Byte admission (server and demo).** A cap is compared against the exact
UTF-8 byte length, computed without allocating an encoded copy — never against
`String.length` (UTF-16 code units), which understates multi-byte bodies. Demo
note/metadata/read paths derive that length from the stored text and the demo
read paths derive fixture sizes from the stored content instead of trusting a
persisted `size` field; the final actual-byte guard is kept, so an understated
or malformed stored size still refuses. The legacy note default cap applies to
notes injected outside the public create/save path as well.

### Client methods (`src/client/api.ts`)

```ts
fileMetadata(workspaceId, path): Promise<WorkspaceFileMetadata>
fileBounded(workspaceId, path, maxBytes): Promise<WorkspaceFileContents>
snapshotFileMetadata(workspaceId, snapshotId, path): Promise<SnapshotFileMetadata>
snapshotFileBounded(workspaceId, snapshotId, path, maxBytes): Promise<WorkspaceFileContents>
noteMetadata(path): Promise<NoteMetadata>
noteBounded(path, maxBytes): Promise<Note>
```

## 2. Search completeness

### DTOs

```ts
export type NoteSearchHit = { path: string; line: number; snippet: string };
export type NoteSearchWarning = {
  path: string;
  reason: "too-large" | "unreadable" | "scan-budget" | "file-budget";
};
export type NoteSearchResult = {
  scope: "note-contents";
  query: string;
  hits: NoteSearchHit[];
  /** True when the hit cap was reached before completeness was established. */
  truncated: boolean;
  limit: number;
  filesScanned: number;
  bytesRead: number;
  caps: { hits: number; files: number; fileBytes: number; totalBytes: number };
  warnings: NoteSearchWarning[];
};
```

Scope stays the indexed Markdown note set. It is not a general binary-content
search. Caps: hits 40 default / 200 maximum, 2,000 files, 1 MiB per file,
16 MiB total. Files over the per-file cap are skipped with `too-large`; the
scan stops at the file/total budget with a warning. `truncated` is conservative: true means the returned hits are not proven
complete. Any skipped `too-large`, `unreadable`, `scan-budget` or
`file-budget` path sets it true; every byte actually read, including growth
probes and partial reads before a refusal, is charged to the aggregate budget.
Traversal uses bounded `opendir` enumeration (no whole-directory arrays),
counts hidden/symlink entries against the examination budget, and caps depth.

### Routes and client

- `GET /search/notes?q=&limit=` → `NoteSearchResult`
- `GET /search?q=` → existing `NoteSearchHit[]` (compatible; delegates to the
  same engine with the default hit cap)
- `api.searchNotes(query, { limit? })` → `NoteSearchResult`
- `api.search(query)` → unchanged.

## 3. Authoritative Obsidian link settings

```ts
export type WorkspaceLinkSettings = {
  workspaceId: string;
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
  source: "obsidian" | "default";
  detail: string;
};
```

- `GET /workspaces/:id/links` and `GET /workspace/links` (default workspace)
  return this DTO.
- `api.linkSettings(workspaceId?)`.
- `source: "obsidian"` means `.obsidian/app.json` was read; `source: "default"`
  means the documented defaults (`shortest`, wikilinks) were used. The detail
  text never contains absolute host paths. Ambiguous `[[Note]]` resolution must
  remain unresolved; this contract supplies settings, not guessed precedence.
- Demo returns `source: "default"` honestly: browser storage has no vault
  settings.

## 4. Recovery usage / health / policy

### DTOs

```ts
export type RecoveryUsage = {
  workspaceId: string;
  /** Null when measurement failed; never a fabricated zero. */
  bytes: number | null;
  snapshots: number | null;
  measured: "reachable-history" | "unavailable";
  detail: string;
};

export type RecoveryPolicy = {
  workspaceId: string;
  /** Workspace-relative globs deliberately included despite defaults. */
  includes: string[];
  updatedAt: string | null;
  /** True only for a durable committed review of the exact signature. */
  reviewed: boolean;
  reviewedAt: string | null;
  /** Stable hash of the exact effective policy bound by review. */
  signature: string;
  /** True when capture is blocked until explicit reviewed save. */
  reviewRequired: boolean;
  /** Human-readable default ordinary-file exclusions that `includes` overrides. */
  defaultExclusions: string[];
  /** Human-readable exclusions that can never be overridden. */
  immutableExclusions: string[];
  limitations: string[];
};

export type RecoveryHistoryHealth = {
  ok: boolean;
  detail: string;
  version: number;
  lastScanAt: string | null;
  lastError: string | null;
  limitations: string[];
};

export type RecoveryStatus = RecoveryHealth & {
  usage: RecoveryUsage;
  policy: RecoveryPolicy;
  history: RecoveryHistoryHealth;
  reviewRequired: boolean;
  capture: { state: "review-required" | "ready"; detail: string };
};
```

`RecoveryHealth` keeps its five existing fields. `RecoveryStatus` is additive.

### Routes and client

- `GET /workspaces/:id/recovery` → `RecoveryStatus`
- `GET /workspaces/:id/recovery/policy` → `RecoveryPolicy`
- `PUT /workspaces/:id/recovery/policy` body
  `{ "includes": string[], "acknowledge": boolean }` → `RecoveryPolicy`.
  `acknowledge:true` is the explicit review act and binds the exact effective
  signature. Without it the includes are saved but capture stays blocked.
- `api.recoveryStatus(workspaceId)`, `api.recoveryPolicy(workspaceId)`,
  `api.updateRecoveryPolicy(workspaceId, includes, acknowledge = true)`.
  UI must ask explicitly before using the default-true helper.

### Policy semantics (binding)

Persisted app-private at `<dataRoot>/state/recovery-policy.json`, per workspace,
versioned. Review authority is a **separate durable record per workspace** at
`<dataRoot>/state/review/<workspace-key>.json` (key = hash of the workspace id,
so one workspace can never revoke another). Only `state:"committed"` for the
exact signature authorizes capture; `publishing`, `revoked`, `uncertain`,
missing or corrupt records refuse.

Publication order is `publishing`/`revoked` fence record → policy file →
(optional) `committed` record → parser readback. The authority-bearing record is
written last, and the pre-publication fence is durable before it, so a crash or
failed fsync can never leave a committed record for a policy that was not fully
published. A failure at any step — policy write, record rename, file fsync,
directory fsync or readback — raises an in-memory fence and writes a durable
`uncertain` record before returning 503, so a fresh instance over the same files
also refuses. Only a later successful explicit retry clears both fences.
Residual, disclosed: if the uncertainty-fence write itself also fails (storage
refusing writes), that instance stays fenced and the 503 says the durable fence
could not be written; authority cannot then be proven from the files alone.

Missing policy means defaults without rewriting history. Corrupt/unreadable
policy fails closed (503), never silently defaults.

- **Immutable**: `.git` metadata, Agent OS application state/history
  directories, temporary clone staging, and symlinks (never followed or
  captured). Includes cannot override these.
- **Overridable ordinary defaults**: dependency/build caches, `.env`/`.env.*`
  except `.env.example`, tool/cloud credential filenames, private-key
  filenames. Including a path does not make filename exclusion a secret
  detector.
- **Include validation**: at most 64 globs, each 1–256 chars, workspace
  relative, no leading `/`, backslash, control characters, traversal or empty
  segment, at least one literal (non-`*`) segment, and no segment equal to
  `.git`, `.agent-os` or `.agent-os-history` (case-insensitive). Only `*` and
  `**` are operators; every other character, including `?`, is literal.
  Persisted includes are revalidated with these same rules and fail closed
  (503) when invalid.
- **Nested includes**: capture/list/restore descend through an ordinary
  excluded ancestor only when a validated include can select a descendant;
  unrelated siblings and every immutable/symlink boundary stay excluded.
- **Review gate**: no startup, periodic, manual, protected-write, clone or
  restart-journal checkpoint may create a snapshot/blob until the workspace's
  durable committed record matches the exact effective policy signature.
  Capture reads one immutable `{reviewed, signature, includes}` snapshot and
  uses those bytes throughout; it never re-reads a different policy after
  admission. The public policy DTO is built from that same single record, so
  `includes`, `signature`, `reviewed` and `reviewedAt` can never describe two
  versions. Reads and policy inspection remain available; protected mutations
  fail closed with `409 policy-review-required`.
- **Migration**: prior snapshots and manifests are never rewritten or labelled
  reviewed. A legacy reviewed flag without a matching signature is
  `reviewRequired:true`; review once, then capture resumes normally.
- **Capture**: includes affect every later checkpoint scan. Existing snapshots
  and manifests are never rewritten, so an exclusion applies only to future
  capture; no past purge occurs. Removing an include likewise affects future
  capture only.
- **Preview invalidation**: restore preview tokens bind the policy signature
  (defaults + immutable set + includes). A policy change rejects older previews
  with 409 instead of applying under a different policy. Apply revalidates
  under one immutable policy version (the compared signature and the includes
  used for rescan come from the same read).
- **Restore admission before effects**: every restore run — including a
  startup/restart resume that already carries a durable `preSnapshotId` —
  admits the current reviewed policy and re-checks that each planned change
  path is still policy-covered _before_ touching files. A live, not-yet-applied
  refusal aborts the journal durably so a later review cannot silently replay
  it at startup; a partially applied journal stays `recovery-required` and
  blocked. Persisted history validity (structural) is separate from this
  current-policy admission.
- **Demo restore scope**: whole/folder restore preserves files the current
  policy excludes and refuses a snapshot that contains an excluded historical
  target, matching the server's manifest admission instead of deleting `.env`
  or restoring hidden bytes.
- **File API**: reading/listing `assertRecoveryAllowed` uses the same policy, so
  a deliberately included ordinary file is visible; hard exclusions remain 400/403.

### Initial protection evidence

The review gate is binding; there is no waiver for pre-review capture. A fresh
workspace can read, inspect policy and show `reviewRequired:true`, but cannot
create its first checkpoint until acknowledgement. `capture.state:"ready"`
means the policy admits capture, not that a snapshot exists; UI must not report
established protection until a verified checkpoint is observed.

## 5. Task-bound permission inspection

```ts
export type EffectivePermission = {
  workspaceId: string;
  principal: string;
  path: string;
  verb: Verb;
  sessionId: string | null;
  taskId: string | null;
  allowed: boolean;
  reason: string;
  grantId: string | null;
};
```

- `GET /permissions?principal=&path=&verb=&sessionId=&taskId=` echoes the exact
  inspected workspace, principal, session and task.
- `api.permission(principal, path, verb, sessionId?, taskId?)` (the fifth
  argument is additive; existing four-argument callers keep working).
- Validation: verb must be a known verb; principal must match the existing
  `user` / `agent:<runtime>:<profile>` rule; path must be a valid
  workspace-relative path; bindings are bounded strings. Invalid input is 400,
  not a synthesized allow/deny.
- Policy is single-workspace; echoing `workspaceId` does not imply multi-
  workspace administration.
- Demo parity: identical matching (a task-bound grant matches only the
  inspected task, never the session id), echoed identity, and `grant.create` /
  `grant.revoke` audit entries with the same fields and outcomes as the server.
  Demo identity stays the fixed sample workspace and is reported as such.

## 6. Compatibility and security invariants

- Existing routes, methods, defaults and success shapes are preserved; new
  fields are additive.
- Byte routes remain authenticated, `no-store`, `nosniff`, sandboxed and use
  safe `Content-Disposition`; active formats are attachments.
- No absolute host paths, credentials or file bytes appear in metadata/list
  DTOs.
- No changes to the write gate, proposals or approval authority; no new
  residual-race acceptance is claimed.
- CI is the only verification channel for this slice: push the exact commit and
  watch the repository workflow; no local vitest/tsc/build result is claimed.

## 7. Consumer checklist

UI work that follows this freeze must: preflight `fileMetadata` /
`snapshotFileMetadata` / `noteMetadata` before reading unknown or grown bytes;
handle the three 413 codes and show size/limit; display `truncated` and search
warnings instead of implying complete results; read link settings from the DTO;
show `RecoveryPolicy` (including `reviewed: false`) and `RecoveryUsage`; pass
`taskId` when inspecting a task-scoped grant and compare against the echoed
binding.
