# UI adoption integration — A + B on the identity-bound Base

Branch `parallel/ui-integration`, worktree
`/opt/data/agent-os/worktrees/ui-integration`, based on `Base/V0.0.1`
`b5e14ea` (contracts round three). Merge order was A then B; each merge was
inspected before the next command ran. CI is the only verification channel: no
local `vitest`/`tsc`/`build` was run.

## Commits

| SHA       | What                                                                  |
| --------- | --------------------------------------------------------------------- |
| `2fc8b8e` | merge `origin/parallel/ui-adoption-a` (`18a7604`) into Base           |
| `946ad0a` | merge `origin/parallel/ui-adoption-b` (`db14dc8`) into Base           |
| `8517dcb` | integration regressions for bounded reads inside foreign identity     |
| `b43687b` | fix the one Base assertion that encoded the replaced listing contract |

CI (`CI`, `npm test` + `npm run build`):

| SHA       | Run           | Result                                                                                                                                       |
| --------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `8517dcb` | `48066559108` | red — one failure: `tests/workspace/repository-wiring.test.tsx` still expected the old `filesPage(id, {cursor: undefined, limit: 500})` walk |
| `b43687b` | `48067056314` | **green** — 33 files / 489 tests, build; `gh run watch --exit-status` exit 0                                                                 |

## Why the two merges needed semantic work

Both branches fork from `5e0b655`. Base gained `1c5d7b5` (repository
destination wiring) and `b5e14ea` (contracts round three) since. Only
`XWorkspace.tsx` conflicted (nine hunks, from A) plus one test hunk from B.

Base had rewritten `XWorkspace` for workspace+path identity: `fileDraftKey`
with the canonical workspace id, `canonicalWorkspaceIdRef` fail-closed
discovery, `noteApiIsScoped`, `workspaceGenerationRef`, `listingRequestRef`,
`workspaceReadyId`/`workspaceSettled`, `foreignWorkspace` gating of
note/trash/search, and a paged walk of up to 10 × 500 entries for a "complete"
tree. A had bounded every read, paged the tree one screen at a time and added
Obsidian link settings. Picking either file wholesale would have deleted an
approved behaviour, so each hunk was resolved by behaviour.

## Reconciliation decisions

1. **Note open = identity gate _then_ bounded read.** `openPath` keeps Base's
   `isNotePath(targetPath) && noteApiIsScoped` condition and calls A's
   `readNoteBounded` behind it. A foreign workspace therefore never reaches the
   canonical note API _and_ canonical notes are never read unbounded.
2. **General file keeps both halves of its identity.** The descriptor comes
   from A (`asWorkspaceFile()` built from authoritative `fileMetadata`, falling
   back to the listing), and every `setGeneralFile` in that path now carries
   `workspaceId: id`, with `syncUrl(path, false, id)` instead of A's
   owner-less `syncUrl(path)`. Without this, the merged surface would compile
   but save bytes and write URLs under the wrong workspace.
3. **One listing pipeline, two behaviours.** `loadWorkspaceFiles(id, {cursor,
append})` keeps Base's workspace-bound request token
   (`token === listingRequestRef.current && workspaceIdRef.current === id`) and
   `listingState` machine, and A's single `FILE_PAGE_SIZE` page, cursor,
   deduped warnings, `loadMoreFiles` and cursor/append-preserving retry.
   - A first-page failure clears the rows and enters `listingState: "error"`:
     Base's fail-closed rule ("a failed listing is unavailable, not empty,
     never the previous workspace's files").
   - An _append_ failure keeps the already-verified rows and keeps
     `listingState: "ready"`, because those rows are authoritative for this
     workspace; that is A-M3's "retrying a continuation appends instead of
     restarting at page one".
4. **A single retryable alert.** Base's foreign-only
   `history-unavailable` block and A's `filesError` block were merged into one
   `role="alert"` region keyed on `listingError`: foreign workspaces keep the
   reviewed copy "Workspace files are unavailable: …", the canonical workspace
   keeps "Workspace file list failed: …", and both offer one "Retry file list"
   button. Two alert nodes would have made `findByRole("alert")` ambiguous and
   double-announced the same failure. A's separate `filesError` state was
   dropped in favour of the single `listingError`.
