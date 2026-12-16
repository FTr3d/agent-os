# Notes substrate slice — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or
> `superpowers:executing-plans`. Steps use checkbox syntax for tracking.

**Goal:** Make notes the real substrate of the app — deletable Projects, a working save path, notes
that live in a workspace you imported, the link graph visible, and a note contract (types,
relations, templates) that later lenses can build on.

**Architecture:** Seven tasks in dependency order. Each lands as its own commit and leaves the suite
green. Tasks 1–4 are the shippable slice; 5–7 prepare the view layer without shipping a view.

**Tech Stack:** TypeScript, React + Vite (client), the existing `Store`/workspace file API (server),
Vitest + Playwright. No new dependencies.

**Spec:** [2026-12-12-notes-as-a-core-system-design.md](../specs/2026-12-12-notes-as-a-core-system-design.md)

## Global Constraints

- **No new runtime or dev dependencies.** Everything below is buildable from what is installed —
  including the frontmatter handling in task 6, which must not add `remark-frontmatter`.
- **Every file write is revision-checked.** `store.update(path, revision, content)` already throws a
  409 with "Note changed. Reload before retrying; your draft is retained" (`domain/core/store.ts:710-716`).
  Never add a write path that skips the revision.
- **Markdown stays Obsidian-valid.** No app-only link or embed syntax may reach a note body.
- **A relation is a frontmatter list of wikilinks, never a private key** (spec §5.2). Anything that
  would need an id instead of a link is not a relation.
- **AI parity is a gate, not a preference (spec §1, Q16).** Every agent tool added here needs a UI
  equivalent performing the same revision-checked mutation, and the suite must pass with agent tools
  disabled. Keep the tool ↔ UI-command table current; a tool without a row is unfinished.
- **A rename preserves the URL (spec §1, Q17).** `store.rename` records old → new in `moved.json`,
  and the loader redirects a `?path=` that no longer resolves. Never put an `id:` key in a note.
- **Unknown frontmatter bytes are preserved.** The rule already enforced by
  `src/components/notes/properties.ts:404-541` extends to every write this plan adds.
- **Tests live in `tests/`**, one file per contract, named after the surface.
- `npx tsc --noEmit` and `npx vitest run` must be clean before each commit. Do not push.

## Review Focus

The conditions the spec implies but no single task's tests would catch on their own:

1. **A `conflicted copy` file appears in the workspace mid-edit** — Syncthing's normal behaviour. The
   user expects the note they are typing in to keep working, and the duplicate to appear as an
   ordinary note rather than an error.
2. **A related note is renamed** — every other note whose frontmatter listed it must follow. The user
   expects a project page's task list to still resolve after they rename a task note, and today it
   would not (§5.2 / task 6).
3. **A note is renamed or deleted in Obsidian between import and export** — the user expects export to
   name what it could not reconcile instead of overwriting or silently dropping it.
4. **The same note open in two tabs** — the second save must surface a conflict, not clobber the first.
5. **Frontmatter the properties editor cannot parse** (nested maps, anchors, multi-line strings) —
   the user expects a named refusal and an untouched file, never a partial rewrite.
6. **An agent proposal applies to a note whose revision changed after review** — the proposal must
   rebase or refuse, never overwrite the newer text.

---

## 1 · Delete the Projects surface

**Files**

- Delete: `src/components/Projects.tsx` (1,646 lines), `domain/projects.ts`
- Modify: `src/app/navigation.ts`, `src/App.tsx`, `src/client/api.ts`, `src/components/shell/ShellStrip.tsx`,
  `src/components/workspace/XWorkspace.tsx`, `src/components/tabs/tabState.ts`, `shared/types.ts`,
  `domain/app.ts`, `domain/seed.ts`, `src/client/demo.ts`, `docs/product.md`, `docs/status.md`
- Test: `tests/client/demo.test.ts`, `tests/shell/task8-races.test.tsx`, `tests/shell/navigation.test.tsx`,
  `tests/shell/keyboard.test.tsx`, `tests/shell/app.test.tsx`

- [ ] Remove `Projects` from `SURFACES` (`src/app/navigation.ts:3-8`); renumber the g-chords so
      `g 1 Notes · g 2 Kanban · g 3 Chat`.
