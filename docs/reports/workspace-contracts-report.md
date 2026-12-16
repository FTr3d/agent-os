# Workspace contracts report — bounded reads, links, recovery policy, task inspection

Branch: `parallel/workspace-contracts` (own branch; no Base push).
Baseline: `b1060f0` (`Base/V0.0.1` merge). Contract freeze:
`docs/reference/workspace-contract-freeze.md` (`3d5766c`, published before code).

## Final state

- Exact implementation SHA: **`4eccd5361be1f1d71e28b8d56560cfca60f11484`**
  (short `4eccd53`).
- CI run **`48031350705`** — **GREEN**: `npm test` (25 files, 374 tests),
  `npm run build`, exact SHA above.
- No Base push, no subagents, no new dependencies, no local vitest/tsc/build
  verification claimed. Verdict is from GitHub Actions only.

## Commits and exact-SHA CI evidence

| Commit    | Scope                                                    | CI run                    | Result                                                                                                                     |
| --------- | -------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `3d5766c` | freeze document only                                     | `48027305578`             | green                                                                                                                      |
| `526f702` | bounded reads, search caps, link settings                | `48027774816`             | red — readiness rejection surfaced as unhandled while tests removed fixture roots; fixed by handling the readiness promise |
| `903b35c` | recovery policy/usage/health                             | `48028406935` (and rerun) | red — build missing new `EffectivePermission` fields (fixed next commit) plus an interrupted UI assertion                  |
| `791737a` | task-bound permission inspection + demo parity           | `48029478499`             | red — demo test cleanup raced app readiness; UI assertion also missed a detail-pane control                                |
| `d72267a` | lazy default policy, policy errors → 503, test readiness | `48030193682`             | red — UI timing assertion (`Workspace menu`) missed after backend note reads became multi-syscall                          |
| `4eccd53` | bounded-read syscall reduction                           | `48031350705`             | **green**                                                                                                                  |

Failed logs were inspected rather than labelled environmental. The last red
run followed the bounded note read introduced in this slice, which performed
many 64 KiB reads per note. The final commit reads each bounded note in one
read (search/metadata likewise) and uses 1 MiB chunks up to the 64 MiB file
ceiling. No test assertion was weakened or removed. Residual note: two UI
suites are timing-sensitive under CI load; the exact final SHA is green, but
that sensitivity is not claimed to be universally eliminated.

## DTOs added (`shared/types.ts`, all exported)

- `WorkspaceFileMetadata { path, kind, size, mediaType, revision: string|null, revisionDeferred }`
- `SnapshotFileMetadata = WorkspaceFileMetadata & { snapshotId }`
- `NoteMetadata { path, size, revision: string|null, revisionDeferred, mediaType: "text/markdown" }`
- `NoteSearchHit { path, line, snippet }`
- `NoteSearchWarning { path, reason: "too-large"|"unreadable"|"scan-budget"|"file-budget" }`
- `NoteSearchResult { scope:"note-contents", query, hits, truncated, limit, filesScanned, bytesRead, caps:{hits,files,fileBytes,totalBytes}, warnings }`
- `WorkspaceLinkSettings { workspaceId, useMarkdownLinks, newLinkFormat:"shortest"|"relative"|"absolute", source:"obsidian"|"default", detail }`
- `RecoveryUsage { workspaceId, bytes, snapshots, measured:"reachable-history" }`
- `RecoveryPolicy { workspaceId, includes, updatedAt, reviewed, defaultExclusions, immutableExclusions, limitations }`
- `RecoveryHistoryHealth { ok, detail, version, lastScanAt, lastError, limitations }`
- `RecoveryStatus = RecoveryHealth & { usage, policy, history }`
- `EffectivePermission` now also exports `workspaceId`, `sessionId`, `taskId`
  alongside the existing `principal/path/verb/allowed/reason/grantId`.
- `WorkspaceFileContents.readLimit?: number` (additive).

## Server exports and routes

