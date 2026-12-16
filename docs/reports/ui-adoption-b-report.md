# UI adoption B report — task-bound permission inspection

Branch: `parallel/ui-adoption-b` (own branch; Base was not pushed).
Base: `5e0b6553` (`docs: record review dispositions and tighten read/link
validation`). Contract freeze: `docs/reference/workspace-contract-freeze.md` §5.

## Final state

- Exact GREEN implementation/test SHA: **`e555dc054e8f8f6845f76886e13f4faa67624294`**
  (short `e555dc0`).
- CI workflow `CI`, run **`48039695644`**, job `147385452496` — **success**:
  `npm test` (27 files, 387 tests) and `npm run build` at the exact SHA above.
- RED evidence first: run **`48038670915`** at `092288c` failed on the new
  suite before the component change (details below).
- No Base push, no subagents, no new dependencies, no demo/App/nav/api/type or
  server edits, and no local vitest/tsc/build result is claimed. Verdicts are
  GitHub Actions only.

## What was adopted

### 1. Task-bound inspection with an attested echo (`Permissions.tsx`)

- The inspector now carries `taskId` alongside `sessionId` into
  `api.permission(principal, path, verb, sessionId?, taskId?)` (the fifth
  argument from the frozen contract). A task-scoped grant is allowed only when
  the inspected task matches; typing the task id into the session field never
  authorizes it.
- `InspectContext` gained `taskId`; `sameInspection` compares it, so late
  responses for an older task binding are dropped by the existing
  generation + immutable-context guard.
- The result is attested against `EffectivePermission`'s echoed identity
  **before** it is rendered. A response with a different `workspaceId`,
  `principal`, `path`, `verb`, `sessionId` or `taskId` is discarded and
  replaced with a visible error; the panel never shows a decision it cannot
  tie to the exact request. This extends the reviewed fail-closed pattern
  rather than replacing it.
- The result pane renders the echoed inspected workspace id and the exact
  inspected bindings (`Session … · task …`, `none` when unbound) instead of
  implying a binding that was not sent.
- Help copy no longer says the check accepts a session binding only. Task
  binding is a bounded, trimmed, non-whitespace value validated locally before
  any request (same rule the panel already applied to session bindings).

### 2. Review state stays component-level (no fake navigation persistence)

`Review.tsx` keeps its reviewed single-use approval authority contracts and
component-level selection/status/source filter defaults unchanged. Selection,
filter, source filter and pane state were **not** pushed into a URL store or
localStorage, because the shared normalizer/App props that would make
`ReviewSelection` navigation state durable are outside this component-only
ownership. The audit item remains a documented gap (below), not a simulated
feature.

### 3. Preserved reviewed fixes

- Permissions: `invalidateInspection` on mutation start and settle (result
  cleared, not relabelled); `authoritative`/`managementReady` gating so a
  failed or foreign-workspace load keeps stale management read-only; revoke
  copy that does not claim effective denial with overlapping grants; retryable
  failed create/revoke. The new binding/workspace attestation runs inside the
  same generation guards, so mutation-invalidated or superseded results still
  cannot surface.
- Review: approval only from the server `reviewProposal` response, single-use
  `reviewToken` bound to the reviewed content, authoritative replacement when
  the proposal changed, and generation guards on load/target/approval. No
  decision is synthesized from list state. Unchanged.

## CI evidence

| Commit    | Scope                                              | Run           | Result                                                                                                                                                                                                       |
| --------- | -------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `092288c` | `tests/taskbinding-ui.test.tsx` only (RED)         | `48038670915` | red — all four new tests failed because the panel had no task-binding field/echo; the same run also hit the known timing-sensitive `tests/shell/app.test.tsx` "Moved to trash" case, untouched by this slice |
| `3b66bd0` | task-binding inspection + echoed attestation       | `48039148745` | red — `tests/review-ui.test.tsx` "rebasing a conflict…" read the detail-pane Rebase button before the async target load finished                                                                             |
| `e555dc0` | wait for the async detail pane in that review test | `48039695644` | **green** — 27 files, 387 tests, build                                                                                                                                                                       |

The review-test change replaces a synchronous `getByRole` on an
asynchronously rendered detail-pane action with `findByRole`; no assertion was
removed or loosened. The RED run's `app.test.tsx` failure reproduced the
timing sensitivity already noted in the contracts report and is out of this
slice's ownership.

## Files changed

- `src/components/settings/Permissions.tsx` — task binding input/validation, taskId in
  the request context, echoed-identity attestation, binding echo in the result,
  truthful help copy.
- `tests/taskbinding-ui.test.tsx` (new) — real HTTP server; task-only grant
  denies without the task binding and with a session value equal to the task
  id, allows with the matching task, denies with a different task; unsafe task
  binding rejected with zero permission requests; late task-bound reply
  ignored after the task changes; mismatched workspace echo and mismatched
  binding echo fail closed with no Allowed/Denied result.
- `tests/review-ui.test.tsx` — one wait for the async detail pane (timing
  robustness only).
- `docs/reports/ui-adoption-b-report.md` — this report.

`src/components/review.css`, `src/components/settings/permissions.css` and
`tests/agents/permissions-ui.test.tsx` were not modified; the existing permissions
suite passes unchanged against the adopted panel.

## Gaps — explicit, not accepted

1. **Review selection/filters are not URL-navigable.** Back/Forward survival
   for Review selection, status and source filters needs the shared
   normalizer/read/write contract and App props (`navigation.ts`, `App.tsx`);
   both are owned outside this component-only slice. The component keeps
   documented defaults; no persistence is faked.
2. **Permissions panel registration is still not called by the application.**
   `registerPermissionsUtility()` remains exported and tested but unwired
   because App/shell wiring is out of scope. Actual-shell access, auth loss
   during a pending confirmation, nested dialog keyboard behavior and
   desktop/390px light/dark runs remain open.
3. **Binding whitespace rule is stricter than the server.** The server trims
   bindings and accepts internal spaces up to 200 characters; the panel
   rejects any whitespace up front (as it already did for session bindings).
   This fails closed with a clear message but means a task id containing a
   space cannot be inspected from this panel.
4. **Audit UI still omits `sessionId`, `revisionBefore` and `revisionAfter`**
   when present; unchanged minor finding, not part of this adoption.
5. **No claim about pre-review startup capture.** The panel does not state that
   a human reviewed recovery exclusions before the first automatic capture;
   that product decision is unchanged and unclaimed.
6. **Browser/rendered evidence absent.** CI is jsdom/HTTP only; no real
   browser or device run was performed.

GPT review of this adoption is pending; this report is not approval of broader
Task 6, navigation persistence, or shell wiring.
