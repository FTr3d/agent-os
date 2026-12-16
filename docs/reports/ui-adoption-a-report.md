# UI adoption A — bounded Notes/history reads, search caps, paging and link settings

> **Fix round 1 (GPT review A-I1/A-I2 + minors):** this document is superseded
> for current behaviour by [`docs/reports/ui-adoption-a-fix-report.md`](./ui-adoption-a-fix-report.md),
> implemented at `66491ba96e4d538f60b165f9fe8e7fd1c19fa208`
> (CI run `48051308731`, GREEN, 410 tests + build). The text below records the
> round-0 report and its original evidence; the fix report is the canonical
> pointer for review, integration and remaining gaps.

Branch `parallel/ui-adoption-a` (own branch; no Base push, no subagents, no new
dependencies). Worktree `/opt/data/agent-os/worktrees/ui-adoption-a`, baseline
`5e0b655` (`parallel/workspace-contracts` with `docs/reference/workspace-contract-freeze.md`
and `docs/reports/workspace-contracts-report.md`). CI is the only verification channel:
no local `vitest`/`tsc`/`build` result is claimed.

## Final state

- Exact implementation SHA: **`afcbb37c755db352e381363deab65bec8746d590`**.
- CI run **`48041139817`** — **GREEN**: `npm test` (26 files, 402 tests) and
  `npm run build`; `gh run watch 48041139817 --exit-status` returned `0` and the
  run's `headSha` equals the SHA above.
- UI review is not claimed: GPT review of this slice is pending and independent.
  Rendered desktop/390/phone evidence was not gathered here.

## CI trail (every run, exact SHA)

