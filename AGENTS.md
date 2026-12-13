# Agent OS — working rules

Read this before changing anything. It is short on purpose.

## AI parity is a hard rule

Every capability works with the agent and without it. The agent is an accelerator,
never the mechanism.

- `AgentToolId` (`shared/types.ts`) is a closed union; `PARITY` (`shared/parity.ts`) is a
  complete `Record` over it. Adding a tool without naming the hand path that does the same
  thing fails `tsc`. That compile error is the rule — do not work around it.
- Both paths make the same revision-checked write. No agent-only mutation.
- The client never imports `server/`; `tests/parity.test.ts` enforces it. If a UI feature
  needs agent code to function, the feature is inverted.
- A capability only the agent can reach is **unbuilt**, not deferred.

## UI work: components come from a registry before they come from you

Every UI pass — new control, replacement, or cleanup — resolves each element in
this order, and stops at the first hit:

1. **Animate UI** (`@animate-ui`, declared in `components.json`, npm package
   `@animate-ui/react`). What it actually supplies: animated Radix primitives
   (`dialog`, `tabs`, `select`, `checkbox`, `progress`, `sidebar`, …), four
   buttons (`buttons-theme-toggler`, `buttons-liquid`, `buttons-flip`,
   `buttons-github-stars`), page-transition components, backgrounds, and per-icon
   motion wrappers. **It has no dropdown-menu, tooltip, popover, context-menu,
   sheet, command or separator.** Searching for those and finding nothing is the
   expected result, not a broken registry — say so once and move on.
2. **shadcn** (`@shadcn`) for every behavioural primitive the first step does not
   cover: `dropdown-menu`, `context-menu`, `tooltip`, `popover`, `sheet`,
   `command`, `alert`, `separator`, `scroll-area`, `switch`, `skeleton`, `avatar`.
3. **Keep what exists** only when neither registry expresses it — and then say so
   in the commit message with the reason. Row-level buttons (navigation tabs, file
   rows, menu items, dock icons) are the standing example: they carry the
   product's own geometry, and a `Button` wrapper buys markup and a utility-layer
   fight, not behaviour.

Record the decision in `docs/ui-component-audit.md` — one row per element kind,
with the reason. The next pass inherits decisions instead of re-deriving them.

Add components with the CLI, never by hand-copying registry JSON:

```bash
npx shadcn@latest add dropdown-menu tooltip popover sheet command alert --yes
npx shadcn@latest add @animate-ui/buttons-theme-toggler --yes
```

After any add, check that new files import `cn` from `@/lib/utils` (not the `cn`
npm package) and that they live under `src/components/ui/`.

## A visible change updates the UI map

`docs/ui-map.md` maps every visible region and control to the component and
selector that draw it. When a pass adds, moves or removes something a user can
see, update that surface's table in the same commit — selectors are the durable
anchor, line numbers drift. A UI change that leaves the map stale is unfinished.

## Verification

- **GitHub Actions is the only gate. Never run tests locally — not the suite, not a
  single file.** Push the branch and read the run. CI executes coverage, build and
  Playwright e2e, so it is a fuller check than anything local.
  `gh run list --branch <branch> --limit 1`, `gh run watch <id> --exit-status`,
  `gh run view <id> --log-failed`.
- `npx tsc --noEmit` before every commit — a type check, not a test, and the one
  failure worth catching before a push. It takes ~300s on the deploy box, so run it
  in the foreground with a generous timeout.
- When CI is red, iterate on CI: fix, commit, push, read the run again.

## Shell and design invariants

- 58px icon strip, one 260px rail, surfaces own the rest. The rail's tab row
  (`Notes · Chats · Archive · Sessions`) lives in the panel header next to the
  collapse chevron and is present on every surface.
- A surface is a page, not a card: no border, no radius, no inset around a
  surface's content. Notes and Chat both fill the content area edge to edge.
- No top bar, no footer bars inside a surface, no page subtitle repeating what the
  tab already says.
- Type floor: 11px labels, 12px body; body prose 15–16px at 1.6–1.7 line height.
- Colour: ink surfaces, one violet accent for actions, `--link` for references,
  semantic hues only for status, always paired with a word.

## Process

- Branch `app-shell` for UI work; `main` is production. Never push a failing
  branch. `dev.agent.kamara.studio` is the preview and is hot-swapped with
  `~/bin/preview.sh app-shell` on the VPS, always after CI is green.
- Deleting a surface or a route is a `BREAKING` commit that names what capability
  leaves the UI. Record it in `docs/notes-deferred-features.md` with a revisit
  point.
