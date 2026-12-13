# Verification and red/green record

Tests run real Express HTTP servers on random loopback ports with temporary storage, including React integration tests using jsdom + real HTTP (fetch is only rebased to the test server, not a fake API). The Vitest suite requires no browser executable or download. A separate Playwright smoke test exercises the real UI in Chromium; CI downloads that browser. Filesystem fixtures are disposable. Parent will do browser review separately.

Observed vertical slices during construction:

1. X create/read/update: initial `npm test` failed loading absent `server/app.js`. Implemented service/transport; 1 test passed.
2. Folder/rename/trash/restore: test failed `expected 404 to be 201` for missing folder endpoint. Implemented lifecycle; 2 passed.
3. Task readiness/outcomes/Work: failed `/tasks` returned Not found instead of `[]`. Implemented JSON task service and simulation adapter; 3 passed.
4. Sandbox/request guards: added traversal, symlink, Origin/Host/JSON and concurrent revision checks. Host assertion initially failed because Node fetch rewrote custom Host; raw `node:http` request verified actual Host guard. API checks passed.
5. React lifecycle: failed on missing App, then caught ambiguous duplicate New note accessible name. Built modular frontend and clarified empty-state action; X create → edit/save → safe preview → rename → trash → restore passed against real HTTP.
6. Draft/conflict/Work: React tests exercise theme/filter draft preservation, canceled navigation, external edit conflict, task→Work context and outcome gate. New robustness tests failed `500` versus expected `413`; corrected HTTP payload handling. Added storage-root rechecks for swapped workspace symlink. Test also caught rapid post-save board selection racing refresh; disabled task edit actions while busy and awaited enabled controls.

Final commands: `npm ci`, `npm test`, `npm run build`, `npm audit`. See handoff for actual final output. Existing Vitest 3 dependency advisories discovered by npm audit were removed by upgrading to Vitest 5; not ignored.

Browser-preview red/green slices added: missing demo module → seeded sample note persistence; missing folder method → full note lifecycle/path/collision/revision checks; missing tasks method → transition/outcome/simulation rules; missing project methods → workspace flows (add/brief/advance/complete, link and open notes, archive/undo, filters), link validation, completion gate, revision conflicts, delete safety and v1→v4 migration; raw JSON/storage exceptions → preserved invalid/versioned data and actionable storage errors; raw HTTP parser errors and wrong adapter selection → graceful errors and exact explicit-mode selection; missing DEMO label → all five React surfaces, saved/reopened sample content and no fetch calls. Ingestion/review slices added: synthetic Hermes/Codex SQLite fixtures, turn-status rules (error ≠ success), cursor dedupe, digest/link resolution, policy specificity/conflicts/revocation, proposal apply/deny/conflict/rebase through the gate, review UI loading/empty/denied/apply states, and the single-user auth gate (cookie, wrong password, allowed host, origin). Existing filesystem integration tests still exercise the default local mode.

Deliberate coverage limits: no screenshot assertions (the Playwright smoke is behavioral, not visual), no deployed HTTPS or tailnet test, no cross-process crash-recovery fault injection. The Playwright smoke runs at desktop and phone widths and includes an axe serious/critical check on the phone shell. Production auth is covered at the HTTP level; temp roots assume a trusted OS owner, so the symlink tests do not prove adversarial filesystem isolation.

## Quality gates

- `npm run test:coverage` runs the Vitest suite with V8 coverage; thresholds cover the file, policy, gate, ingest and notes core.
- `npm run test:e2e` runs `e2e/smoke.spec.ts`: create/edit/save/preview/reload a note at 1400×900, a phone-width shell at 390×844, and an axe serious/critical check.
- `tests/auth-cookie.test.ts` covers tampered, expired and malformed cookies plus secret rotation; HTTPS requests receive a `Secure` cookie.
- `tests/normalizers.property.test.ts` uses fast-check for the workspace-path and Markdown-URL invariants.
- Every fixture teardown `rm`s with `maxRetries`/`retryDelay`: fixtures close their HTTP server asynchronously, so a write can land mid-walk and `rm` then throws `ENOTEMPTY`. `force` alone does not retry.
