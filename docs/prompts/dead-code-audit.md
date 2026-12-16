# Dead-code audit — skill choice and a prompt to run later

Written 2026-12-13. Run this **after** the shell, the UI and a few features exist —
a census is only meaningful once there is enough code for referents to be missing.

---

## 1. Which skills to load

**Load `simplify-code`.** It is the only skill here whose _method_ fits: four narrow
reviewers instead of one broad one, **Chesterton's Fence** (`git blame` before removal),
risk tiers (SAFE / CAREFUL / RISKY), and — the part that matters most — this pitfall,
verbatim:

> **Over-trusting dead code tools.** `knip`, `ts-prune`, and `depcheck` flag exports that
> ARE used dynamically (string-based imports, reflection). Always `search_files` for the
> symbol name before removing — a clean tool report is not proof.

Its default scope is a _diff_ ("recent changes"), not a repository. Use its reviewer
structure and risk tiers, and replace the diff with the census below.

**Load `superpowers:dispatching-parallel-agents`** if the repo is large enough to split
by area (server / notes UI / shell / docs-and-fixtures) — four independent sweeps, one
per area, is exactly the case that skill covers.

**Load `superpowers:verification-before-completion`** before you report anything as
done. The branch being green is the only acceptable evidence.

**Do not load `rea:reverse-engineer-anything`.** It opens with "Skip REA for ordinary
source-repository architecture analysis" — it is for shipped binaries and packages. This
is a source repo.

**Do not load `ponytail-debt`.** It greps `shortcut:` comments; it is a different ledger.

`impeccable` will fire on its own and is _not_ a dead-code tool — it detects design
patterns (it found `.review-row.selected` as a "side tab", which turned out to be dead
CSS). Take its findings as hints, not as a census.

---

## 2. The prompt

Paste everything below into a fresh session in this repo.

> **Dead-code audit of the whole repository. Report first, delete second, one commit per
> area, and the only gate is a green GitHub Actions run on `Notes`.**
>
> **Constraints that override anything below**
>
> - `AGENTS.md` is law. Read it first. CI is the only test gate — never run tests or the
>   suite locally; `npx tsc --noEmit` is allowed and required before each push.
> - No new dependencies. `npx` runs of tools that are not added to `package.json` are
>   fine; `npm install` is not.
> - Never delete a file or selector that a test, a fixture, a doc, or a string registry
>   references. When in doubt it is KEEP, not DELETE.
> - Preserve behaviour exactly. This is a census and a cleanup, not a refactor. If a
>   finding would change behaviour, it goes in the report as RISKY and is not applied.
>
> **Phase 0 — the ledger.** Create `.superpowers/sdd/dead-code-audit/progress.md` with a
> header naming the branch and the base commit. Append per-phase results as you go. Keep
> it even if you stop early.
>
> **Phase 1 — mechanical census (evidence, not conclusions).**
>
> 1. `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` — unused locals, imports and
>    parameters. This is the highest-signal single command; capture the full list.
> 2. `npx knip --no-progress --reporter compact` (or `npx ts-prune`) — unused files,
>    exports and dependencies. Treat every hit as a _candidate_, never as proof.
> 3. Dead CSS: extract every selector from `src/**/*.css` (including inside media
>    queries), then check each selector's class against `src/**/*.tsx` and `src/**/*.ts`.
>    Report each with its referent count. Use a script, not eyeballing.
> 4. Dead routes and endpoints: list every `req.path ===` and regex route in `domain/`,
>    then grep `src/client/api.ts` for each. An endpoint the client never calls is a candidate
>    (report it, do not delete it — some are deliberately API-only).
> 5. Dead assets, fixtures and scripts: `tests/browser/`, `data/`, `scripts/`, `docs/` references.
>
> **Phase 2 — verification of every candidate (this is the real work).**
> For each candidate, before it can be classified DELETE, prove all of:
>
> - `search_files` for the bare name across `src/`, `domain/`, `shared/`, `tests/`,
>   `tests/browser/`, `docs/` and `package.json` — including inside string literals.
> - Not reached through a string registry: command ids registered by
>   `registerShellCommand`, `AGENT_TOOLS` / `AgentToolId`, `PARITY`, `SURFACES`,
>   CSS classes built by template or conditional `className`, `data-*` hooks used by
>   tests, Playwright selectors in `tests/browser/`.
> - Not a migration shim, a compat path, or an error path that only fires on failure
>   (`git blame` the line and read the commit message — `simplify-code`'s Chesterton's
>   Fence rule).
> - Not used only by a test fixture or a doc that itself is live.
>
> **Phase 3 — classify, in the report, before deleting anything.**
> One table row per candidate: `path:line | kind (file/export/selector/route/local) | referents found | verdict DELETE / KEEP / RISKY | one-line reason`.
> KEEP rows must name what still refers to it. RISKY rows must name the behaviour that
> could change.
>
> **Phase 4 — apply, in risk order, one commit per area.**
>
> - SAFE (unused imports, unused locals, orphaned CSS selectors with zero referents,
>   commented-out code): apply, commit per area (`chore(dead-code): …`), push, read CI.
> - CAREFUL (unused exports/files whose only referent was another dead item): apply as a
>   group so the referent chain is removed together, push, read CI.
> - RISKY: do not apply. List them for the user with the behaviour at stake.
>   Each commit body names what was removed and why the referents proved it safe.
>   After each push: `gh run list --branch Notes --limit 1` then
>   `gh run view <id> --json conclusion`. Red → fix, never force through.
>
> **Phase 5 — report.** End with: counts by kind (deleted / kept / risky), the three
> biggest near-misses (things that looked dead and were not), and anything the census
> could not see (dynamic construction, runtime-only class names, external consumers).
>
> **Do not**: rename anything, restructure a module, "fix" a band-aid, or delete a test
> because it "looks unused" — a test with no failing assertion is still the contract.

---

## 3. Command cheat-sheet

```bash
npx tsc --noEmit --noUnusedLocals --noUnusedParameters   # unused locals/imports
npx knip --no-progress --reporter compact                # files/exports/deps
npx ts-prune --error                                     # alternative export census
grep -rn "req.path ===" domain/app.ts | wc -l            # route count
git blame -L<n>,<n> <file>                               # why does this exist
gh run list --branch Notes --limit 1                     # the gate
```

## 4. Known traps in this repo

- **String registries**: `registerShellCommand` ids, `SURFACES`, `AGENT_TOOLS`,
  `AgentToolId`, `PARITY`, chat tool names. Nothing imports them; they are matched by
  string at runtime. A grep for the identifier will miss a live feature.
- **The demo adapter** (`src/client/demo.ts`) must satisfy the same `Api` type as the real
  client, so a "dead" client method is often kept alive only by the demo. Check both.
- **CSS classes** are plain strings, often composed conditionally; several exist only to
  be asserted by tests. Zero `.tsx` hits is not zero referents.
- **`tests/browser/seed.ts` and `data/`** are loaded by scripts, not imports.
- **`shared/` is compiled by both sides** — an export used only by a test is still live
  if the test pins a contract.

## 5. What "done" looks like

A green CI run on `Notes`, a committed report with every candidate classified, and a
`progress.md` a later session can resume from. Deletions that cannot be proved safe are
still in the report as RISKY — that is a finished audit, not an incomplete one.