| SHA                                        | Purpose                      | Run           | Result                                                                                                                                                                                                                                                      |
| ------------------------------------------ | ---------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `d8e457912a165c1b26fbf0329afb28b6b2eadc2e` | RED: new contract tests only | `48038943999` | RED — 13 intended failures (7 `history-wiring`, 3 `history-panels`, 3 `note-preview`); every pre-existing test passed                                                                                                                                       |
| `7cc30e14fb46d6c619c3e2ee007e2f877051594a` | implementation               | `48039602387` | RED — one inadequate test fixture (the "oversized" case still stubbed the readable current side) plus the known `navigation.test.tsx` timing flake (`Workspace menu` queried immediately after re-login; the same SHA's failed-test rerun passed that test) |
| `afcbb37c755db352e381363deab65bec8746d590` | fixture fix + implementation | `48041139817` | **GREEN**                                                                                                                                                                                                                                                   |

No assertion was weakened or removed to reach green. The `navigation.test.tsx`
failure was not waived as "environmental": it is a pre-existing race in the test's
own `getByRole` after `waitFor(() => active("Notes"))`, it passed on the rerun of
the same SHA and on the final SHA, and it remains timing-sensitive under CI load
(as already recorded in `docs/reports/workspace-contracts-report.md`).

## Adoption matrix (`docs/reference/workspace-contract-freeze.md` §7)

| Contract                                                                     | Actual usage                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preflight reads before unknown/grown bytes                                   | `XWorkspace` calls `api.noteMetadata(path)` before a note read and `api.fileMetadata(workspaceId, path)` before a general-file read; `FileHistory` calls `client.fileMetadata` / `client.snapshotFileMetadata` before every diff read. The listing entry is only the fallback when an adapter has no metadata method.                                                                                                                                                           |
| Bounded byte reads                                                           | `api.noteBounded(path, 8 MiB)` for notes (editor open and post-restore reconciliation), `api.fileBounded(id, path, 512 KiB text / 8 MiB image)` for general files and attachment previews, `client.fileBounded` / `client.snapshotFileBounded` at a 1 MiB per-side diff bound in `FileHistory`.                                                                                                                                                                                 |
| 413 handling (`FILE_TOO_LARGE`, `SNAPSHOT_FILE_TOO_LARGE`, `NOTE_TOO_LARGE`) | `ApiError.data.size`/`.limit` are parsed; the UI renders the authoritative size and the effective limit it saw ("This file is 683.6 KB, above the 512.0 KB limit enforced for this read", "This note is 9.0 MB … 8.0 MB note-read limit") and never claims truncation. Deliberate full download stays the existing byte link.                                                                                                                                                   |
| Search caps / truncation / warnings / truthful labels                        | `api.searchNotes(q)` replaces the legacy hit-array call in the search effect. The panel labels the scope ("Indexed Markdown note contents only…"), shows hits shown vs `limit`, `filesScanned`, `bytesRead` and `caps`, renders `truncated` as "These results are not proven complete", and lists skipped paths with `too-large`/`unreadable`/`scan-budget`/`file-budget` wording.                                                                                              |
| Authoritative Obsidian link settings                                         | `api.linkSettings()` is read on Notes mount. `resolveObsidianNote`/`resolveObsidianNotePath` take an optional format (DTO or string): `relative` reads source-relative only, `absolute` vault-root only, `shortest` keeps the unique-suffix search, and no configured format keeps today's conservative root/relative ambiguity refusal. The preview states its provenance (`source:"obsidian"` vs documented `default`) and an unavailable read stays visibly unresolved-safe. |
| Actual loaded files count / truncation / cursor continuation / retry         | `loadWorkspaceFiles` fetches **one** bounded page (`limit: 200`) instead of ten eager pages, keeps `nextCursor`, appends on a visible **Load more files** action, dedupes paths, shows `Loaded N workspace files` with whether more exist, lists `WorkspaceFileWarning`s, and surfaces a failed listing with **Retry file list** instead of swallowing it.                                                                                                                      |

## Preserved behaviour

- Reviewed Notes race fixes are untouched: selection/identity tokens, leaving
  drafts, saved-draft reconciliation, delayed restore/rename/trash guards, draft
  preservation for newer text, and URL sync all keep their previous semantics.
  The only change inside those paths is that reconciliation reads use the same
  bounded note read.
- Existing props/semantics: `XWorkspace` still takes `reportDirty`/`requestedPath`/
  `onOpened`; `FileHistory` still accepts an injectable `client` and all previous
  required methods; `RestorePreview` is unchanged. No `App`, navigation or draft
  edits; no new SDKs or dependencies.

## Files changed

- `src/components/workspace/XWorkspace.tsx`, `src/components/notes/NotePreview.tsx`,
  `src/components/workspace/FileHistory.tsx`, `src/components/workspace/x-workspace.css`,
  `src/components/workspace/file-history-panels.css`.
- Tests: `tests/workspace/history-wiring.test.tsx`, `tests/workspace/history-panels.test.tsx`,
  `tests/notes/note-preview.test.tsx`.
- **Ownership deviation, disclosed:** one line in `tests/shell/app.test.tsx` changed the
  existing "content search failures are visible" spy from `api.search` to
  `api.searchNotes`, because the Notes surface now adopts `searchNotes`. The
  assertions and the error text are unchanged. This file was outside the assigned
  test list; it is called out for the controller to review/merge deliberately.

## Remaining limits (explicit, not accepted)

- Legacy adapters without `searchNotes` still fall back to `api.search` and get no
  completeness claim; adapters without metadata fall back to the plain byte read.
  Production `httpApi` and the demo implement the new methods.
- Notes above 8 MiB cannot be edited in this surface (no bytes are fetched); the
  byte/download route remains the deliberate escape hatch. General text over
  512 KiB and images over 8 MiB stay preview-limited. History diffs are bounded to
  1 MiB per side and say so.
- The file tree shows at most one 200-entry page until the user loads more; the
  Markdown note list still comes from `entries()`.
- The reader only narrows interpretation for unqualified targets; a target that is
  missing under the configured format stays unresolved rather than falling back to
  the other interpretation, and true ambiguity stays inert.
- Search remains note-content scope only. Recovery policy/usage settings UI,
  repository dialog, full workspace/general-file history entry points and
  navigation/URL state are other slices and are not claimed here.
- No rendered desktop/390/phone or physical-device acceptance is claimed, and the
  independent GPT review of this slice is still pending.
