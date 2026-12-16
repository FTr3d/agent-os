# Notes as a core system — design

**Status:** decided 2026-12-12, **nothing implemented**. No file below has been created or changed
yet; this document records decisions, not a changelog.

Branch `Notes` @ `6b54ea1` (= `origin/app-shell`).

**Revision note.** §5 was added after a second, complete pass over the three source videos. The
first pass read 5.6% of the 11-hour Notion course (the fetch layer caps at 50,000 characters); the
full transcripts were recovered from YouTube's own transcript panel. The architecture survived that
pass unchanged — relations and rollups are still "typed metadata plus a lens" — but the feature set
did not, which is what §5 records.

---

## 1. What this decides

Notes is **one core system among several** in Agent OS — not the store that every other surface is
derived from. What changes is not its status but its **shape**: notes stop being a single canonical
folder with a bespoke neighbour (Projects), and become a set of typed markdown records inside a
**workspace**, rendered through lenses.

Two surfaces change as a direct consequence:

- **Projects is deleted** — the tab, the component, the server module, the types, the JSON store.
  Nothing replaces it in this pass.
- **Kanban stops being a store and becomes a view.** Its backing data model is explicitly out of
  scope; the board is not built in this pass.

The three guides that framed this (Notion databases, the academic source/topic/argument system, and
the markdown-first Obsidian course) converge on one architecture, which is what the decisions
encode: **one truth store of files, typed metadata in frontmatter, many lenses over it.**

### Two standing constraints (user, 2026-12-12)

**AI parity.** Every feature must work as well without the agent as with it. The agent is an
accelerator, never the mechanism. Concretely: every agent tool has a UI equivalent that performs the
same mutation through the same revision-checked path, and the app must stay fully usable with the
agent disabled. A capability whose only path is the agent is not built.

Consequence: the agent cannot be what makes notes structured, linked or filed. Those must be
first-class manual interactions (type picker, relation picker, link completion, mention promotion)
that the agent merely performs faster. Obsidian's interaction quality is therefore the floor, not a
reference point — its weakness is that its structure is manual, not that it is manual.

**Public release in mind, single user first.** Built for one person now, expected to ship later.
Nothing may assume one identity or one machine in a way that is expensive to undo:

1. **Authorship is recorded per write** — user, agent, and later which user. One field in the
   history checkpoint metadata; impossible to backfill.
2. **A note's URL survives a rename** — a shared link must not rot.
3. **Per-identity data never lives inline in the file** — comments, ownership and read state go to
   the sidecar with anchors, so a second human does not force a format change.
4. **The principal model stays general.** The permission gate is already
   principal × scope × verbs × binding; one user is a default value, not a simplification.

Everything else about multi-user — tenancy, invitations, sharing — waits for a real second user.
Building it now is the classic way to ship nothing.

### Settled follow-ups (Q16–Q18, 2026-12-12)

- **Q16 = a · parity is a gate.** No task ships without a UI path to the same mutation. The suite
  gains an agent-disabled run, and this spec carries a table mapping every agent tool to the UI
  command that performs it. A capability the agent alone can reach is unbuilt, not deferred.
- **Q17 = a · URLs survive renames by redirect.** `?path=` stays human-readable; a rename records
  old → new in `moved.json` beside the workspace state and the loader redirects once. No `id:` key
  goes into any note.
- **Q18 = b · comments, mentions and the person property are deferred, not rejected.** Comments
  anchor in the sidecar (never inline); note-mentions already exist as wikilinks; person mentions
  and the person property wait on accounts existing.

## 2. Decisions

