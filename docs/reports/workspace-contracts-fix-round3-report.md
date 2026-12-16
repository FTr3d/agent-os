# Workspace contracts — round-3 repair report

Base: `parallel/workspace-contracts` @ `2e4e9b3` (round-2, not approved).
This round addresses the two independent re-review reports
(`workspace-policy-rereview2-gpt.md`, `workspace-read-rereview2-gpt.md`) only.
Verification is CI-only: every claim below is asserted by a committed test in
`tests/workspace/workspace-contracts-regressions.test.ts` or `tests/workspace/recovery.test.ts`,
executed by the repository workflow on the exact SHA reported with this branch.
No local vitest/tsc/build result is claimed.

## F1 / C1 — durable review authority

**Contract now.** Authority is a per-workspace durable record at
`state/review/<workspace-key>.json` with states `publishing | committed |
revoked | uncertain`. Only `committed` for the exact policy signature
authorizes capture. Publication order is:

1. durable `publishing`/`revoked` fence record (retires old authority first),
2. durable policy file,
3. durable `committed` record (only when `acknowledge:true`),
4. parser readback of the policy file, verified against the published version.

A failure at any step raises an in-memory fence (`uncertain`, plus `publishing`
while the update is in flight) and writes a durable `uncertain` record before
returning 503. `captureSnapshot` refuses while `publishing` or `uncertain` is
set for that workspace, so a visible `committed` record is never consumed as
authority before its final directory fsync returns, and a fresh store instance
over the same files reads `uncertain` and refuses. A successful explicit retry
clears both the in-memory fence and the durable record (`committed`).

**Tests (real fs fault injection).**

| Test                                                                         | Injected boundary                                                                                                                        | Assertion                                                                                                      |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `F1: a committed record is not authority while its final fsync is in flight` | `FileHandle.sync` of the third directory sync (the committed record's) throws `EIO`; the same store's `review()` runs _during_ that sync | `reviewed:false` mid-publication, 503, same store false, fresh store false, then a clean retry makes both true |
| `F1: a failed committed-record file fsync never authorizes a fresh instance` | `FileHandle.sync` of the committed record's temp file throws before its rename                                                           | 503; same and fresh false; the on-disk record is not `committed`                                               |
| `F1: a failed committed-record rename never authorizes a fresh instance`     | `rename` into the record path (2nd: committed) throws                                                                                    | 503; same and fresh store false                                                                                |
| `F1: a failed policy readback fences this instance and restart`              | `readFile` of the policy file during readback throws                                                                                     | 503; same and fresh store false                                                                                |

Limits: these are in-process fault injections against real filesystem handles,
not an OS-level power-cut test. Residual, disclosed in the freeze doc: if the
`uncertain` fence write itself also fails (storage refuses writes), the
process stays fenced and the 503 says the durable fence could not be written; a
fresh instance may then still observe the pre-failure record, which is not
distinguishable from a completed publication by the files alone.

**C1 restart boundary.** `runRestoreJournal` now admits the current reviewed
policy and re-checks that every planned change path is still policy-covered
_before_ any effect, regardless of whether the journal already carries a
`preSnapshotId`; the admitted includes are threaded through every file write
and the post-effect verification instead of being re-read per file. A live,
not-yet-applied refusal aborts the journal durably (so a later review cannot
silently replay it), while a partially applied journal stays
`recovery-required` and blocked.

Test `C1 restart: an existing preSnapshotId cannot resume a restore after
review is revoked` (real journal, simulated process loss after the first
applied file, fresh `History`/`Recovery`/policy store) revokes review, restarts,
and asserts every workspace byte is unchanged, the journal remains
`recovery-required`, and status reports `recoveryRequired` and
`reviewRequired`. Before this change the same schedule resumed the remaining
files and only refused at the post-effect checkpoint.

## P1 — per-workspace authority

Authority and fences are keyed per workspace (`state/review/<hash>.json`), so a
review or save for workspace B cannot revoke workspace A. Test
`P1: review authority is per workspace and cannot be revoked sideways`:
ack A, ack B, capture A admitted; revoke B; A still admitted, B refused;
re-ack B; both admitted, including from a fresh store.

## P2 — one immutable version per DTO and per restore revalidation

`policy()` and `captureSnapshot()` share one `admission()` read: `includes`,
derived `signature`, `reviewed`, `reviewedAt` all come from the same stored
record; there is no second `get`. `revalidate()` compares the preview signature
and derives the rescan includes from one `policy()` result. Test
`P2: the policy DTO never mixes versions across two reads` publishes a
different policy inside the first `get` and asserts exactly one read and a DTO
with `includes:[]`, the `[]` signature and `reviewed:false`. Test
`P2: restore revalidation cannot mix a reviewed signature with new includes`
changes the policy inside revalidation (leaving the admitted version's includes
intact) and asserts the pre-effect admission refuses with
`409 policy-review-required`, the file is not rewritten, and the journal is
aborted rather than replayed.

## P3 — demo whole/folder restore scope

`restorePreview` computes one policy version, refuses a target snapshot that
contains a path the current policy excludes (mirroring the server manifest
admission), excludes currently excluded files and folders from the removal
plan, and binds that same version into the preview token; `applyRestore` reads
policy once for its binding comparison. Tests: `P3: whole restore refuses
excluded historical targets` (`.env` captured while included, then excluded:
preview 409, bytes preserved) and `P3: whole restore preserves currently
excluded files` (`.env` created while included, earlier snapshot restored
whole, `.env` not in any change and still present afterwards). Structural
history validation is unchanged and separate from this policy admission.

## F7 — exact UTF-8 byte admission

`utf8Length()` counts UTF-8 bytes without allocating an encoded copy (lone
surrogates count as the 3-byte replacement `TextEncoder` emits);
`base64Length()` derives decoded size without decoding. Demo note,
note-metadata, note-backed file, fixture file and snapshot paths now compare
exact bytes before conversion, and fixture sizes are derived from stored
content instead of the persisted `size` field (listing metadata included),
with the final actual-byte guard retained. Tests:
`F7: exact UTF-8 admission refuses before the body is encoded` (`€€`: six
bytes, limit 2; `noteBounded`, `fileBounded`, `snapshotFileBounded` and both
metadata calls, with a `TextEncoder` spy proving the target body is never
encoded), `F7: understated stored sizes are derived from content, not trusted`
(size 1 on current and snapshot copies; state stays loadable, listing reports
6, both bounded reads 413 with `size:6`), and `F7: legacy note reads enforce
the default cap in bytes, not characters` (3 Mi UTF-16 units ≈ 9 MiB UTF-8,
injected outside the public create path: `note()` 413 `NOTE_TOO_LARGE` size
9437184).

Limits: the legacy 64 MiB note-backed `file` default is fixed by the same
non-allocating admission but is not exercised with a multi-megabyte fixture;
no giant physical fixture or memory measurement is claimed. The demo remains a
browser-storage demo, not a host filesystem boundary.

## Not in scope / not claimed

Approval/CAS authority, grant/audit partial-effect debt, clone lifecycle,
desktop/390px/physical device, Task 9, whole-feature acceptance, and any
restore concurrency guarantee beyond the tests above. CI green is representative
regression evidence for this diff, not an exhaustive adversarial proof.