New module `domain/workspace/recovery-policy.ts`:
`RecoveryPolicyStore`, `RecoveryPolicyError`, `validateRecoveryIncludes`.
`domain/workspace/files.ts` adds
`WORKSPACE_FILE_READ_MAX=64 MiB`, `WORKSPACE_FILE_METADATA_HASH_MAX=4 MiB`,
`WorkspaceFiles.metadata`, optional `maxBytes` on `read`, `kindForMetadata`,
and policy-aware `assertRecoveryAllowed(path, includes?)`.
`domain/workspace/history.ts` adds `SNAPSHOT_FILE_READ_MAX=64 MiB`,
`History.fileMetadata`, optional `maxBytes` on `readFile`,
`History.policyIncludes`, and `usage()` now also returns `snapshots`.
`domain/core/store.ts` adds `NOTE_READ_MAX=8 MiB`,
`NOTE_METADATA_HASH_MAX=1 MiB`, search caps constants, `Store.metadata`,
optional `maxBytes` on `read`, and `Store.searchResult` (`search` remains the
compatible hit array).
`domain/workspace/links.ts` adds `readLinkSettingsDetail` / `LinkSettingsResult`
(`readLinkSettings` unchanged).
`domain/core/policy.ts` adds `Policy.inspect`; `effective` echoes identity.
`domain/workspace/recovery.ts` exposes enriched `status`, policy-bound previews and
policy-aware scan/restore checks.

Routes (all behind the existing auth middleware):

- `GET /workspaces/:id/file/meta?path=`
- `GET /workspaces/:id/file?path=[&maxBytes=]`
- `GET /workspaces/:id/snapshots/:sid/file/meta?path=`
- `GET /workspaces/:id/snapshots/:sid/file?path=[&maxBytes=]`
- `GET /note/meta?path=`, `GET /file?path=[&maxBytes=]`
- `GET /search/notes?q=&limit=`; legacy `GET /search?q=`
- `GET /workspace/links`, `GET /workspaces/:id/links`
- `GET /workspaces/:id/recovery`
- `GET|PUT /workspaces/:id/recovery/policy` (`PUT` body `{includes}`)
- `GET /permissions?...&sessionId=&taskId=` (validated; 400 on invalid input)

413 bodies are `{error, code, size, limit}` with `FILE_TOO_LARGE`,
`SNAPSHOT_FILE_TOO_LARGE`, or `NOTE_TOO_LARGE`; snapshot size is checked from
the manifest before blob read. Grown files are refused (413/409), never
silently truncated.

## Client and demo exports (`src/client/api.ts`, `src/client/demo.ts`)

`httpApi` and demo both implement:

`fileMetadata`, `fileBounded`, `snapshotFileMetadata`, `snapshotFileBounded`,
`noteMetadata`, `noteBounded`, `searchNotes`, `linkSettings`,
`recoveryStatus`, `recoveryPolicy`, `updateRecoveryPolicy`, and
`permission(principal, path, verb, sessionId?, taskId?)`.

Existing methods and signatures remain available; `api.search` is unchanged.
Demo honesty: link settings are `source:"default"` (no vault); recovery status
says browser-only storage and no host Git protection; policy updates persist in
a separate browser key; grant create/revoke now write audit entries; task-bound
grants match only the inspected task. Browser mode does not fabricate host
files, clones or Git protection.

## Security and product limits (binding)

- Reads are bounded before buffering; full download remains the deliberate byte
  route bounded by 64 MiB. Search is Markdown-note scope only.
- Recovery includes apply to **future capture only**. Existing snapshots and
  manifests are never rewritten and are not purged by a policy change.
- Immutable exclusions: `.git`, app state/history, clone staging, and symlinks
  (never followed). Includes cannot override them; max 64 relative globs, no
  traversal, no wildcard-only pattern, no control characters.
- Purge remains explicit and reports no secure-erase guarantee and no
  off-device-backup erasure. Usage counts reachable objects + manifests only.
- Permissions remain single-workspace; echoing `workspaceId` is not
  multi-workspace administration. Inspection validation is 400, never a
  synthesized decision.
- Approval/write-gate/proposal code was not changed; no residual approval race
  is accepted and no stronger arbitrary-writer CAS claim is made.
- `reviewed` is false until an operator saves a policy. Filename exclusions are
  not a secret detector.

## Unresolved — explicit, not accepted

**Startup capture can occur before a human reviews the recovery exclusion
policy.** The documented defaults are authoritative and readable before
protected writes, and the freeze/settings contract exposes `reviewed:false`,
but the current lifecycle starts automatic observation independently of the
UI. Closing this requires a product decision to gate first capture on explicit
policy review. This report claims no acceptance of the pre-review capture
guarantee; the UI must not claim it either.

## Not in this batch

UI adoption (App/navigation/components/CSS), repository dialog, broad
navigation state, package changes, and end-to-end rendered/phone evidence.
Those consumers must follow `docs/reference/workspace-contract-freeze.md`. This batch is
ready for GPT review before UI adoption.
