# UI adoption A — fix round 1 (GPT review A-I1, A-I2 + minors)

Own branch `parallel/ui-adoption-a`, same worktree
`/opt/data/agent-os/worktrees/ui-adoption-a`. Scope was held to the owned Notes
components and their three test files: no `App`, navigation, backend, API or
shared-type edits, no Base push, no subagents, no new dependencies. CI is the
only verification channel (no local `vitest`/`tsc`/`build`).

Reviews read in full before editing:
`.superpowers/sdd/2026-12-07-workspace-ux/ui-adoption-a-review-gpt.md`
(reviewed HEAD `cc146fa`, both Important findings and four Minors).

## Exact CI trail

| SHA                                        | Purpose                                   | Run           | Result                                                                                                                       |
| ------------------------------------------ | ----------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `cc146fa`                                  | previously reviewed tip (round-1 start)   | `48042011508` | GREEN attempt 2 (attempt 1 lost to the known intermittent `app.test` timing failure; identical source passed in `afcbb37`)   |
| `a317cfa099157d0b9172406f10e934f306ac2953` | RED: new A-I1/A-I2/minor regressions only | `48050662886` | RED — exactly 8 intended failures (3 history-wiring, 3 history-panels, 2 note-preview), 402 pre-existing tests still passing |
| `66491ba96e4d538f60b165f9fe8e7fd1c19fa208` | fix implementation                        | `48051308731` | **GREEN** — `gh run watch … --exit-status` = 0; 26 files / 410 tests + `npm run build`                                       |

No assertion was weakened or removed. The only pre-existing test touched in this
round is the local fixture `fakeClient` in `tests/workspace/history-panels.test.tsx`, which
now declares the bounded methods that the reviewed contract requires.

## A-I1 — missing settings can no longer open a wrong existing note

- `resolveObsidianNote`/`resolveObsidianNotePath` now distinguish three inputs:
  a configured format (string or `{ newLinkFormat }` DTO — unchanged caller
  compatibility), **`null` = unknown**, and omitted = the legacy
  conservative-uniqueness mode that no production caller uses.
- Under `null`, after the explicit `./`, `../` and `/` branches, resolution
  stops: `{ path: null, reason: "missing" }`. Explicit forms remain safe and
  usable; unqualified links render inert.
- `XWorkspace` tracks `linkSettingsStatus` (`loading | ready | error |
unsupported`). Only `ready` passes the DTO to the resolver; pending/error/
  unsupported pass `null`. A failed read shows truthful copy
  ("Obsidian link settings are unavailable (…); unqualified links stay inert,
  only ./ ../ and / links resolve.") plus a **Retry link settings** button that
  re-runs the authoritative read. A successful DTO (including honest
  `source: "default"`) is authoritative and narrows the format exactly as before.
- Regressions (actual component flow, `history-wiring`): a relative-format vault
  seeded as `Daily/Today.md` + root `Plan.md` with a rejected settings read —
  the old code made `[[Plan]]` open root `Plan.md`; the test asserts no link
  role, an inert "Unresolved note: Plan", the unchanged heading, then a
  successful retry resolving under the loaded authoritative format. A deferred
  (pending) settings read gets the same inert assertion before resolving.
  Unit coverage in `note-preview.test.tsx` pins `null` semantics, explicit forms
  and authoritative `relative`/`absolute` outcomes for the same target.

## A-I2 — FileHistory never bypasses the bounded diff read

- The effect now pre-checks `client.fileBounded` and
  `client.snapshotFileBounded` before any read. If either is missing it renders
  a `state: "unsupported"` panel: "This history adapter cannot read file bytes
  under the 1.0 MB diff bound, so no diff was computed and no bytes were read.
  Restoring is unaffected; expose bounded file reads to enable diffs." — and it
  issues **no** `file`/`snapshotFile` call.
- Metadata stays optional: when present it is preflighted and an oversized side
  is skipped without bytes; when absent the bounded read itself enforces the
  1 MiB bound (413 → limit panel). Metadata alone no longer admits a legacy read.
- Regressions (`history-panels`): a legacy-only client's `file`/`snapshotFile`
  spies are never called (and no diff label exists); a client with metadata but
  no bounded methods is refused without touching `file`; a client with bounded
  methods and no metadata produces the diff through exactly the two bounded
  calls.

## Minor findings

- **A-M1** — skipped-side copy now reads "No bytes were read from the skipped
  side", never claiming nothing was read at all.
- **A-M2** — in shortest and legacy no-format modes, a bare target whose
  basename is not unique is ambiguous _before_ any exact root/relative match
  (`Plan` with `Plan.md` + `Other/Plan.md` stays unresolved); a uniquely
  qualified suffix (`Other/Plan`) still resolves. Authoritative `relative`/
  `absolute` exact-path behaviour is unchanged.
- **A-M3** — a failed listing retry keeps the failed request's cursor and append
  mode (`filesRetry`), so retrying a failed continuation appends instead of
  silently restarting at page one; the loaded rows stay visible. Initial-load
  retry restarts page one as before. Regression asserts `first.txt` survives and
  `second.txt` appends (2 loaded, no alert, Load more gone).
- **A-M4** — added the focused deferred/failure regressions above (rejected and
  pending settings, legacy and missing-bounded refusal, bounded-without-metadata,
  continuation retry). Claims are narrowed below rather than claiming the whole
  freeze checklist.

## Claims narrowed (what is actually implemented)

- Metadata preflight is verified for the **main note open**, the **general-file
  open** and **both sides of a history diff**. It is _not_ claimed for restore
  reconciliation (which uses the bounded note read and silently keeps the old
  editor if that read rejects) or for attachment previews (bounded read, no
  fresh metadata probe; 413 collapses to the unavailable-image placeholder).
- Paging: one 200-entry page per action, opaque cursor, path/warning dedupe and a
  request sequence that drops stale completions; the sequence guard is unchanged
  and not newly regression-tested here.
- Link safety: unqualified targets are inert while the format is unknown; the
  resolver never falls back between interpretations under an authoritative
  format.
- No rendered desktop/390/phone, real-browser or whole-feature acceptance is
  claimed, and GPT re-review of this round is required.

## Integration notes

- Files changed this round: `src/components/workspace/XWorkspace.tsx`,
  `src/components/notes/NotePreview.tsx`, `src/components/workspace/FileHistory.tsx`,
  `src/components/workspace/x-workspace.css`, `src/components/workspace/file-history-panels.css`,
  `tests/workspace/history-wiring.test.tsx`, `tests/workspace/history-panels.test.tsx`,
  `tests/notes/note-preview.test.tsx` (+ this report and the pointer in
  `docs/reports/ui-adoption-a-report.md`).
- The repository-wiring worker may touch `XWorkspace.tsx` on the canonical old
  branch. Integration is per-file: merge this branch or port the hunks in
  `XWorkspace.tsx` (link-settings status/retry, paging retry, bounded reads) and
  take `NotePreview.tsx`/`FileHistory.tsx` wholesale. No shared checkout is
  needed and no Base branch was pushed.