| #   | Decision                                                                                                                                                                                                                                           | Consequence                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Notes is one core system among several.                                                                                                                                                                                                            | Its coupling to other systems is by reference and by lens, not by ownership of their records.                                                                                               |
| Q2  | Metadata splits by ownership: anything a Bases table would filter on lives in the file's frontmatter; UI state (pinned, tab order, collapsed sections) lives in a sidecar index that may be deleted without loss.                                  | The sidecar is throwaway by contract. User-authored content never lives only there.                                                                                                         |
| Q3  | The agent may write, gated by configurable approval tiers.                                                                                                                                                                                         | Undo is file-level, not paragraph-level. Mitigations that already exist: `recovery.mutate` git checkpoints on every file mutation, restorable trash, `FileHistory` scoped diff and restore. |
| Q4  | A note declares its type in frontmatter; PARA-light folders; links do the connecting.                                                                                                                                                              | The type vocabulary is the contract every lens keys off. It must not drift.                                                                                                                 |
| Q5  | **Workspaces represent the vault.** Obsidian and ordinary file structure are matched only at **import and export**.                                                                                                                                | The app is not a live view of the Obsidian vault. Round-trip fidelity becomes an import/export contract.                                                                                    |
| Q6  | The Projects surface is deleted.                                                                                                                                                                                                                   | See §3.                                                                                                                                                                                     |
| Q7  | Approval tiers default to **propose**, with per-agent and per-scope overrides available.                                                                                                                                                           | Policy resolves on three axes.                                                                                                                                                              |
| Q8  | Four round-trip guarantees: byte fidelity outside touched lines, structure and attachments, link fidelity, non-destructive export.                                                                                                                 | The editor must preserve unknown frontmatter bytes exactly; export refuses to overwrite a file that changed since import.                                                                   |
| Q9  | Projects is deleted outright; nothing replaces it this pass. Note building blocks will later let you assemble project pages from views.                                                                                                            | See §3.                                                                                                                                                                                     |
| Q10 | Kanban survives as a **view** over notes, folders and agent tasks.                                                                                                                                                                                 | It cannot be a component over its own data.                                                                                                                                                 |
| Q11 | Policy precedence: tighten freely, loosen explicitly. A rule that widens a scope is an explicit, visible, logged grant.                                                                                                                            | Inherits "most specific wins" without letting a mis-typed glob escalate privileges.                                                                                                         |
| Q12 | Build order: delete Projects → editor saves → notes in a workspace + import → backlink panel → index → note contract → approval tiers.                                                                                                             | The plan.                                                                                                                                                                                   |
| Q13 | A saved view is a **fenced block inside a note**.                                                                                                                                                                                                  | The view travels with the note that owns it. In Obsidian it renders as an inert code block, never a broken link. No second file format to keep in sync.                                     |
| Q14 | Tasks and Kanban behaviour are **parked** — out of scope until designed alongside how agent tasks arrive.                                                                                                                                          | `tasks.json` untouched. No board.                                                                                                                                                           |
| Q15 | The note contract gains **relations** (frontmatter wikilink lists), **rollups** (aggregates over a relation, rendered by the view primitive) and **templates** (a per-type seed note). Fixed as conventions now, implemented across tasks 5 and 6. | See §5. The relation convention is a precondition on rename rewriting, which does not currently reach frontmatter.                                                                          |

## 3. Deliberate regressions

Both are owned by branch `Notes`. Neither is a bug; a future session must not "fix" them without
reading this section.

1. **Projects is gone.** With it: no way to group tasks under an outcome, no way to attach notes to
   a project, no project list, no `g 2` chord, no `?surface=Projects` URL. `Project` and
   `ProjectStatus` types are deleted, taking `taskIds` and `notePaths` with them. A project is now a
   note with `type: project` and a `tasks:` relation (§5).
   **Revisit:** when the view primitive can render a project page's rollup.
2. **Kanban is not a store anymore, and not yet a view.** Until the board ships, its surface shows
   whatever it shows today; the data model behind tasks is explicitly undecided.
   **Revisit:** with the agent-task ingestion design (Q14).

## 4. State of the code when this was decided

These are the facts that shaped the decisions; they are not aspirations.

- **The editor cannot save.** `api.save` (`src/client/api.ts:211`) has no caller in `src/`. Body text,
  properties, page icon and cover live in React draft state (`XWorkspace.tsx:1370-1379`) and are
  lost on navigation. Commit `edcae6b` removed the save affordance, the dirty/leave-confirm
  plumbing and the tests that drove them (`tests/shell/app.test.tsx` −36, `tests/workspace/history-wiring.test.tsx`
  −496, `tests/notes/notes-panes.test.tsx` −103, `tests/workspace/repository-workspace-identity.test.tsx` −117).
  `docs/status.md:53-54` records the removal as temporary.
