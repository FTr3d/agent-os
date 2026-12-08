# Task 9 — integrated safety acceptance

Branch `parallel/task9-acceptance`, worktree
`/opt/data/agent-os/worktrees/task9-acceptance`, based on `Base/V0.0.1`
`88a3a12`. This slice adds acceptance coverage only where the merged suite had
a real gap; nothing already asserted was duplicated and no product code was
changed.

CI is the only verification channel for this slice: the exact commit is pushed
and the repository `CI` workflow (`npm test` + `npm run build`) is watched with
`gh run watch --exit-status`. No local `vitest`/`tsc`/`build` result is claimed.

| SHA | Run | Result |
|---|---|---|
| `221cd63` | `48075993614` | red — the new approval test expected `already-decided`; a decision invalidates the review token, so the token gate refuses first (`review`). Test corrected, product untouched. |
| `88d2239` | `48076639644` | **green** — 36 files / 519 tests, build; `gh run watch --exit-status` exit 0 (exact `headSha`). |

## Requirement → evidence

| Task 9 requirement | Evidence | Status |
|---|---|---|
| **1a** real-HTTP authenticated edit → automatic checkpoint → external edit → preview → stale refusal → refresh → restore with exact bytes | `tests/task9-acceptance.test.ts` "a real-HTTP edit, stale refusal and refreshed restore…" | new |
| **1b** native Git metadata (nested `.git`, `index`, `.git` file pointer) untouched | same test (directory digest before/after, `index` bytes, pointer bytes); service level `tests/recovery.test.ts` "doesNotRestoreApplicationState", "blocksWholeRepositoryRemoval" | new HTTP + existing |
| **1c** tasks / grants / ingestion cursors unchanged by a file restore | same test (`/tasks`, `/grants`, byte-identical `state/ingest.json`) | new |
| **2a** policy review admission before every effect | `tests/task9-acceptance.test.ts` "no protected write, checkpoint or restore is admitted before review" (create, save, manual checkpoint, restore apply all `409 policy-review-required`, nothing written; preview inspection still allowed); mid-capture mixed-version case in `tests/workspace-contracts-regressions.test.ts` "C1-R", restore revalidation "P2" | new HTTP + existing |
| **2b** storage-full/fsync failures cannot report protected success | `tests/task9-acceptance.test.ts` "a full history store refuses a protected write with 503…" (pre-checkpoint manifest write fails, `503 pre-change checkpoint failed`, file bytes unchanged, reads still work, retry after repair succeeds); fsync/rename/readback faults at service level in `tests/recovery.test.ts` "refusesProtectedWriteWhenDirectoryFsyncFails" and `tests/workspace-contracts-regressions.test.ts` F1 fsync/rename/readback cases | new HTTP + existing |
| **2c** no unhandled rejections after service shutdown | `tests/task9-acceptance.test.ts` "shutdown with a pending observation produces no unhandled rejection" (debounced scan + in-flight scan, server close, 100 ms observation window) | new |
| **2d** restart/fault injection at journal phases | restart between preview and apply: `tests/task9-acceptance.test.ts` "a restart between preview and apply refuses the old token…" (fresh app on the same data root, `409`, no bytes changed, no pending journal). Partially applied journal resume stays service-level: `tests/recovery.test.ts` "resumesInterruptedRestore", "resumesRestoreInterruptedBetweenUnlinkAndJournalProgress", "abortedJournalCleanupFailureNeverReplaysRefusedRestore", "C1 restart…" | new HTTP (restart) + existing (journal phases) |
| **3** nested repo / `.git` pointer | `tests/task9-acceptance.test.ts` E2E (both shapes preserved); `tests/recovery.test.ts` "blocksWholeRepositoryRemoval" | new HTTP + existing |
| **3** symlink never followed or rewritten | E2E test (link preserved, outside target unchanged); `tests/recovery.test.ts` "preservesUnsafeDirectoryChildrenDuringWholeRestoreAndRestart" | new HTTP + existing |
| **3** prototype-like paths | `tests/task9-acceptance.test.ts` edge test: `Notes/__proto__/…` and `constructor` refused `400` with nothing created; existing `tests/files.test.ts` listing and `tests/workspace-contracts-regressions.test.ts` F8 inspect the same rule | partial (see Uncovered) |
| **3** CRLF/BOM round-trip | edge test restores BOM+CRLF bytes exactly; existing `tests/history-wiring.test.tsx` UI BOM/CRLF and `tests/history.test.ts` byte fixtures | new HTTP + existing |
| **3** executable mode | edge test: `0o755` captured, clobbered to `0o644`, restored to `0o755` with exact bytes; existing `tests/recovery.test.ts` "preservesExecutableModeThroughProtectedNoteAndGatePaths" | new HTTP + existing |
| **3** empty directories | E2E test recreates a removed empty directory; existing "restoresEmptyDirectoriesAndDirectoryOnlyDifferences" | new HTTP + existing |
| **3** binary equality | edge test round-trips a NUL-containing binary exactly; existing demo/history binary tests | new HTTP + existing |
| **3** policy change mid-capture | existing "C1-R: a policy change during admission cannot authorize a different capture"; HTTP preview invalidation "I8" | existing |
| **3** excluded files | existing "P3: whole restore refuses excluded historical targets" / "P3: whole restore preserves currently excluded files" (HTTP) | existing |
| **3** repository deletion refusal | `tests/task9-acceptance.test.ts` "a whole restore that would erase every working file of a repository is refused over HTTP" (`409`, working tree intact); service-level twin in "blocksWholeRepositoryRemoval" | new HTTP + existing |
| **3** purge consequences | existing `tests/history-api.test.ts` and `tests/recovery-settings-parity.test.ts` purge routes; `tests/recovery.test.ts` "purgeNeverClaimsSecureErase", "purgePreviewRejectsNewHeadAndPreservesNewerHistory" | existing |
| **4** fail-closed approval: replay / decided / reopened refusal, audit-proposal-history consistency | `tests/approval-fail-closed.test.ts` "a rejected proposal cannot be reopened and leaves one durable decision" (idempotent reject, apply/approve/rebase `409`, one audit entry, no snapshot); replay and token-order cases already in the same file; post-effect publication error already in `tests/approval-authority.test.ts` | new (decided) + existing |
| **5** demo migration chain | `tests/demo.test.ts` "v1 browser data migrates through every version and note admission counts UTF-8 bytes" (v1 persisted as v6, projects/files/history migration snapshot, notes+tasks preserved) | new |
| **5** invalid/corrupt state preserved | existing "invalid or incompatible stored data is preserved and reported…" | existing |
| **5** storage quota | existing "unavailable or full browser storage…", "demo history migration … reports quota failure" | existing |
| **5** Unicode/binary byte admission | new demo test (UTF-16 length under cap, UTF-8 bytes over cap → `413 NOTE_TOO_LARGE`, note absent); server-side F7 cases in `tests/workspace-contracts-regressions.test.ts` | new + existing |