5. **Search stays canonical-only.** A's `searchNotes` caps/meta/warnings code
   was kept, but the hit list render stays behind Base's `!foreignWorkspace &&`
   gate (A predates that gate, so its version would have rendered canonical
   hits inside a foreign tree).
6. **Workspace adoption resets A's new state.** `adoptWorkspace` now clears
   `filesCursor`, `filesWarnings`, `filesRetry`, `filesLoadingMore` and
   `noteLimit` alongside Base's editor/form/selection resets, so a workspace
   switch cannot carry the previous workspace's page cursor, warnings or
   read-limit panel into the new tree.
7. **Base's "complete tree" walk is gone, deliberately.** It is replaced by
   A's bounded first page plus explicit continuation (approved scope). The one
   Base test that pinned the old call shape (`repository-wiring.test.tsx`)
   was updated to assert the new page contract while still proving the
   destination workspace is read from its own id; no assertion was removed.
8. **B's permissions work needed no semantic change.** `Permissions.tsx`
   merged cleanly; the panel keeps task-bound inspection, the
   `sameInspection` task id comparison and the echoed-identity attestation.
   Base registers the utility (`App.tsx` → `registerPermissionsUtility`), so
   B's report statement that registration is unwired is stale and was not
   acted on.
9. **Review stays untouched.** `src/components/Review.tsx`, `domain/`,
   `src/App.tsx`, `src/client/demo.ts`, `src/app/navigation.ts` and the draft store have
   zero diff against `b5e14ea`: the approval-unavailable state and the
   `AGENT_OS_ENABLE_APPROVAL` gate are exactly as reviewed, and Task 8's
   `DraftStore`/navigation contracts are unchanged.
10. **Test fixture lifecycles.** B's `taskbinding-ui.test.tsx` now awaits
    `app.locals.ready` after `listen()` and gives its teardown `rm`
    `maxRetries`/`retryDelay`, matching the fixture rule the rest of the suite
    follows. No adopted test needed `seedReviewedPolicySync`/
    `seedReviewedDemoPolicy` changes: B's suite already seeds through
    `tests/helpers/policy-fixture.ts`, A's suites mock the api module, and
    `history-panels.test.tsx` already imports `reviewedDemoApi` in Base.
    `A`'s `review-ui.test.tsx` conflict (both branches had made the same
    async-detail-pane fix differently) was resolved to one awaited
    `findByRole` bound to the `rebase` variable.

## New integration regressions (`tests/shell/ui-integration-identity.test.tsx`)

Neither branch tests the overlap, so five tests use a paged, warning-bearing
listing across two workspaces at once:

- a foreign Markdown path reads bounded bytes under its own workspace id and
  never calls `note`/`noteBounded`/`noteMetadata`;
- an oversized foreign file is refused from metadata before any byte request;
- a foreign tree pages (200 per page, cursor on continuation) and keeps only
  its own rows; canonical search is never invoked;
- a page that resolves after the workspace switched away is dropped without an
  error, an empty-success listing or its warnings appearing;
- a failed foreign listing is a retryable error, retried against the same
  workspace and never replaced by the canonical tree.

## Open issues

1. A directory deep link or `revealPath` into a folder that is not in the
   loaded pages cannot focus its subtree until that page is loaded; file deep
   links still open through `fileMetadata`. This is the cost of replacing the
   5,000-entry walk and is not covered by a test.
2. `api.linkSettings()` is read once without a workspace argument and only
   feeds canonical note previews. If foreign Markdown ever gets a preview, it
   needs per-workspace settings rather than the canonical ones.
3. Carried from A: restore reconciliation uses the bounded note read without a
   fresh metadata preflight, and attachment previews read bounded bytes
   without a metadata probe.
4. Carried from B: Review selection/filters are not URL-navigable; the panel's
   binding validation rejects internal whitespace the server would trim and
   accept; the audit list still omits `sessionId`/`revisionBefore`/
   `revisionAfter`.
5. CI is jsdom/HTTP only — no rendered desktop/390px or browser acceptance.
6. The merge commits themselves are not individually CI-verified; the run bound
   to `b43687b` covers their trees because it is a descendant.