- **There is no index.** Listing, search and backlinks are full filesystem walks rebuilt per
  request (`domain/core/store.ts:322-341,470-528`, `domain/app.ts:1296-1312`).
- **A backlink index already exists, including unlinked mentions,** and is tested
  (`shared/notes/links.ts:830-1027`, 13 tests). No component calls `api.getBacklinks`.
- **Link rewriting stops at the frontmatter boundary.** `rewriteLinks` parses with `remark-parse`
  and `remark-gfm` only (`shared/notes/links.ts:502,1144`), so a `[[link]]` inside a `---` block is not a
  link node and is never rewritten on rename.
- **Frontmatter renders as body text in preview.** The same missing extension means `---` becomes an
  `<hr>` and `key: value` becomes a setext heading.
- **The proposal machinery is built and switched off** (`domain/agents/proposals.ts` —
  `APPROVAL_DISABLED_DETAIL`), with single-use review tokens bound to content, status, principal
  and revision.
- **Agent tools are read-only by construction:** `note_search | note_read | date`
  (`domain/agents/agent-tools.ts:52-80`).
- **Tags do not exist.** `#tag` parses as a plain text node; there is no tag module.
- **The app has never opened a real vault.** No `data/state/workspace.json` exists; the root comes
  from `AGENT_OS_WORKSPACE`, else a seed vault with two sample notes.
- **Workspaces already half-exist:** a registry (`domain/workspace/files.ts:644`), `POST /api/workspaces`,
  repositories and clones, and a file API serving workspace roots
  (`/api/workspaces/:id/files`, `domain/app.ts:598-681`). The notes endpoints are the part that is
  still pinned to the single canonical store.

## 5. The note contract (Q15)

Three mechanisms the first pass over the sources never reached: relations, rollups and templates.
They are **conventions over the file format**, not features — the only renderer is the parked view
primitive.

### 5.1 Types

`type:` is exactly one of `source`, `topic`, `argument`, `project`, `journal`. Anything else is
refused with a named error and the file is left untouched. Sources are immutable, topics carry
extracted claims with a link back to the source, arguments carry your own speculation — the academic
guide's three-way split, which is what makes agent-written text distinguishable from your own.

### 5.2 Relations

A relation is a frontmatter key holding a list of wikilinks:

```yaml
---
type: project
tasks:
  - "[[Draft the migration note]]"
  - "[[Book the movers]]"
---
```

No private key, no id: the value _is_ the link, so it renders in Obsidian and survives export (Q8).
One `tasks:` relation replaces the deleted `Project.taskIds` array.

**Hazard, verified and therefore a precondition:** `rewriteLinks` parses with `remark-parse` and
`remark-gfm` only (`shared/notes/links.ts:502,1144`). A wikilink inside frontmatter is not a link node, so
**renaming a note today leaves every relation pointing at the old name, silently.** The convention is
safe only once rename rewriting covers the frontmatter region. That work is in the plan and takes no
new dependency — the region is the `---`-delimited prefix, not a parse.

### 5.3 Rollups

A rollup is an aggregate over a relation, evaluated by the view primitive: count, percent, or a list
of one property's values. A project note's progress, in the fenced-block form fixed by Q13:

````
```base
from: tasks
count: where status == "done" / all
```
````

The _convention_ is fixed now so no note invents its own aggregation later; the _renderer_ arrives
with the view primitive. Until then the block is inert text that Obsidian shows as a code block.

### 5.4 Templates

A template is a note in `Templates/` named after a type — `Templates/journal.md`. Creating a note
with that type seeds its frontmatter and body from the template, with `{{title}}`, `{{date}}` and
`{{time}}` substituted. A missing template is not an error: the note opens blank.

### 5.5 Pinned properties

