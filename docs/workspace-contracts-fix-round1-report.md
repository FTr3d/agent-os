# Workspace contracts fix round 1 — review disposition and CI

Branch `parallel/workspace-contracts`, worktree
`/opt/data/agent-os/worktrees/workspace-contracts`. Baseline `0a63030`.
No Base push, subagents, new dependencies, local vitest/tsc/build, flock or
memory caps. Sole backend/shared/API/demo writer.

## Final implementation state

- Reviewed implementation SHA: **`db5390f5587774341450167b6c7a5c5130f4eec3`**.
- CI run **`48037128715`** — **GREEN** (`npm test`, `npm run build`, exact SHA).
- The report/freeze/minor-validation commit adds documentation and the
  empty-`maxBytes`/link-detail fixes only; its exact-SHA run is recorded in the
  delivery summary after `gh run watch --exit-status`.

## CI trail (every run, exact SHA)

| SHA       | Purpose                                              | Run           | Result                                                 |
| --------- | ---------------------------------------------------- | ------------- | ------------------------------------------------------ |
| `b5a212a` | failing regressions + review-gate expectations first | `48033404050` | RED (as intended)                                      |
| `d122c0d` | gate + policy/read implementation                    | `48034405603` | RED — hash-object stream regression, demo cap ordering |
| `1b207d5` | hash stream + snapshot blob bounds                   | `48035055543` | RED — 4 residual tests                                 |
| `447ac3f` | low-level status consistency without policy store    | `48035802847` | RED — one UI detail-pane timing assertion              |
| `84e89e1` | single bounded note read with growth probe           | `48036529061` | RED — `Dirent` type import missing                     |
| `db5390f` | type fix                                             | `48037128715` | **GREEN**                                              |

The UI assertion failure was not waived: failed logs showed the detail pane
still `aria-busy` because note reads had become multi-syscall. The single
bounded read fixed the backend timing; no assertion was weakened.

## Critical / policy findings

**C1 — review-before-first-capture: FIXED, no waiver.**

- `RecoveryPolicy` now exports `signature`, `reviewedAt`, `reviewRequired`;
  `RecoveryStatus` exports `reviewRequired` and
  `capture:{state:"review-required"|"ready",detail}`.
- `PUT /workspaces/:id/recovery/policy` requires
  `{includes, acknowledge:true}` to bind the exact effective signature. Without
  acknowledgement the includes save but capture stays blocked.
- Capture chokepoint `History.captureCheckpoint` asserts review; startup and
  periodic observation skip without creating any snapshot/blob; manual
  checkpoints and protected mutations fail closed with
  `409 code:"policy-review-required"`; clone/restore/journal paths use the same
  gate. Reads and policy inspection remain available.
- Existing snapshots/manifests are never rewritten. A legacy `reviewed:true`
  without a matching signature becomes `reviewRequired:true` until re-saved.
  No retroactive erasure or relabelling.
- Demo exposes the same status fields and persists reviewed signature; demo
  capture filtering and preview invalidation use it.

**I2 — literal glob metacharacters: FIXED.** Only `*`/`**` are operators;
`?` and all other regex metacharacters are escaped in both policy and demo
grant matching. Regression covers `.env?` not admitting `.env`.

**I3 — nested ordinary includes: FIXED.** Capture, file paging and restore
scanning descend through an ordinary excluded ancestor only when a validated
include can select a descendant. Immutable/symlink/Git boundaries are never
crossed; unrelated siblings remain excluded. Regression captures
`node_modules/pkg/config.json` through the excluded ancestor.

**I4 — semantic corrupt policy: FIXED.** Persisted includes are revalidated
with the exact save rules; wildcard-only/traversal/non-string/oversized input
returns 503, never defaults. Demo reload applies the same validation and
update refuses to overwrite a corrupt policy.

**I5 — usage failures: FIXED.** `RecoveryUsage.bytes/snapshots` are null and
`measured:"unavailable"` on failure with a detail string; status degrades
`ok` instead of reporting a healthy zero.

**I6 — demo policy effectiveness: FIXED.** One demo policy evaluator governs
file access, future snapshot capture and restore preview/apply. Preview tokens
store a policy signature; changing policy rejects old tokens with 409. Corrupt
demo policy fails closed.

**I7 — demo inspection validation: FIXED.** Demo validates principal, verb,
workspace-relative path and bounded session/task bindings before evaluation;
invalid input returns 400, never a synthesized allow/deny.

