# Agent verification hardening — design (approach B)

Date: 2026-12-13
Status: approved 2026-12-13 — branch `agent-verification`, off `develop`.
Step 5 (the portable skill) is deferred at the user's instruction; the seam is that
every artifact below is written as a copyable file.
Scope: two tracks, one shared core. The **repo** gets the executable half; the
**agent harness** (a new skill) gets the portable half, so the same loop works on
the next project without re-deriving it.

## Intent

Adopt the part of Lauren Tan's method that transfers: **every correction ends in a
check, an interface, or a decision record — never in prose.** Prose neither bites
nor travels.

Two targets:
1. `starter` — make the loop cheap and make improvement measurable.
2. The coding agent — package the loop as a skill, so it is carried to future
   projects instead of remembered.

## Why this, and not C

Measured against her four layers, the repo is already ahead of most: `AGENTS.md`
is 92 lines and mostly pointers to executable rules, the parity gate is a complete
`Record` over a closed union (a compile-time constraint, stronger than a lint
rule), `docs/ui-map.md` is the feature map most teams never build, and CI runs
coverage + build + Playwright + axe with `fast-check` property tests present.

Four real gaps, all measured:
- **One-rung ladder.** `AGENTS.md:62` forbids local tests; `tsc --noEmit` alone is
  ~300s. The loop is edit → push → wait → read.
- **No linter.** No eslint/biome/oxlint in devDeps, so the cheapest rule class
  (banned APIs, import boundaries) has no home. Deferred to C deliberately —
  types already carry the design constraints.
- **No agent-callable runtime driver.** `e2e/smoke.spec.ts` is 109 lines and only
  runs in CI.
- **No promotion ledger.** Nothing records `correction → what it became`, so
  improvement is unmeasurable and decays.

## Non-goals

- No ESLint/Biome, no comment ban, no formal methods. Those are C, and the comment
  rule is parked in the wiki until the linter exists.
- CI stays the only **gate**. This design adds observation and cheap checks, not a
  second gate.
- No change to `server/` behaviour, routes, or DTOs.

## Build

### 1. Merge `origin/ci/policy-gates`

The branch already holds `scripts/policy-check.mjs` (226 lines) with three checks
and a fixture suite — i.e. the method, already written, sitting unmerged.

- Check containment first: `git rev-list --left-right --count develop...origin/ci/policy-gates`,
  then `git merge-tree` for conflicts.
- Add `policy` and `policy:test` to `package.json` scripts (`policy:test` does not
  exist yet on the branch as a named script).
- CI order: `npm ci` → `test:coverage` → `build` → **`npm run policy`** →
  `playwright install` → `test:e2e`. `policy` must run after `build`: its `prod`
  check spawns the built server and asserts it refuses without
  `AGENT_OS_PASSWORD`.
- Pass `POLICY_BASE` from the event (`github.event.pull_request.base.sha` /
  `github.event.before`) so the per-commit range is right on PRs and pushes.

### 2. Promotion ledger — `docs/rule-promotions.md`

The artifact that makes the method reproducible rather than aspirational.

| date | correction (what went wrong) | became | verified-bites |
|---|---|---|---|
| 2026-12-13 | agent shipped a UI change without updating the map | `policy-check ui-map` | fixture `ui-map-stale` fails |

`verified-bites` is the load-bearing column: a check nobody has watched fail is a
comment. One line in `AGENTS.md`: **a correction that is not in this ledger has not
been fixed.** Every future fix either adds a row or is explicitly dropped.

### 3. `npm run verify:fast`

`node scripts/policy-check.mjs && tsc --noEmit`.

- **Tests stay out.** `AGENTS.md:62` stands; the script's header says so, so nobody
  "improves" it by adding vitest.
- `tsc` (~300s) runs by default because it is the one failure worth catching before
  a push; `--no-types` skips it for a seconds-long policy-only run.
- This is the fast lane, not the gate. Green here means "worth pushing", nothing
  more.

### 4. The driver — `scripts/drive.mjs <flow> [--phone]`

Tan's "give the agent a way to run the app and use the same debugging tools". Boots
the built server on a random port with a temp workspace, runs one named Playwright
flow from `e2e/flows/`, writes PNGs plus a one-line JSON result to
`artifacts/drive/<flow>/` (gitignored).

Two flows to start: `notes` (create → edit → save → reload, asserting the bytes) and
`shell` (all surfaces render at desktop and 390px). It is an **observation tool, not
a gate** — it produces evidence, not pass/fail, which keeps it clear of the
local-tests ban and of CI's authority.

### 5. DEFERRED — the portable half, skill `agent-friendly-repo`

> Deferred 2026-12-13 at the user's instruction. Not cancelled: the seam is that
> `AGENTS.md`, `docs/rule-promotions.md`, `scripts/policy-check.mjs`,
> `scripts/verify-fast.mjs` and `scripts/drive.mjs` are all written as copyable
> files with no assumption beyond the paths named in their headers. Extracting them
> into a skill is a later copy, not a rewrite. Revisit point: the next repository
> started from this one.

What actually travels is a shape, not a rulebook:

```
SKILL.md                        the promotion rule, the four-artifact skeleton,
                                the cost ladder, when NOT to add a linter
templates/AGENTS.md.example     ≤100 lines, every rule a pointer to a check
templates/rule-promotions.md    the ledger head with the verified-bites column
templates/policy-check.mjs      stripped to the range/commit plumbing + one check
templates/drive.mjs             stripped to boot + one flow
references/sources.md           Tan + Pocock, with what to take from each
```

Acceptance for the skill: a new repo reaches a working `verify:fast` and one
passing policy check in under an hour by copying, without reading this design.

## Order

1 → 2 → 3 → 4. Each lands as its own commit; 1 removes drift, 2 makes the rest
measurable, 3 and 4 are the loop. 5 is deferred above.

## Acceptance

- `npm run policy` exits 0 on `develop`; each of the three fixtures still fails when
  its rule is violated (`npm run policy:test`).
- `npm run verify:fast` is green on a clean tree and non-zero on a commit editing a
  mapped file without the map.
- `node scripts/drive.mjs notes` writes ≥2 PNGs and a JSON line, offline, on a
  clean build.
- Exact-SHA CI green on the merged branch, `policy` step visible in the log.
- The skill's templates install into a throwaway repo and `verify:fast` runs there.

## Decisions taken

1. **Branch ownership** — feature branch `agent-verification`, off `develop`
   (user's instruction, 2026-12-13). `ci/policy-gates` fast-forwarded into it
   cleanly; `develop` was its strict ancestor.
2. **`verify:fast` and tsc** — `tsc` runs by default (~300s, catches the error that
   blocks a push); `--no-types` gives the seconds-long policy-only run.
3. **`e2e/flows` are excluded from `test:e2e`** — otherwise the observation flows
   silently become gates, which is the one claim this design must keep true.
