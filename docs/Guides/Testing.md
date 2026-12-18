# Testing — what the suites cover, and where the limits are

The gate itself is in `docs/Guides/Verification.md`: four CI jobs, `verify` as the
required check, and the exact command for every policy and typography check.
Nothing here is run locally; CI is the only place the suites execute.

## What runs where

- **Vitest** — `npm run test:coverage`, over `tests/**/*.test.{ts,tsx}`
  (`config/vitest.config.ts`). Suites boot real Express HTTP servers on random loopback
  ports with temporary storage; the React integration tests drive jsdom against
  that same server — `fetch` is rebased to it, never faked. Coverage is
  collected from the file, policy, gate, ingest and notes core with thresholds
  set in `config/vitest.config.ts`.
- **Playwright** — `npm run test:e2e`, over `tests/browser/`, at 1400×900 (`desktop`) and
  390×844 (`mobile`). The `webServer` runs `tests/browser/seed.ts` and then the real dev
  server with `AGENT_OS_DISABLE_AGENT_TOOLS=1`. That flag is parity made real:
  the note flow types, saves and reloads with agent tools unregistered, so
  nothing in e2e can pass if a person's flow needs the agent. Chrome is
  downloaded by CI, never by a local run.
- **`node:test` gate fixtures** — `npm run policy:test` and
  `npm run typography:test` run each gate in a throwaway git repo against a
  deliberate violation, so a deleted check or a widened rule fails there.

`tests/helpers/setup.ts` is test infrastructure, not product behaviour: it guards jsdom's
missing `matchMedia`, `ResizeObserver`, SVG geometry and Range layout, and it
translates synthetic textarea-style input into CodeMirror transactions for the
suites that still speak the editor's former contract. Real user input is
untouched (`globalThis.__noteEditorNativeInput`).

## Deliberate coverage limits

- **No screenshot or visual-diff assertions.** Playwright is behavioural. The
  rendered facts it does own are geometry and typography — `tests/browser/design-invariants.spec.ts`,
  `tests/browser/shell-nav.spec.ts`, `tests/browser/typography.spec.ts` — because jsdom has no layout
  engine and no cascade, so those bands cannot be checked in Vitest.
- Accessibility is checked at the serious/critical level by axe in
  `tests/browser/smoke.spec.ts` and `tests/browser/calendar-e2e.spec.ts`, not as a full audit.
- No deployed HTTPS or tailnet test, and no cross-process crash-recovery fault
  injection. Production auth is covered at the HTTP level (`tests/client/auth*.test.ts`,
  plus the `prod` gate's startup refusal).
- Temporary roots assume a trusted OS owner, so the symlink and traversal tests
  prove the app's checks, not adversarial filesystem isolation.

## Fixtures

Every fixture teardown `rm`s with `maxRetries`/`retryDelay`: fixtures close their
HTTP server asynchronously, a write can land mid-walk, and `rm` then throws
`ENOTEMPTY` — `force` alone does not retry. Fixtures are disposable and never
point at a real vault.

## History

Earlier revisions of this file kept a construction log of red/green slices. Those
runs described shells that no longer exist and are superseded by the runs
themselves: read the CI run, not a pasted summary. What survives from the log is
the pattern — a new capability starts red against a test that names the missing
endpoint, module or behaviour, and the implementation turns it green in the same
commit.
