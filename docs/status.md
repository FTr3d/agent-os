# Delivery status

## Live approval is disabled in this release

Decision (user, 2026-12-08, `wiki/05-decisions.md`): **fail-closed**. Live
approval of agent proposals is deliberately disabled until an enforceable
storage/writer-ownership contract exists.

- `POST /api/proposals/:id/apply` and `POST /api/proposals/:id/approve` refuse
  with HTTP 403 `{"code":"approval-disabled"}` and an explicit message. Nothing
  is written; the proposal keeps its status.
- Authentication (optional password cookie), permission evaluation, proposal
  state/content checks and the audit entry still run first. A caller without a
  grant sees the ordinary 403 `{"code":"denied"}`; a stale proposal or a
  changed/replayed review token still gets its 409 conflict/review response.
- Every refusal is audited (`proposal.apply` / `proposal.approve`, outcome
  `denied`).
- `GET /api/proposals`, `review`, `reject` and `rebase` still work: reading,
  comparing and declining proposals never writes note bytes. The Review UI shows
  an explicit **"Approval unavailable in this release"** state on the typed
  refusal and stops offering the action.
- Demo/browser mode is unaffected: it never writes real bytes and keeps its
  simulated apply flow and DEMO labels.

**Why:** between the final content check and the rename publication an
arbitrary external writer can overwrite or recreate the target while the UI
marks the proposal Applied. That defect was reproduced by review on
`parallel/approval-authority-fix` at `0f47e95` (reports under
`.superpowers/sdd/2026-12-07-workspace-ux/`); read-to-rename is not a
compare-and-swap. The write path is kept as the seam for the future ownership
contract rather than deleted.

**Local-testing opt-in:** `AGENT_OS_ENABLE_APPROVAL=1` re-enables the reviewed
write path. It is unsafe on any vault another process can write and must not be
used for normal operation. CI exercises it only through the existing
approval-authority and Review-UI suites.

## Historical: v1 ingestion and review slice

The sections below describe the earlier ingestion/review slice (`feat/...`
branch, 41 tests) and are retained as history; they do not describe current
behavior or current verification.

Branch: `feat/ingestion-review` (local commits; not pushed pending approval).
Base: `main` 4a3f481 plus `feat/projects-tab` 4e44172 merged in.

## Verified in this environment

- `npm test`: 8 files, **41 tests passing** (notes lifecycle, Projects, ingestion
  normaliser, Codex/Hermes fixtures, policy, proposals, API, Review UI, auth).
- `npm run build`: client type-check, Vite build, server compile all pass.
- Browser checks at 1400px and 390px: no horizontal overflow
  (`scrollWidth === innerWidth`), Review rail/detail/actions reachable, nav fits,
  demo apply and permission-denial flows exercised in a real Chromium.
- Production shape exercised with `NODE_ENV=production AGENT_OS_PASSWORD=…`:
  `/` served the built UI, `/api/files` returned 401 without a cookie, login
  returned a signed cookie, the same request then returned 200.
- Ingestion was exercised against **synthetic** Hermes/Codex SQLite fixtures and,
  read-only, against this hosted instance's Hermes `state.db`: 12 sessions, 67
  turns (59 completed, 6 failed, 2 unknown), 1,058 tool calls, 1,082 tool results,
  476 reasoning items; 10 titled sessions and 12 with token totals. Only
  aggregates were printed. The user's Omarchy stores were not read.

## Implemented

1. **Ingestion contract** — `docs/ingestion-contract.md`; stable composite ids,
   turn status rules, cursor semantics, dedupe key, extraction limits.
2. **Adapters** — Hermes local SQLite, Hermes cloud REST, Codex SQLite. Explicit
   column projection (never `SELECT *`), read-only handles, unknown item types
   tolerated, per-thread pagination, per-session cursors, sources probe.
3. **Workspace primitive** — id/name/root/excludes/daily pattern in
   `state/workspace.json`; `AGENT_OS_WORKSPACE` override; no global root.
4. **Notes surface** — content search, daily note, existing tree/read/edit/
   preview/conflict-safe save/create/rename/trash/restore.
5. **Review surface** — source-filtered proposal rail, digest, exact proposed
   Markdown, apply/reject/rebase, denial → explicit grant, source states.
6. **Permissions** — principal × scope × verbs × binding, default deny, most
   specific wins, conflicts deny, revoke, audit at one write chokepoint.
7. **Auth / shell** — optional single-user password, signed HttpOnly cookie,
   host and origin allowlists, built UI served by the API in production.

## Not verified / needs the user's host

- Real Hermes cloud REST response shapes (endpoint and token required).
- Real Hermes local `messages` status fields; without them turns stay `unknown`.
- Real Codex column names beyond the verified four; discovered via
  `PRAGMA table_info`, but not exercised against the 44,868-row store.
- Tailnet reachability from the S25, `tailscale serve`, TLS and phone pass.
- Obsidian itself opening the generated links; the app follows
  `.obsidian/app.json` and path-qualifies duplicates in tests, but a real vault
  was not opened.

## Next (in the user's order)

1. Notes UI hardening on a real vault (rename/move impact, folder operations).
2. Proposals across multiple sessions per day; dedupe when a session is resumed.
3. Shell: sign-out UI, session expiry messaging, mobile detail pass.
4. Only then runtime adapters and Kanban-as-primary.

No pushes, merges, deployments, live-account writes or Kanban cards were made.
