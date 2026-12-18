# Verification

GitHub Actions is the only gate. This file is the contract it enforces, not a log
of runs — the run is the record. `docs/guides/testing.md` says what the suites cover.

## The four jobs, and `verify`

`.github/workflows/ci.yml` runs four jobs in parallel; none waits on a build, so
the first red one is the whole answer.

| Job         | Runs                                                                                                                               | Red when                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`    | `npm run format:check`                                                                                                             | prettier would rewrite a file in the path list (`package.json` — it includes `docs` and `*.md`)                                                   |
| `policy`    | `npm run policy:test`, `npm run typography:test`, `npm run typography`, `npx tsc -p config/tsconfig.server.json`, `npm run policy` | a gate's own fixture no longer proves it fails, a font-size under `src/` is below the floor, or one of the policy gates below reports a violation |
| `test`      | `npm run test:coverage`                                                                                                            | a Vitest test fails, or coverage drops under the thresholds in `config/vitest.config.ts`                                                          |
| `build-e2e` | `npm run build` (`tsc --noEmit`, `vite build`, server compile), `npx playwright install --with-deps chromium`, `npm run test:e2e`  | the client or server type check, the Vite build, or any Playwright spec fails                                                                     |

`verify` needs `[format, policy, test, build-e2e]` with `if: always()`. It does no
work of its own: it fails when any dependency is not `success`. It is the single
required check for branch protection, so renaming or dropping a job above turns
`verify` red instead of silently removing a gate.

Two checkout details matter. `policy` uses `fetch-depth: 0` because the diff gates
(`ui-map`, `breaking`, `ui-audit`) read the commits between `POLICY_BASE` and
`HEAD`. `policy` and `test` both remove the host `git-lfs` filter first: the
clone-guard fixtures commit raw bytes, and the app asserts no filter ever runs.

## Policy gates

Six gates live in `scripts/policy/gates/`, one module per rule, run through
`scripts/policy/index.mjs`. `npm run policy` runs all of them; each also has its
own npm script (`npm run policy:ui-map`, etc.) or can run as
`node scripts/policy/index.mjs ui-map`. `npm run policy:test`
(`scripts/policy/tests/*.test.mjs`) exercises every gate in a throwaway git repo,
so a deleted call or a widened rule fails there instead of passing silently in
CI.

| Gate         | Command                     | Violation it reports                                                                                                                                                                                                                                                                            |
| ------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui-map`     | `npm run policy:ui-map`     | the map cites a file that does not exist, or a commit edits a `src/` file the map cites without updating `docs/ui-map.md` in that same commit                                                                                                                                                   |
| `breaking`   | `npm run policy:breaking`   | a commit declaring `BREAKING` does not add an entry (20 characters or more) to `docs/notes-deferred-features.md` in that same commit                                                                                                                                                            |
| `ui-imports` | `npm run policy:ui-imports` | a `src/` file imports the npm package `cn` (or `cn/…`), or `package.json` declares a dependency named `cn`                                                                                                                                                                                      |
| `ui-origin`  | `npm run policy:ui-origin`  | a file under `src/components/ui/` has no row in the `## Component inventory` table in `docs/ui-component-audit.md`, names an origin outside `animate-ui`, `shadcn`, `composition`, `custom`, or claims a registry origin while composing foreign components and importing no registry primitive |
| `ui-audit`   | `npm run policy:ui-audit`   | a row for a file that is gone, a duplicate row, a file with no row, a reason shorter than 20 characters, a `custom` row without an exemption reason, or a commit that adds, removes or renames a `src/components/ui/` file without changing the table in that same commit                       |
| `prod`       | `npm run policy:prod`       | `dist-server/domain/index.js` is missing, or a production start with no `AGENT_OS_PASSWORD` does not exit non-zero with `Refusing to serve a network app without authentication`                                                                                                                |

The `prod` gate needs a server build first, which is why `policy` compiles
`config/tsconfig.server.json` before `npm run policy` — server only, because the client
bundle is irrelevant to it and would add minutes to the job that exists to be
quick.

These are presence checks. They prove a map row or a register entry was written,
not that it is accurate; review owns accuracy. Diff range: `POLICY_BASE` when it
is set and present in the clone, otherwise the tip commit only (the gate prints a
`note:` when a force-pushed base is missing).

## Typography

- `npm run typography` (`scripts/typography/check.mjs`) reads every `font-size:`
  declaration in `src/**/*.css` and in the CSS built inside `src/**/*.{ts,tsx}`
  template literals, and fails anything under the 11px floor (`rem` and `em`
  against a 16px root).
- `npm run typography:test` proves the gate still fails below the floor.
- `tests/browser/typography.spec.ts` measures what Chromium computed: the rail tab labels
  against the floor, the note body at the body floor with its prose inside the
  15–16px / 1.6–1.7 band, the preview paragraph in the same band, and the chat
  thread at the body floor. The source gate cannot see the cascade, so both are
  needed.

## Local carve-out

This much runs before a commit:

```bash
npx tsc --noEmit   # ~300s on the deploy box — foreground, generous timeout
npm run format     # writes; the `format` job checks the same path list
```

Tests do not. `npm test`, `npm run test:coverage`, `npm run test:e2e` and any
single Vitest or Playwright file are CI's job: the runner has the browser, the
data dir and the fixtures the suite expects, and a push proves more than a local
run does.

## Reading a red run

```bash
gh run list --branch <branch> --limit 1
gh run watch <id> --exit-status
gh run view <id> --log-failed
```

Fix, commit, push, read the run again. `breaking` and `ui-audit` failures that say
a later documentation commit does not repair an earlier one must be fixed in the
offending commit — amend or rebase, not a follow-up.

## Host directory permissions

New workspace registrations, import sources and export destinations must be inside the data directory or a directory named in `AGENT_OS_ALLOWED_ROOTS`. On Linux, separate absolute directories with a colon, for example `AGENT_OS_ALLOWED_ROOTS=/srv/notes:/srv/exports`. Restart the service after changing it. Grant access only to folders the operator should be able to read and write. The filesystem root and symlink aliases are rejected. State, history and Git metadata remain protected.

Existing registrations remain available. Removing a folder from the allowlist does not revoke a previously registered workspace. External import and export folders need explicit permission even if they were used before this update.