**I8 — policy-change error ordering: FIXED.** Preview planning uses one
signature, rechecks it before publishing, and apply compares the signature
before manifest policy validation, yielding the promised 409 rather than 500.

**I9 — policy durability: FIXED.** Per-store transaction serialization, unique
exclusive temp names, file fsync, directory fsync, cleanup, and read-back
through the normal parser. A successful reviewed save is durable before the
gate accepts capture.

**I10 — grant/audit split: FIXED as explicit authoritative partial state.**
Grant/revocation persists first; if audit persistence fails the API returns
`503 code:"AUDIT_FAILED"` with the saved grant, and the message says access
already changed. No success pretence and no claim of transactional rollback.

## Read findings

**R1 — grown note — FIXED.** Note reads use one bounded allocation with a
one-byte growth probe (large notes use the chunked path). Growth returns 413
`NOTE_TOO_LARGE`; short/truncated reads return 409. No prefix content is
published. Zero-byte growth is covered by the same probe.

**R2 — snapshot actual blob — FIXED.** `HistoryGit.readBlob(oid,maxBytes)`
checks `cat-file --batch-check` size before retrieval and bounds stdout at the
process boundary. `History.readFile` and `fileMetadata` require actual size to
equal the manifest and refuse before buffering. Understated manifests return
`STORE_INCONSISTENT`.

**R3 — byte client DTO — FIXED.** `binaryRequest` retains parsed JSON error
bodies in `ApiError.data`; 413 `code/size/limit` survives
`fileBounded`/`snapshotFileBounded`, and 401 dispatch is unchanged.

**R4 — search traversal — FIXED.** Bounded DFS with directory-entry budget,
per-directory sorting, unreadable-directory warnings and no full note-list
materialization. Legacy `/files` shape unchanged.

**R5 — search accounting/completeness — FIXED.** Every read byte and growth
probe is charged to the aggregate budget; budget is checked before allocation;
`too-large`, `unreadable`, `scan-budget` and `file-budget` all set
`truncated:true`. Demo mirrors the same semantics.

**R6 — metadata revision truth — FIXED.** Snapshot metadata revision is
SHA-256 of actual bytes within the 4 MiB cap, otherwise null/deferred; no Git
object-id relabelling. Note metadata uses the same decoded-text revision as
Note read. Current-file metadata rechecks EOF/mtime; unstable hashes are
deferred instead of claimed complete.

**R7 — public caps in internal paths — FIXED.** Public note read cap is applied
at the HTTP route; `Store.read` internal default is unbounded. Public note
create/save admission checks `NOTE_WRITE_MAX` before publication;
rename/restore of legacy large notes bypass that write ceiling. Snapshot
download cap is route-only; recovery/journal reads are internal and use the
actual blob size.

**R8 — demo caps — FIXED.** Demo enforces the same 64 MiB file/snapshot and
8 MiB note ceilings, rejects over-cap `maxBytes` with 400, honours search
file/files/total budgets and delegates legacy `search` to the bounded engine.

## Minor dispositions

1. Snapshot byte route always emits `X-Agent-OS-Read-Limit`, including default.
2. Explicit empty `maxBytes=` is now 400 in both byte route families; zero,
   negative, fraction, unsafe, above-ceiling and duplicate values are rejected.
3. Link settings distinguish missing/unreadable/invalid-shape JSON and never
   label non-object JSON as `source:"obsidian"`.

## UI migration gates

UI adoption must:

1. Get `recoveryStatus`/`recoveryPolicy` before enabling protected actions.
2. Show `reviewed:false`, `reviewRequired`, `capture.state` and both exclusion
   lists; call `updateRecoveryPolicy(id, includes, true)` only after explicit
   user review.
3. Treat `409 code:"policy-review-required"` as "review required", not storage
   failure, and never claim protection before the first reviewed checkpoint.
4. Preserve existing snapshots; show legacy policies as requiring re-review.
5. Handle `AUDIT_FAILED` as access changed with audit missing.
6. Preflight metadata; handle 413 data; show search `truncated`/warnings.
7. Keep link-settings reader adoption pending; this round does not claim
   producer→configured-reader roundtrip.

## Remaining limits (honest)

- Approval-write/CAS decision remains untouched/blocked.
- UI adoption, rendered desktop/phone, physical S25, whole-project acceptance
  and Task 9 integrated evidence remain not done.
- Policy review gate is enforced server-side; no UI exists yet to perform the
  acknowledgement.
- Search remains note-content scope; link reader remains unwired.
- No claim that arbitrary external writers are locked; revision checks remain.