- [ ] Delete the 8 project routes in `domain/app.ts:849-871+` and drop `Project`, `ProjectStatus`,
      the `entityId` project branch and the "Projects status filter" field.
- [ ] Delete `Project`/`ProjectStatus` from `shared/types.ts:13-25` — `taskIds` and `notePaths` go with them.
- [ ] Replace the demo adapter's project fixtures with nothing; keep the demo adapter's shape valid.
- [ ] Update tests that import the component or `api.projects`; delete the assertions that only
      existed to exercise project CRUD, keep any that pin navigation.

**Accept** — `SURFACES` has three entries; `npx tsc --noEmit` clean; suite green; `?surface=Projects`
falls back safely instead of throwing.
**Breaks** — `tests/shell/task8-races.test.tsx` (project race cases) is deleted with its subject; say so in
the commit body, per the regression note in the spec.

```bash
git commit -m "refactor(projects): delete the Projects surface

BREAKING: no project list, no task grouping under an outcome, no note→project
attachment until the view primitive lands. Recorded as a deliberate regression
in docs/specs/2026-12-12-notes-as-a-core-system-design.md §3."
```

## 2 · The editor saves

**Files**

- Modify: `src/components/workspace/XWorkspace.tsx` (draft → save), `src/App.tsx` (leave guard), `src/client/api.ts`
  (no change expected — `save` exists at `:211`), `docs/status.md`
- Test: recover `tests/shell/app.test.tsx`, `tests/workspace/history-wiring.test.tsx`,
  `tests/notes/notes-panes.test.tsx`, `tests/workspace/repository-workspace-identity.test.tsx` from `edcae6b^`
  (`git show edcae6b^:tests/shell/app.test.tsx`) and re-point them at the new behaviour

- [ ] Write a failing test: type into the editor, let the debounce elapse, assert exactly one
      `PUT /api/file` carrying the revision returned by the read.
- [ ] Write a failing test: reload after typing shows the saved text.
- [ ] Write a failing test: a 409 response keeps the draft on screen and offers "reload" and
      "overwrite" — overwrite re-sends with the fresh revision.
- [ ] Write a failing test: navigating away with a pending save prompts once.
- [ ] Implement a 600ms trailing debounce with save-on-blur and save-on-route-change; show a
      `saved · 12:04` / `saving…` indicator in the editor footer.
- [ ] Invert the assertion at `tests/shell/app.test.tsx:97-98` — the shell now _has_ a save affordance —
      and keep its raw-`fetch` seeding for setup.

**Accept** — typing survives a reload; a second tab editing the same note gets a visible conflict;
no write happens without a revision.
**Breaks** — every test that asserts "the shell ships without a save affordance" now asserts the
opposite. `docs/status.md:53-54` needs its paragraph rewritten, not deleted.

```bash
git commit -m "feat(notes): the editor saves again — debounced autosave with revision checks"
```

## 3 · Notes live in a workspace, and a folder can be imported

**Files**

- Modify: `domain/app.ts` (notes routes resolve a workspace), `src/client/api.ts`, `src/App.tsx`
  (active-workspace switch), `domain/workspace/workspace.ts`
- Test: `tests/workspace/workspace-notes.test.ts`

- [ ] Write a failing test: `GET /api/file?path=` inside workspace _A_ does not return workspace
      _B_'s file of the same name.
- [ ] Write a failing test: the default workspace is the existing canonical root, so an install with
      no `workspaces.json` behaves exactly as today.
- [ ] Route the tree, `/api/file`, `/api/backlinks`, `/api/search*` and `/api/daily` through the
      workspace registry (the file API at `domain/app.ts:598-681` is the pattern to follow).
- [ ] Add import: copy a folder into a workspace through the existing containment and
      `assertNoGitMetadata` checks (`domain/workspace/files.ts:73-136`), preserving paths byte-for-byte.
- [ ] Add export: write a workspace back to a target folder, refusing any file that changed since
      import and listing the refusals.

**Accept** — a real vault folder imported into a workspace appears in the tree and opens; export
round-trips a note unchanged byte-for-byte; two workspaces cannot see each other's notes.
**Breaks** — nothing user-visible; the canonical root becomes "the default workspace". Any test that
constructs a `Store` directly keeps working.

