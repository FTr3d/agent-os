# Agent OS — working rules

Read this before changing anything. CI owns the mechanical rules; this file owns
the judgement CI cannot make, plus where to look when a run goes red.

## What the product must be

- The agent is an accelerator, never the mechanism. Anything it can do, a person
  does by hand, and a capability only the agent can reach is **unbuilt**, not
  deferred.
- A surface is a page, not a card, and the chrome around it is the same chrome on
  every surface. No top bar, no footer bars, no subtitle repeating the tab.
- Ink surfaces, one violet accent for actions, `--link` for references, semantic
  hues only for status, always paired with a word.
- Type sizes are in `docs/design.md`. Nothing gets small enough to squint at.

## UI work: components come from a registry before they come from you

Resolve each element in this order, and stop at the first hit:

1. **Animate UI** (`@animate-ui` in `components.json`, package
   `@animate-ui/react`): animated Radix primitives (`dialog`, `tabs`, `select`,
   `checkbox`, `progress`, `sidebar`, …), four buttons (`buttons-theme-toggler`,
   `buttons-liquid`, `buttons-flip`, `buttons-github-stars`), page transitions,
   backgrounds and per-icon motion wrappers. **It has no dropdown-menu, tooltip,
   popover, context-menu, sheet, command or separator** — finding none is
   expected, not a broken registry; say so once and move on.
2. **shadcn** (`@shadcn`) for every behavioural primitive step 1 does not cover.
3. **Keep what exists** only when neither registry expresses it. Row-level
   buttons — rail tabs, note rows, file rows, menu items, dock icons — are the
   standing exception: they carry the product's own geometry, and a `Button`
   wrapper buys markup and a utility-layer fight, not behaviour.

Add components with the CLI, never by hand-copying registry JSON:

```bash
npx shadcn@latest add dropdown-menu tooltip popover sheet command alert --yes
npx shadcn@latest add @animate-ui/buttons-theme-toggler --yes
```

## Verification

- **GitHub Actions is the only gate. Never run tests locally — not the suite, not
  a single file.** `.github/workflows/ci.yml` runs four jobs — `format`, `policy`,
  `test`, `build-e2e` — and a `verify` aggregate that is required on `main`.
  `docs/guides/verification.md` names every check and the command that runs it alone.
- **Codex auto-reviews every PR — PRs only, never a bare branch.** A change is
  reviewed only once it is a PR: push the branch, open the PR, then read the
  comments (`gh pr view <n> --comments`, inline ones via
  `gh api repos/{owner}/{repo}/pulls/<n>/comments`) and treat them as direction,
  not chatter: fix what they name, and where they name a missing check, add the
  test or gate to `.github/workflows/ci.yml` so it runs on GitHub. A check that
  only runs locally does not exist.
- Before a commit: `npx tsc --noEmit` (a type check, not a test; ~300s, run it in
  the foreground) and `npm run format`.
- When a run is red, iterate on CI: `gh run list --branch <branch> --limit 1`,
  `gh run watch <id> --exit-status`, `gh run view <id> --log-failed`. Fix, commit,
  push, read the run again.

## Process

- Branch `develop`; `main` is production, behind a PR and a green `verify`. Never
  push a failing branch. `dev.agent.kamara.studio` is the preview, hot-swapped
  from a green `develop`, always after CI passes.
- Open the PR as soon as the branch has something reviewable. Work left on an
  un-pushed or un-PR'd branch is work Codex never read, so it is unreviewed.
- Deleting a surface or a route is a product decision, not a cleanup: name what
  capability leaves the UI before you do it.
