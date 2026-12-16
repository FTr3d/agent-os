# Workspace contracts fix round 2 — review disposition and CI

Branch `parallel/workspace-contracts`; reviewed baseline
`5e0b655326def912a03bc48499e99ef452bef82d`. No Base push, subagents,
dependencies, local vitest/tsc/build, approval/proposal/UI changes, or
transactional claim beyond what is stated.

## CI evidence (exact SHA)

| SHA                | Purpose                                 | Run                                                             | Result                                  |
| ------------------ | --------------------------------------- | --------------------------------------------------------------- | --------------------------------------- |
| `8216f73`          | round-2 boundary tests + implementation | `48051754394`                                                   | RED — app UI timing, demo gate fixtures |
| `f45f55d`          | `opendir` type fix; all tests passed    | `48052906358`                                                   | **GREEN** (`npm test`, `npm run build`) |
| docs/report commit | freeze/report only                      | recorded in delivery summary after `gh run watch --exit-status` | exact-SHA result reported               |

Final implementation SHA before docs: **`f45f55df58d565fdba2de1eda2db8f5c3778d938`**.
The docs commit changes no source contract.

## Critical / Important dispositions

**C1-R — capture TOCTOU: FIXED.** `RecoveryPolicyStore.captureSnapshot()`
returns one immutable `{reviewed,signature,includes}` from a single policy
read plus the durable review marker. `History.captureCheckpoint` passes those
same includes down the entire capture; `captureWorkspace` no longer rereads
policy after admission. Startup observation captures the snapshot once and
passes it in. A policy save concurrent with admission either yields a marker
mismatch (`reviewed:false`) or an already-admitted older reviewed snapshot;
no second policy version can authorize different bytes. Regression
`C1-R` interleaves a save during `get` and expects refusal.

**F1 — failed durable publication: FIXED.** Review authority is now a separate
durable marker: `publishing` → policy file → `committed` (or `revoked` for a
non-acknowledged save). File and directory are fsynced; the policy is reread
through the parser before return. Any failure after the first marker leaves a
non-committed marker and an in-process uncertain fence, so same-process and
restart `review()`/`captureSnapshot()` both refuse. A later explicit retry
publishes a new committed marker. Regression injects `afterPolicyWrite`
failure, checks same-store and new-store refusal.

**F2 — search byte accounting: FIXED.** `processFile` charges each successful
read immediately (`readBytes = offset`), growth probes, and partial bytes; a
`finally` commits `result.bytesRead` on every return/throw/continue. A grown
7-byte note reports 7 bytes and `truncated:true`; refused/skipped reads cannot
bypass the aggregate budget.

**F3 — directory enumeration: FIXED.** Search uses bounded `fs.opendir`
iteration (no `readdir` array/sort), counts every examined entry including
hidden/symlink entries before policy skips, imposes a global examination
budget and a 128-level depth cap, and warns/truncates on unreadable
directories. No whole-directory materialization remains.

**F4 — nested restore: FIXED.** Excluded traversal ancestors are recorded only
when a validated include can match a descendant. `assertManifestPolicy` now
accepts such a directory when `includeMayMatchDescendant` is true, while still
refusing immutable ancestors (the helper returns false for immutable paths
before descent). Regression captures `node_modules/pkg/config.json` and
previews restore successfully.

**F5 — demo review gate: FIXED.** Demo `record` reads policy once, refuses with
`409 policy-review-required` unless reviewed, and applies the same gate to
every capture/mutation path. Fresh demo status is `ok:false`,
`reviewRequired:true`; sample fixture history is retained but not relabelled
reviewed. Preview binding includes `{signature,reviewed}`, so revoking
acknowledgement alone invalidates old tokens. Regression proves fresh capture
refusal then success after acknowledgement.