```bash
git commit -m "feat(workspaces): notes read and write through a workspace, with import and export"
```

## 4 · Linked and unlinked mentions

**Files**

- Create: `src/components/notes/MentionsPanel.tsx`
- Modify: `src/components/workspace/XWorkspace.tsx`, `src/client/api.ts` (wire the existing `getBacklinks` at `:206`)
- Test: `tests/notes/mentions-panel.test.tsx`

- [ ] Write a failing test: opening a note lists each referring note as `path · line` with a snippet
      and opens it on click.
- [ ] Write a failing test: a plain-text mention of the note's name appears under "unlinked", and a
      mention inside a code fence does not appear at all.
- [ ] Render the panel in the right rail with two collapsible groups and honest empty states.

**Accept** — mentions match `buildBacklinkIndex` exactly (the API is already the source of truth and
has 13 tests); no client-side link parsing is added.
**Breaks** — nothing. This is the first consumer of an endpoint that has never had one.

```bash
git commit -m "feat(notes): linked and unlinked mentions in the rail"
```

## 5 · A rebuildable index

**Files**

- Create: `domain/workspace/note-index.ts`
- Modify: `domain/app.ts`, `domain/core/store.ts`, `shared/notes/links.ts` (export the resolver the index reuses)
- Test: `tests/notes/note-index.test.ts`

- [ ] Write a failing test: build the index over three notes and read back path, frontmatter keys,
      outbound links and mtime for each.
- [ ] Write a failing test: a note whose frontmatter holds `tasks: ["[[A]]"]` reports `A` among its
      outbound relations, under the key `tasks` — this is what a rollup will traverse (§5.2).
- [ ] Write a failing test: change one file on disk, rebuild, and only that entry changes.
- [ ] Write a failing test: delete the index entirely, rebuild, and get an identical result.
- [ ] Implement an in-memory map keyed by path with per-entry `mtime` + `size` validation, rebuilt
      lazily on first read and repaired per-entry on lookup. No daemon, no watcher, no database file.
- [ ] Move listing, search and backlink computation onto the index; keep the filesystem as the only
      source of truth.

**Accept** — search and backlinks answer from the index; relations are readable per key; a
hand-edited file is picked up on the next request; deleting the index changes nothing but latency.
**Breaks** — `tests/notes/backlinks-api.test.ts` and the search caps tests must keep passing; the caps
(40 hits, 2,000 files, 1 MiB/file) move into the index rather than disappearing.

```bash
git commit -m "feat(notes): a rebuildable note index behind listings, search and backlinks"
```

## 6 · The note contract: types, relations, templates

**Files**

- Modify: `src/components/notes/properties.ts`, `src/components/notes/PropertiesInspector.tsx`,
  `shared/notes/links.ts` (`rewriteLinks` must reach frontmatter, and alias-aware resolution),
  `src/components/notes/NotePreview.tsx` (mirror the resolver), `domain/core/store.ts` (create path seeds a
  template), `src/components/workspace/XWorkspace.tsx` (pinned properties above the body)
- Test: `tests/notes/note-properties.test.tsx`, `tests/notes/rename-rewrite.test.ts`,
  `tests/notes/note-templates.test.tsx`, `tests/note-wikilink.test.ts`

- [ ] Write a failing test: `type:` accepts `source`, `topic`, `argument`, `project`, `journal` and
      rejects anything else with a named error, leaving the file untouched.
- [ ] Write a failing test: deleting a property key removes only its lines; renaming rewrites only
      the key on its own line; every other byte survives.
- [ ] Write a failing test: `[[Box 2018]]` resolves to the note whose frontmatter has
      `aliases: [Box 2018]`, and an alias claimed by two notes resolves to `null`, never a guess.
      **This fails today** — neither resolver reads `aliases:` (`shared/notes/links.ts:286-464`,
      `NotePreview.tsx:257-434`). Obsidian ships `markdown:add-alias` as a first-class command.
- [ ] Implement alias resolution in the shared resolver, then mirror it in `NotePreview` — the two
      must agree byte-for-byte on every target the existing tests already pin.