Up to four keys can be pinned per note and rendered as a stack above the body; the rest stay behind
the inspector. Pinned keys live in the **sidecar**, not the file — Q2 calls pinning UI state, and
Obsidian would ignore the key anyway.

## 6. Import / export contract (Q8)

A workspace is created from a folder; export writes it back. Four guarantees, in priority order:

1. **Byte fidelity outside touched lines.** Unknown frontmatter keys, key order, comments, CRLF and
   trailing whitespace survive untouched. The properties editor already round-trips byte-exactly
   (`src/components/notes/properties.ts:404-541`); this extends the same rule to every write.
2. **Non-destructive export.** Export refuses to overwrite a file that changed since import, and
   names the files it refused. Losing an Obsidian-side edit is the one unrecoverable failure.
3. **Link fidelity.** Wikilinks and embeds stay Obsidian-valid in exported files; renames rewrite
   every referring file, **including frontmatter relations** (§5.2).
4. **Structure fidelity.** Folder tree, file names, images and non-`.md` attachments survive both
   directions.

Re-import after both sides changed is **not** covered — parked with multi-workspace (§8).

## 7. Agent write policy (Q3, Q7, Q11)

Three tiers: **read-only**, **propose**, **auto**. Default is **propose**.

Precedence resolves on three axes — workspace default, per-agent override, per-scope override —
reusing the documented model: principal × scope × verbs × binding, default deny, most specific
wins, conflicts deny (`docs/status.md:234-235`), with one addition from Q11: **a specific rule may
tighten without ceremony, and may only widen as an explicit grant** that the UI labels as such and
logs.

`propose` routes through the existing proposal flow: the agent files a change, the reviewer sees
the exact proposed Markdown, and apply is a normal revision-checked write.

### 7.1 Parity table (Q16)

Every agent capability must have a manual path. The contract is **data, not prose**: `PARITY` in
`shared/agents/parity.ts` is typed as a complete `Record<AgentToolId, ParityRow>`, so adding a tool to the
`AgentToolId` union fails `tsc` until its hand path is named. That compile error is the gate.
`tests/agents/parity.test.ts` adds three checks on top: no stale row, no empty row, and no client file
importing `domain/`. The table below mirrors that file and is not authoritative.

| Agent tool     | Manual equivalent                                                       | The mutation                                        |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------- |
| `note_search`  | the rail search field                                                   | none — read                                         |
| `note_read`    | opening the note                                                        | none — read                                         |
| `date`         | the system clock shown in the daily note                                | none — environment fact, exempt                     |
| `note_write`   | the editor save (plan task 2)                                           | `PUT /api/file` with the revision the read returned |
| `note_propose` | the same edit made by hand in the properties inspector or body (task 6) | `PUT` after approval, same revision check           |

Two consequences worth stating plainly. First, no agent tool may exist for a verb the interface
cannot perform — that is how a feature becomes agent-only by accident. Second, the suite runs with
agent tools disabled and must stay green; if disabling the agent breaks a user-visible flow, the
flow was never built.

## 8. Deferred

The full register — every feature deferred from the official docs and from the shipped binaries of
Obsidian 1.15.1 and Notion 7.46.1, each with its constraint and its revisit point — is
`docs/notes-deferred-features.md` §8–§11. It replaces the short list this section used to carry, so
there is one place to look. The load-bearing entries are:

1. **Views and rollup rendering** — project pages wait on the parked view primitive.
2. **Tasks and Kanban-as-view** — `tasks.json` vs `type: task`, designed with agent-task ingestion.
3. **Tags, block ids, callouts, outline** — each cheap alone, all downstream of the index or the rail.
4. **Multiple workspaces and re-import conflicts** — the registry exists and is never written.
5. **Math, Mermaid, Canvas, local graph** — all blocked by the no-new-dependency rule or by scope.

## 9. Non-goals

- Multi-user or multi-tenant anything.
- Live two-way sync with a running Obsidian instance.
- Rebuilding Projects under a new name.
- Rendering or editing attachments beyond copying them through import/export.
- Forms, buttons, charts, wiki spaces and public share links — single-user-irrelevant.