## Uncovered / deliberately not asserted

1. **Crash injection at every journal phase over HTTP.** `createApp` exposes no
   recovery fault seam, so a mid-apply crash cannot be produced at the HTTP
   boundary without changing product code. The phase matrices are asserted at
   the service level (`tests/recovery.test.ts`), and this slice adds the
   process-restart behaviour over HTTP. No fault seam was added.
2. **fsync failure at the HTTP boundary.** The durable-write faults are only
   injectable through service-level seams; the HTTP test exercises the same
   refusal promise with a storage-full manifest directory. The fsync-specific
   cases remain covered by the existing service suites.
3. **Prototype-like names that already exist on disk.** Creation/inspection
   through the API is refused (`400`) and covered; capture records such a name,
   but the shared path validator refuses to read or restore it, so a
   whole-snapshot restore of a workspace containing one is refused rather than
   silently dropping it. This is a pre-existing limitation, not changed here.
4. **Audit-write failure inside a fail-closed refusal.** The refusal path
   returns a storage error without claiming success, but no HTTP fault seam
   exists to force the audit write specifically; the partial-effect case with
   live approval enabled is already covered by
   `tests/approval-authority.test.ts` "a post-effect publication error reports
   uncertain effect and audit evidence".

## New tests

- `tests/task9-acceptance.test.ts` — 7 tests: full HTTP edit/stale/restore
  chain with Git and app-state invariants; CRLF/BOM/binary/executable/mode and
  prototype-input edge corpus; restart between preview and apply; storage-full
  refusal; review gate in front of every effect; repository-erasure refusal;
  shutdown without unhandled rejections.
- `tests/approval-fail-closed.test.ts` — one added test for a decided
  (rejected) proposal.
- `tests/demo.test.ts` — one added test for the full migration chain and
  byte-based note admission.
