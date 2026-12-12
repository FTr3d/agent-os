# Notes as a core system — design

**Status:** decided 2026-12-12, **nothing implemented**. No file below has been created or changed
yet; this document records decisions, not a changelog.

Branch `Notes` @ `6b54ea1` (= `origin/app-shell`). Interview record and per-round reasoning:
the session log is reproduced in the tables here.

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

The three guides that framed this (Notion databases, the academic source/topic/argument system,
and the markdown-first Obsidian course) converge on one architecture, which is what the decisions
encode: **one truth store of files, typed metadata in frontmatter, many lenses over it.**

## 2. Decisions

| # | Decision | Consequence |
|---|---|---|
| Q1 | Notes is one core system among several. | Its coupling to other systems is by reference and by lens, not by ownership of their records. |
| Q2 | Metadata splits by ownership: anything a Bases table would filter on lives in the file's frontmatter; UI state (pinned, tab order, collapsed sections) lives in a sidecar index that may be deleted without loss. | The sidecar is throwaway by contract. User-authored content never lives only there. |
| Q3 | The agent may write, gated by configurable approval tiers. | Undo is file-level, not paragraph-level. Mitigations that already exist: `recovery.mutate` git checkpoints on every file mutation, restorable trash, `FileHistory` scoped diff and restore. |
| Q4 | A note declares its type in frontmatter; PARA-light folders; links do the connecting. | The type vocabulary is the contract every lens keys off. It must not drift. |
| Q5 | **Workspaces represent the vault.** Obsidian and ordinary file structure are matched only at **import and export**. | The app is not a live view of the Obsidian vault. Round-trip fidelity becomes an import/export contract. |
| Q6 | The Projects surface is deleted. | See §3. |
| Q7 | Approval tiers default to **propose**, with per-agent and per-scope overrides available. | Policy resolves on three axes. |
| Q8 | Four round-trip guarantees: byte fidelity outside touched lines, structure and attachments, link fidelity, non-destructive export. | The editor must preserve unknown frontmatter bytes exactly; export refuses to overwrite a file that changed since import. |
| Q9 | Projects is deleted outright; nothing replaces it this pass. Note building blocks will later let you assemble project pages from views. | See §3. |
| Q10 | Kanban survives as a **view** over notes, folders and agent tasks. | It cannot be a component over its own data. |
| Q11 | Policy precedence: tighten freely, loosen explicitly. A rule that widens a scope is an explicit, visible, logged grant. | Inherits "most specific wins" without letting a mis-typed glob escalate privileges. |
| Q12 | Build order: delete Projects → editor saves → notes in a workspace + import → backlink panel → index → type vocabulary → approval tiers. | §5 of the plan. |
| Q13 | A saved view is a **fenced block inside a note**. | The view travels with the note that owns it. In Obsidian it renders as an inert code block, never a broken link. No second file format to keep in sync. |
| Q14 | Tasks and Kanban behaviour are **parked** — out of scope until designed alongside how agent tasks arrive. | `tasks.json` untouched. No board. |

## 3. Deliberate regressions

Both are owned by branch `Notes`. Neither is a bug; a future session must not "fix" them without
reading this section.

1. **Projects is gone.** With it: no way to group tasks under an outcome, no way to attach notes to
   a project, no project list, no `g 2` chord, no `?surface=Projects` URL. `Project` and
   `ProjectStatus` types are deleted, taking `taskIds` and `notePaths` with them.
   **Revisit:** when the view primitive (fenced-block views) can express a project page.
2. **Kanban is not a store anymore, and not yet a view.** Until the board ships, its surface shows
   whatever it shows today; the data model behind tasks is explicitly undecided.
   **Revisit:** with the agent-task ingestion design (Q14).

## 4. State of the code when this was decided

These are the facts that shaped the decisions; they are not aspirations.

