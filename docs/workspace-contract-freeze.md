# Workspace contract freeze — bounded reads, links, recovery policy and task-bound inspection

Status: frozen shared contract for UI consumers. Owner: the sole writer of
`server/app.ts`, `shared/types.ts`, `src/api.ts`, `src/demo.ts`,
`server/files.ts`, `server/history*.ts`, `server/store.ts`, `server/links.ts`,
`server/policy.ts` and `server/recovery.ts`. Baseline: `b1060f0`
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

| Route | Method | Result |
|---|---|---|
| `/workspaces/:id/file/meta?path=` | GET | `WorkspaceFileMetadata` |
| `/workspaces/:id/file?path=[&maxBytes=]` | GET | exact bytes + `X-Agent-OS-Read-Limit`; metadata headers unchanged |
| `/workspaces/:id/snapshots/:sid/file/meta?path=` | GET | `SnapshotFileMetadata` |
| `/workspaces/:id/snapshots/:sid/file?path=[&maxBytes=]` | GET | exact bytes + `X-Agent-OS-Read-Limit` |
| `/note/meta?path=` | GET | `NoteMetadata` |
| `/file?path=[&maxBytes=]` | GET | `Note` (existing shape) |

### Limits (server-owned constants)

| Limit | Value |
|---|---|
| `WORKSPACE_FILE_READ_MAX` (full download ceiling) | 64 MiB |
| `WORKSPACE_FILE_METADATA_HASH_MAX` | 4 MiB |
| `SNAPSHOT_FILE_READ_MAX` | 64 MiB |
| `NOTE_READ_MAX` | 8 MiB |
| note metadata hash cap | 1 MiB |

`maxBytes` must be a positive safe integer no larger than the corresponding hard
ceiling; otherwise the route returns 400. A file larger than the effective cap
returns 413 **before its bytes are buffered**. The 413 body is:

```json
{ "error": "...", "code": "FILE_TOO_LARGE", "size": 123, "limit": 456 }
```

Codes: `FILE_TOO_LARGE`, `SNAPSHOT_FILE_TOO_LARGE`, `NOTE_TOO_LARGE`.
Snapshot size is checked from the verified manifest, so an oversized blob is
never read. A grown file that exceeds the cap during the read also returns 413;
the server never silently truncates bytes. Deliberate full download remains the
existing byte route, bounded by the 64 MiB ceiling.

### Client methods (`src/api.ts`)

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
scan stops at the file/total budget with a warning. `truncated` is conservative:
true means the returned hits are not proven complete.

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
  bytes: number;
  snapshots: number;
  /** Reachable objects + manifests only; unreachable objects are not counted. */
  measured: "reachable-history";
};

export type RecoveryPolicy = {
  workspaceId: string;
  /** Workspace-relative globs deliberately included despite defaults. */
  includes: string[];
  updatedAt: string | null;
  /** True only after an operator saved a policy; false for auto defaults. */
  reviewed: boolean;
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
};
```

`RecoveryHealth` keeps its five existing fields. `RecoveryStatus` is additive.

### Routes and client

- `GET /workspaces/:id/recovery` → `RecoveryStatus`
- `GET /workspaces/:id/recovery/policy` → `RecoveryPolicy`
- `PUT /workspaces/:id/recovery/policy` body `{ "includes": string[] }` →
  `RecoveryPolicy` (full replacement of the include list)
- `api.recoveryStatus(workspaceId)`, `api.recoveryPolicy(workspaceId)`,
  `api.updateRecoveryPolicy(workspaceId, includes)`.

### Policy semantics (binding)

Persisted app-private at `<dataRoot>/state/recovery-policy.json`, per workspace,
versioned, written atomically. Missing file means defaults without rewriting
history. Corrupt/unreadable policy fails closed (503 for policy routes and
capture), never silently defaults.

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
  `.git`, `.agent-os` or `.agent-os-history` (case-insensitive).
- **Capture**: includes affect every later checkpoint scan. Existing snapshots
  and manifests are never rewritten, so an exclusion applies only to future
  capture; no past purge occurs. Removing an include likewise affects future
  capture only.
- **Preview invalidation**: restore preview tokens bind the policy signature
  (defaults + immutable set + includes). A policy change rejects older previews
  with 409 instead of applying under a different policy.
- **File API**: reading/listing `assertRecoveryAllowed` uses the same policy, so
  a deliberately included ordinary file is visible; hard exclusions remain 400/403.

### Initial-capture honesty (explicit residual gap)

The documented defaults are authoritative and readable before any protected
write; a missing file is not an error and the file is created on first explicit
save. The current lifecycle still starts an automatic startup observation
independently of the UI, so the server cannot prove a human saw the exclusion
list before that first automatic capture. `reviewed: false` exposes this.
Closing it requires a product decision to gate first capture on explicit policy
review; this contract does not claim that guarantee and the UI must not claim
it either.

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
