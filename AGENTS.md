# Agent OS — working rules

Read this before changing anything. It says what the product must be and names the
gate that fails when it isn't. It is short on purpose.

## AI parity is a hard rule

Every capability works with the agent and without it. The agent is an accelerator,
never the mechanism.

- `AgentToolId` (`shared/types.ts`) is a closed union and `PARITY`
  (`shared/parity.ts`) a complete `Record` over it, each row typed by `kind`:
  `read` and `environment` write nothing and say so; `write` and `proposal` must
  also name their `revision` contract, and a writing tool must advertise the
  `baseRevision` that row names. Enforced twice: the type check in `build-e2e`
  fails on a missing row, and `test` — `tests/parity.test.ts` — pins the kinds and
  the advertised parameter. Do not work around either.
- Both paths make the same revision-checked write. No agent-only mutation. Enforced
  by `test` — `tests/agent-write-parity.test.ts` drives the hand route and the tool
  against identical fixtures and requires the same bytes, revision and 409s.
- The client never imports `server/`. Enforced by `test` — `tests/parity.test.ts`.
  If a UI feature needs agent code to function, the feature is inverted.
- A capability only the agent can reach is **unbuilt**, not deferred.

## UI work: components come from a registry before they come from you

Resolve each element in this order, and stop at the first hit:

1. **Animate UI** (`@animate-ui` in `components.json`, package
   `@animate-ui/react`). It supplies animated Radix primitives (`dialog`, `tabs`,
   `select`, `checkbox`, `progress`, `sidebar`, …), four buttons
   (`buttons-theme-toggler`, `buttons-liquid`, `buttons-flip`,
   `buttons-github-stars`), page transitions, backgrounds and per-icon motion
   wrappers. **It has no dropdown-menu, tooltip, popover, context-menu, sheet,
   command or separator** — finding none is expected, not a broken registry; say so
   once and move on.
2. **shadcn** (`@shadcn`) for every behavioural primitive step 1 does not cover:
   `dropdown-menu`, `context-menu`, `tooltip`, `popover`, `sheet`, `command`,
   `alert`, `separator`, `scroll-area`, `switch`, `skeleton`, `avatar`.
3. **Keep what exists** only when neither registry expresses it, and say why in the
   commit message. Row-level buttons — rail tabs, note rows, file rows, menu items,
   dock icons — are the standing exception: they carry the product's own geometry,
   and a `Button` wrapper buys markup and a utility-layer fight, not behaviour.

Every file under `src/components/ui/` needs a row in the `## Component inventory`
table in `docs/ui-component-audit.md`: origin (`animate-ui`, `shadcn`,
`composition`, `custom`), what it imports, and a reason — `custom` needs an
exemption reason. Enforced by `policy` — `ui-origin` and `ui-audit` in
`scripts/policy-check.mjs`: a new file without a row fails CI, and a later docs
commit does not repair the commit that added it.

Add components with the CLI, never by hand-copying registry JSON; import `cn` from
`@/lib/utils`, not the npm `cn` package (`policy` — `ui-imports`):

```bash
npx shadcn@latest add dropdown-menu tooltip popover sheet command alert --yes
npx shadcn@latest add @animate-ui/buttons-theme-toggler --yes
```

## A visible change updates the UI map

`docs/ui-map.md` maps every visible region and control to the component and selector
that draw it. When a pass adds, moves or removes something a user can see, update
that surface's table in the same commit — selectors are the durable anchor, line
numbers drift. Enforced by `policy` — `ui-map`: editing a cited `src/` file without
the map in that commit fails, and so does citing a file that no longer exists. A UI
change that leaves the map stale is unfinished.

## Verification

- **GitHub Actions is the only gate. Never run tests locally — not the suite, not
  a single file.** `.github/workflows/ci.yml` runs four parallel jobs — `format`,
  `policy`, `test`, `build-e2e` — plus `verify`, which is the required check: red
  unless all four succeeded. What each job runs is `docs/verification.md`.
- `npx tsc --noEmit` before every commit — a type check, not a test, and the one
  failure worth catching before a push (`npm run build` runs it too). Run it in the
  foreground with a generous timeout; it takes ~300s on the deploy box.
- `npm run format` on anything you touch: `docs` and `*.md` are in the path list.
- When CI is red, iterate on CI: fix, commit, push, read the run again.
  `gh run list --branch <branch> --limit 1`, `gh run watch <id> --exit-status`,
  `gh run view <id> --log-failed`.

## Shell and design invariants

- 58px icon strip, one 260px rail, surfaces own the rest. The rail's tab row is
  `Notes · Archive · Sessions` (`Archive` only for the canonical workspace), in the
  panel header beside the collapse chevron, on every surface. Enforced by
  `build-e2e` — `e2e/design-invariants.spec.ts` (grid tracks, collapse, no sideways
  scroll) and `e2e/shell-nav.spec.ts` (the row, its labels, one line at 260px, out
  of reach while collapsed).
- A surface is a page, not a card: no border, no radius, no inset around its
  content; Notes and Chat fill the content area edge to edge. Enforced by
  `build-e2e` — `e2e/design-invariants.spec.ts`.
- No top bar, no footer bars inside a surface, no page subtitle repeating what the
  tab already says. Judgement — no gate.
- Type floor: labels and body never drop below it, and body prose sits at 15–16px
  on a 1.6–1.7 line height. Enforced by `policy` — `scripts/typography-check.mjs`
  (every declaration under `src/`) and `build-e2e` — `e2e/typography.spec.ts` (what
  Chromium computed).
- Colour: ink surfaces, one violet accent for actions, `--link` for references,
  semantic hues only for status, always paired with a word. Enforced by `test` —
  `tests/tokens.test.ts` pins accent ≠ link and every semantic role in both themes;
  the pairing is judgement.

## Process

- Branch `app-shell` for UI work; `main` is production. Never push a failing branch.
  `dev.agent.kamara.studio` is the preview, hot-swapped with
  `~/bin/preview.sh app-shell` on the VPS, always after CI is green.
- Deleting a surface or a route is a `BREAKING` commit that names what capability
  leaves the UI and records it in `docs/notes-deferred-features.md` with a revisit
  point, in that same commit. Enforced by `policy` — `breaking`; a later
  documentation commit does not repair an earlier one.