- **The editor cannot save.** `api.save` (`src/api.ts:211`) has no caller in `src/`. Body text,
  properties, page icon and cover live in React draft state (`XWorkspace.tsx:1370-1379`) and are
  lost on navigation. Commit `edcae6b` removed the save affordance, the dirty/leave-confirm
  plumbing and the tests that drove them (`tests/app.test.tsx` −36, `tests/history-wiring.test.tsx`
  −496, `tests/notes-panes.test.tsx` −103, `tests/repository-workspace-identity.test.tsx` −117).
  `docs/status.md:53-54` records the removal as temporary.
- **There is no index.** Listing, search and backlinks are full filesystem walks rebuilt per
  request (`server/store.ts:322-341,470-528`, `server/app.ts:1296-1312`).
- **A backlink index already exists, including unlinked mentions,** and is tested
  (`shared/links.ts:830-1027`, 13 tests). No component calls `api.getBacklinks`.
- **The proposal machinery is built and switched off** (`server/proposals.ts` —
  `APPROVAL_DISABLED_DETAIL`), with single-use review tokens bound to content, status, principal
  and revision.
- **Agent tools are read-only by construction:** `note_search | note_read | date`
  (`server/agent-tools.ts:52-80`).
- **Tags do not exist.** `#tag` parses as a plain text node; there is no tag module.
- **The app has never opened a real vault.** No `data/state/workspace.json` exists; the root comes
  from `AGENT_OS_WORKSPACE`, else a seed vault with two sample notes.
- **Workspaces already half-exist:** a registry (`server/files.ts:644`), `POST /api/workspaces`,
  repositories and clones, and a file API serving workspace roots
  (`/api/workspaces/:id/files`, `server/app.ts:598-681`). The notes endpoints are the part that is
  still pinned to the single canonical store.

## 5. Import / export contract (Q8)

A workspace is created from a folder; export writes it back. Four guarantees, in priority order:

1. **Byte fidelity outside touched lines.** Unknown frontmatter keys, key order, comments, CRLF and
   trailing whitespace survive untouched. The properties editor already round-trips byte-exactly
   (`src/components/notes/properties.ts:404-541`); this extends the same rule to every write.
2. **Non-destructive export.** Export refuses to overwrite a file that changed since import, and
   names the files it refused. Losing an Obsidian-side edit is the one unrecoverable failure.
3. **Link fidelity.** Wikilinks and embeds stay Obsidian-valid in exported files; renames rewrite
   every referring file (`server/store.ts:598-642` already does this).
4. **Structure fidelity.** Folder tree, file names, images and non-`.md` attachments survive both
   directions.

Re-import after both sides changed is **not** covered — parked with multi-workspace (§6).

## 6. Agent write policy (Q3, Q7, Q11)

Three tiers: **read-only**, **propose**, **auto**. Default is **propose**.

Precedence resolves on three axes — workspace default, per-agent override, per-scope override —
reusing the documented model: principal × scope × verbs × binding, default deny, most specific
wins, conflicts deny (`docs/status.md:234-235`), with one addition from Q11: **a specific rule may
tighten without ceremony, and may only widen as an explicit grant** that the UI labels as such and
logs.

`propose` routes through the existing proposal flow: the agent files a change, the reviewer sees
the exact proposed Markdown, and apply is a normal revision-checked write.

## 7. Deferred

1. **Multiple workspaces** — registry exists, never written to. Revisit when one workspace works.
2. **Re-import conflict handling** — a workspace edited in Obsidian after import.
3. **Tags as a vault-wide concept** — currently non-existent.
4. **Canvas, raw HTML rendering, database views** — already in `docs/notes-deferred-features.md`.
5. **Note-built project pages** — depend on the view primitive.
6. **Tasks and Kanban-as-view** — `tasks.json` vs `type: task`, and how agent tasks arrive, must be
   designed together before any board ships.

## 8. Non-goals

- Multi-user or multi-tenant anything.
- Live two-way sync with a running Obsidian instance.
- Rebuilding Projects under a new name.
- Rendering or editing attachments beyond copying them through import/export.