- [ ] Write a failing test: renaming `/notes/A.md` to `/notes/B.md` rewrites `"[[A]]"` inside another
      note's `tasks:` list, and every other byte of that file is unchanged. **This fails today** —
      `rewriteLinks` never sees the link (§5.2).
- [ ] Implement frontmatter coverage in `rewriteLinks` **without a new dependency**: detect the
      `---`-delimited prefix, resolve wikilinks inside it with the same rules the body uses, and
      leave the delimiter lines and every untouched key byte-identical.
- [ ] Write a failing test: after `store.rename("notes/a.md", "notes/b.md")`, a request for
      `?path=notes/a.md` redirects to `notes/b.md` once, and the redirect is recorded in
      `moved.json` beside the workspace state (spec §1, Q17). No `id:` key is written to any note.
- [ ] Write a failing test: creating a note with `type: journal` seeds its body from
      `Templates/journal.md` with `{{title}}` and `{{date}}` substituted; a missing template creates
      a blank note and does not error.
- [ ] Implement template lookup on the create path (workspace root → `Templates/<type>.md`).
- [ ] Implement pinned properties: up to four keys read from the sidecar and rendered as a stack
      above the body (spec §5.5 — the sidecar, not the file).

**Accept** — byte-exact round-trip holds for CRLF files and for frontmatter with unknown keys; a
relation survives a rename; a typed note arrives with its template.
**Breaks** — `tests/notes/rename-rewrite.test.ts` gains cases it never had; the preview's setext-heading
artefact stays as-is (spec §8.7) and must not be "fixed" by pulling in `remark-frontmatter`.

```bash
git commit -m "feat(notes): the note contract — types, frontmatter relations, templates"
```

## 7 · Approval tiers for agent writes

**Files**

- Create: `domain/core/policy.ts`, `src/components/settings/Proposals.tsx`
- Modify: `domain/agents/proposals.ts` (gate becomes a lookup), `domain/agents/agent-tools.ts` (write tools),
  `domain/agents/drivers.ts`, `src/App.tsx`
- Test: `tests/client/policy.test.ts`, `tests/agents/proposals-ui.test.tsx`

- [ ] Write a failing test: default is `propose`; a workspace set to `auto` writes immediately; a
      workspace set to `read-only` refuses the call with a named error.
- [ ] Write a failing test: a per-scope rule may tighten inside a stricter workspace without
      ceremony, and a rule that widens is rejected unless flagged as an explicit grant.
- [ ] Write a failing test: widening grants are logged with principal, scope and timestamp.
- [ ] Write a failing test: a proposal whose target revision changed after review rebases or refuses
      — it never overwrites.
- [ ] Add `note_write` and `note_propose` tools alongside `note_search | note_read | date`, both
      routed through the policy check.
- [ ] Add a row to the parity table in the same commit as any new tool: the id joins `AgentToolId`
      (`shared/types.ts`) and `PARITY` (`shared/agents/parity.ts`) gains its hand path. `tsc` fails until
      both exist — that compile error is the gate, not a note-to-self.
- [ ] Add an agent-disabled run to the suite: with agent tools unregistered, create, edit, link,
      search, rename and restore must all pass. If disabling the agent breaks a user-visible flow,
      the flow was never built (spec §7.1, Q16).
- [ ] Build the review UI on the existing routes (`GET /api/proposals`, `POST /:id/{review,approve,
reject,rebase,apply}`), showing the exact proposed Markdown.

**Accept** — an agent cannot write in a `read-only` workspace; `auto` writes leave a recovery
checkpoint; every proposal shows a diff before it lands.
**Breaks** — `APPROVAL_DISABLED_DETAIL` stops being the permanent answer; the tests asserting the
gate is closed must be rewritten to assert the policy instead.

```bash
git commit -m "feat(agents): approval tiers — read-only, propose, auto, resolved per scope"
```

---

## Execution

Nothing in this plan is implemented. No branch has moved, no test has been rewritten.

Recommended method: **native** — the tasks share `navigation.ts`, `XWorkspace.tsx`, `api.ts` and
`shared/notes/links.ts`, so a single implementer keeps the interfaces consistent, and task 1 is deletion
rather than design.
