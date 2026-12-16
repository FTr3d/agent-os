# Notes — Notion feel, Obsidian soul (design)

**Date:** 2026-12-08 · **Branch:** `Notes` · **Status:** approved via grilling session (same day)

## Vision

Notes should feel like Notion and work like Obsidian. Notion owns the
**visualization** (property widgets, calm chrome, block interactions); Obsidian
owns the **substrate** (plain markdown files in the vault, frontmatter as raw
text, `[[wikilinks]]` resolved by the vault's own link settings). Underneath
every Notion-like surface sits editable plain text — properties are frontmatter
being edited, never a side store.

## Settled decisions

1. **Editor: CodeMirror 6 live-preview** (MIT). Markdown source is the document;
   Notion-look visuals are overlay decorations (the same architecture Obsidian
   itself uses). Rationale: hybrid apps (AppFlowy, SiYuan, Logseq v2, Anytype)
   fail on identity/data-model, never on chrome; block-object editors that
   serialize to markdown risk mangling formatting Obsidian wrote.
2. **Frontmatter ↔ properties**: frontmatter renders as a Notion-style property
   inspector; edits serialize back into the raw frontmatter text block. No
   parsed-and-stored copy; the file's top block is the only truth.
3. **Rename/move rewrites links** (approved). `store.rename` currently moves the
   file and leaves referencing notes broken (verified at `domain/core/store.ts:517`).
   Renames/moves must rewrite wikilinks/MD links per the vault's link settings,
   like Obsidian.
4. **Token system, app-wide**: two accents with meaning — violet = connection
   (links, backlinks, graph edges), blue = action/selection. Retunes the
   existing semantic tokens in `src/styles/tokens.css` for every surface, not just
   Notes (license: restyle-only elsewhere; functional changes to other sections
   are discussed before applying).
5. **Demo mode: full parity** (`demo.ts` schema v6 → v7 migration). Every notes
   feature works against the localStorage demo adapter.
6. **Database views are Bases-style, deferred**: saved query views over
   frontmatter properties; all data displayable/retrievable from the markdown;
   kept simple (no relations/rollups/formulas at first). See
   `docs/notes-deferred-features.md` (commit `f2708f7`).
7. **Embedded notes + tabs/split panes moved into scope** (2026-12-08, was A7):
   `![[note]]` / `![[note#heading]]` read-only embeds with a source chip; tabs
   with split right/down. Block-ID embeds (`^id`) stay deferred — they need the
   identity work.
8. **Raw HTML rendering deferred**: HTML stays text (unchanged behavior);
   recorded in `docs/notes-deferred-features.md`.

## Scope (three phases)

**Phase 1 — Feel**

- Editor swap: `<textarea>` (`XWorkspace.tsx:2918`) → CodeMirror 6 live-preview
- Slash menu (`/` → fuzzy block/action menu)
- Hover gutter: `+` insert below, `⋮⋮` drag line
- Two-accent dark token system (app-wide)
- Page icon/cover from frontmatter (`icon:`, `cover:` — Obsidian-compatible)

**Phase 2 — Connect**

- Command palette + quick switcher (`Ctrl/Cmd+K` actions, `Ctrl/Cmd+O` notes)
- `[[` autocomplete with create-on-unresolved-link
- Backlinks pane: linked mentions + unlinked mentions (new server index + API)
- Rename/move link rewriting (server-side, atomic, revision-aware)
- Hover preview popover on links
- Embedded notes: `![[note]]` / `![[note#heading]]`, read-only, source chip,
  depth-capped, cycle-safe

**Phase 3 — Structure + polish**

- Tabs + split panes (right/down), per-pane note state
- Properties inspector (typed chips: text, list, number, checkbox, date)
- App-wide fluidity restyle: unified typography (editor 16px/1.7, UI 13px/1.4),
  hairline elevation, ~700px document column with full-width toggle
- Demo-mode v7 migration + adapter parity for all new features

## Invariants (must never regress)

- Raw bytes preserved: BOM and LF/CRLF round-trip (`XWorkspace.tsx:196-224`).
- Raw HTML stays text; disabled in rendering (`NotePreview.tsx:1-10`).
- Unresolved/ambiguous links render inert, never guessed; duplicate basenames
  path-qualified per vault link settings (`domain/workspace/links.ts`, `NotePreview.tsx`).
- Notes stay plain UTF-8 markdown; no app-only link syntax that Obsidian
  renders broken.
- Stale-save 409 revision semantics (`domain/core/store.ts:44`, `:511-516`) survive
  the editor swap and the rename rewrite path.
- Non-file objects are never wikilinks (IDs + frontmatter `refs:`,
  `wiki/02-architecture.md:30`).

## References

- Teardown: `research/02-notion-obsidian-analysis.md` (Agent OS repo root
  research dir; token values in §6)
- Deferred features: `docs/notes-deferred-features.md`
- Prior notes contract: `docs/specs/2026-12-07-workspace-ux-design.md`
- Architecture/links: `wiki/02-architecture.md` (Agent OS wiki)