**F6 — demo historical data: FIXED.** Historical/state validation now uses
`generalPathStructure` (structural only), separate from current access policy.
Removing an include no longer makes retained files/snapshots invalid or
returns 422. Corrupt policy propagates before capture as authoritative 503;
capture filtering uses policy once and no longer swallows policy errors per
file. Regression include→capture→remove→fresh adapter reads snapshots.

**F7 — demo read admission: FIXED.** Bounded reads check stored/encoded size
before body conversion (notes use character length as a conservative gate and
an exact check after encoding); legacy `note`/`file`/`snapshotFile` enforce
their 8/64 MiB defaults; demo create/save enforce the note/file write ceilings.
Metadata reads no longer call the allocating full-file method.

**F8 — demo inspection validation: FIXED.** Demo now rejects `:`, paths over
1,024 chars, segments over 255, prototype names, control characters, leading
slash/backslash and traversal, matching the server canonical path rules.
Principal regex and null/empty binding normalization remain aligned with the
server; no literal byte-for-byte binding echo is promised.

## Original findings at round 1

| Finding | Round-2 state                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1      | Fixed via immutable capture snapshot + durable marker; no waiver; initial protection still requires verified checkpoint evidence before UI claims. |
| R1      | Kept: bounded growth/short-read refusal; regression for note cap publication.                                                                      |
| R2      | Kept: actual blob type/size vs manifest before read; stdout bounded; metadata SHA-256/deferred.                                                    |
| R3      | Kept: byte client retains `data`; 413/401 paths unchanged.                                                                                         |
| R4/R5   | Fixed F2/F3: bounded opendir, accounting, completeness.                                                                                            |
| R6      | Kept: decoded-note revision parity, stability checks, snapshot SHA-256/deferred.                                                                   |
| R7      | Kept: route-only public caps; internal Store/History reads unbounded; pre-publication write cap; rename/restore legacy bypass.                     |
| R8      | Fixed F7: demo admission/caps/legacy defaults.                                                                                                     |
| I2      | Kept: literal `?`; all non-star operators escaped.                                                                                                 |
| I3      | Fixed F4 (capture/restore consistent) + immutable descent guard.                                                                                   |
| I4      | Kept server parser; demo structural separation and 503 propagation in F6.                                                                          |
| I5      | Kept: null/unavailable usage; top-level health degrades.                                                                                           |
| I6      | Fixed F5/F6 preview/gate/history separation.                                                                                                       |
| I7      | Fixed F8 complete path validation.                                                                                                                 |
| I8      | Kept ordered 409; preview signature now includes reviewed state.                                                                                   |
| I9      | Fixed F1 marker/uncertainty/read-back.                                                                                                             |
| I10     | Kept explicit `AUDIT_FAILED` partial state; no rollback or reconciliation claim.                                                                   |

## UI migration gates

1. Read `recoveryStatus`/`recoveryPolicy`; show `reviewRequired`,
   `capture.state`, `signature`, both exclusion lists.
2. Call `updateRecoveryPolicy(id,includes,true)` only after explicit review.
3. Treat `409 policy-review-required` as review needed; do not report
   protection until a verified checkpoint exists.
4. Preserve old snapshots and show legacy reviewed policies as requiring
   re-review.
5. Treat `AUDIT_FAILED` as access changed but audit missing.
6. Preflight metadata; handle 413 data; display search `truncated`/warnings.
7. Do not claim link-reader adoption or observed protection before evidence.

## Remaining limits / not claimed

- Approval/CAS decision, gate/proposals and UI/navigation/CSS untouched.
- Restart restore with an existing `preSnapshotId` now reaches the same
  policy review check before effects on the normal path, but a dedicated
  restart fault injection was not added; treat restart restore as unproven.
- F2/F3/F7 fixes are source-inspected plus representative tests; no giant
  directory or multi-megabyte demo fixture was allocated in CI.
- No secure erasure, off-device backup, arbitrary external writer lock,
  transactional grant/audit guarantee, rendered desktop/390px/S25 or Task 9
  acceptance is claimed.
- No new approval or whole-feature acceptance.
