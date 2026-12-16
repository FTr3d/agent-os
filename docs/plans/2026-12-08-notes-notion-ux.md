# Notes Notion-UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Notes editor surface so it feels like Notion while the vault's plain markdown stays the only source of truth (spec: `docs/specs/2026-12-08-notes-notion-ux-design.md`).

**Architecture:** The plain `<textarea>` in `XWorkspace.tsx` is replaced by a controlled CodeMirror 6 live-preview component whose Notion-look visuals (property widgets, link styling, slash menu, gutter handles) are overlay decorations over the raw text. A new server-side backlink index powers the backlinks pane, link rewriting on rename, and hover previews. Everything ships through the existing typed client (`src/client/api.ts`) with full demo-adapter parity.

**Tech Stack:** React 19, TypeScript, CodeMirror 6 (`@codemirror/state` `view` `commands` `language` `lang-markdown` `autocomplete` `search`, `@lezer/markdown`), `yaml` (frontmatter parse/serialize), Vitest + Testing Library, Express 5 server.

**Spec:** `docs/specs/2026-12-08-notes-notion-ux-design.md`

## Global Constraints

- Markdown files are the only store; no side database, no app-only link syntax.
- Raw bytes preserved: BOM and LF/CRLF round-trip (`XWorkspace.tsx:196-224`).
- Raw HTML stays text; rendering has raw HTML disabled (`NotePreview.tsx:1-10`).
- Unresolved/ambiguous links render inert, never guessed; duplicate basenames are path-qualified per the vault's `.obsidian/app.json` link settings (`domain/workspace/links.ts`).
- Stale saves keep 409 revision semantics (`domain/core/store.ts:44`, `:511-516`).
- Non-file objects are never wikilinks (stable IDs + frontmatter `refs:`).
- Dependencies limited to the CodeMirror packages and `yaml` listed above; nothing else without user approval.
- Deferred items (Canvas, embeds/split panes, database views) stay out: `docs/notes-deferred-features.md`.

## Review Focus

1. **CRLF/BOM round-trip through CodeMirror** — a file saved with CRLF + BOM must come back byte-identical when untouched; the editor must not normalize. (Task 2 test pins this.)
2. **Frontmatter round-trip fidelity** — editing one property must not reorder keys, re-quote values, or strip comments/blank lines outside the properties it owns. (Task 14 test pins this.)
3. **Unresolved links stay inert on rename/move** — rewriting must only touch links that resolved before the rename; ambiguous basenames stay qualified, not guessed. (Task 10 test pins this.)
4. **409 revision interplay with rewrite** — rename rewriting other notes bumps their revisions; a client holding the old revision must get a clean 409, not silent clobber. (Task 10 test pins this.)
5. **Demo adapter drift** — every server behavior added here must exist in `createDemoApi` with the same shapes, or demo mode lies. (Task 17 test pins this.)

---

## Phase 1 — Feel

### Task 1: Two-accent token system

**Files:**

- Modify: `src/styles/tokens.css`
- Test: `tests/shell/tokens.test.ts`

**Interfaces:**

- Produces: CSS vars `--link` (violet, connection: links/backlinks/active-node), `--link-soft`; retuned `--bg/--surface/--raised/--hover/--selected/--border/--text/--muted/--accent` in both themes per spec §"Token system" (dark canvas `#0E1015` family, violet `#8B6CFF` / `--link`, blue `#5B8CFF` / `--accent`). Existing var names must not be renamed.

- [ ] **Step 1: Write the failing test** — read `src/styles/tokens.css` as text; assert `:root` defines `--link: #8b6cff` (case-insensitive) and both `:root` and `:root[data-theme="light"]` define `--link`, `--accent`, `--bg`, `--text`; assert no old accent hex `#99b7ff` remains anywhere.

- [ ] **Step 2: Run** `npx vitest run tests/shell/tokens.test.ts` — expect FAIL (no `--link` yet).

- [ ] **Step 3: Retune `src/styles/tokens.css`** — dark: `--bg:#0E1015; --sidebar:#151821; --surface:#151821; --raised:#1B1F2A; --hover:#1B1F2A; --selected:#232837; --border:#2A2F3D; --text:#E7E9F0; --muted:#9AA1B2; --link:#8B6CFF; --accent:#5B8CFF;` keep `--accent-fill/--accent-strong/--accent-soft/--purple*` mapped from these two hues (blue fill `#3F6FE8`); light theme: analogous remap of the same roles, no rename.

- [ ] **Step 4: Run** full `npx vitest run` — expect PASS (no consumer hard-codes removed hexes; fix any that surface by pointing them at the vars).

- [ ] **Step 5: Commit** `feat(tokens): two-accent system — violet connection, blue action`

### Task 2: CodeMirror editor shell replaces the textarea

**Files:**

- Create: `src/components/notes/NoteEditor.tsx`
- Modify: `package.json` (add CM deps + `yaml`), `src/components/workspace/XWorkspace.tsx` (swap textarea at ~`:2918` for `<NoteEditor>`)
- Test: `tests/notes/note-editor.test.tsx`

**Interfaces:**

- Produces: `NoteEditor({ value: string, onChange: (next: string) => void, readOnly?: boolean }): JSX.Element` — fully controlled; emits `onChange` with the exact document text (never normalized); extension composition exported as `noteExtensions(): Extension[]` for later tasks.
- Consumes: the same value/onChange contract the textarea had, so draft reconciliation (`src/app/drafts.ts`) and the dirty guard keep working untouched.

- [ ] **Step 1: Install deps** `npm i @codemirror/state @codemirror/view @codemirror/commands @codemirror/language @codemirror/lang-markdown @codemirror/autocomplete @codemirror/search @lezer/markdown yaml`

- [ ] **Step 2: Write the failing test** — render `<NoteEditor value={"﻿a\r\nb"} />` (BOM + CRLF); fire CM ` changes` via `userEvent.type`; assert the emitted `onChange` text preserves `\r\n` and the leading BOM exactly; assert placeholder/aria-label `Markdown editor` is preserved on the CM content element.

- [ ] **Step 3: Run** `npx vitest run tests/notes/note-editor.test.tsx` — expect FAIL (component missing).

- [ ] **Step 4: Implement `NoteEditor`** — CM6 `EditorView` with `markdown({ extensions })` + `lineWrapping`; controlled value via `updateListener` diff → `onChange` with full doc string; theme reads only the token vars (no hard-coded colors).

- [ ] **Step 5: Swap into `XWorkspace.tsx`** — replace the `<textarea aria-label="Markdown editor">`; keep the surrounding toolbar (Edit/Preview segmented control) and draft wiring identical.

- [ ] **Step 6: Run** full `npx vitest run` + `npm run build` — expect PASS.

- [ ] **Step 7: Commit** `feat(notes): CodeMirror live-preview editor shell`

### Task 3: Live-preview decorations (wikilinks, dimmed syntax, headings)

**Files:**

- Create: `src/components/notes/decorations.ts`
- Modify: `src/components/notes/NoteEditor.tsx` (mount the ViewPlugin)
- Test: `tests/notes/note-decorations.test.ts`

**Interfaces:**

- Consumes: `WorkspaceLinkSettings` (`shared/types.ts`) and the resolution contract of `resolveObsidianNotePath` (`NotePreview.tsx`).
- Produces: `buildDecorations(doc: Text, linkSettings: WorkspaceLinkSettings): DecorationSet` (pure); CSS classes `note-cm__wikilink--resolved|--unresolved`, `note-cm__syntax` (≈40% opacity), `note-cm__heading` — defined in `src/styles/styles.css`.

- [ ] **Step 1: Write the failing test** — for a doc containing `# H1`, `` `code` ``, `[[Alpha]]`, `[[Alpha|alias]]`, `[label](Beta.md)`, an unresolved `[[Nope]]`, and a frontmatter block: assert decoration ranges — resolved wikilinks get the resolved class with `data-wikilink-path` matching `resolveObsidianNotePath`, unresolved gets the unresolved class, markdown marks (`**`, `[[`, `]]`, `` ` ``) get the syntax-dim class only off the cursor line, headings get the heading class, frontmatter gets none.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-decorations.test.ts` — expect FAIL.

- [ ] **Step 3: Implement** — lezer markdown tree walk in a `ViewPlugin` producing the set; syntax-dim hidden on the cursor line via a `decorations` compare against `state.selection` (recompute on selection change).

- [ ] **Step 4: Run** `npx vitest run tests/notes/note-decorations.test.ts tests/notes/note-editor.test.tsx` — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): live-preview decorations — violet links, dimmed syntax`

### Task 4: Slash menu

**Files:**

- Create: `src/components/notes/SlashMenu.tsx`, `src/components/notes/slash.ts`
- Modify: `src/components/notes/NoteEditor.tsx`
- Test: `tests/notes/note-slash.test.ts`

**Interfaces:**

- Produces: `SLASH_ITEMS: { name: string; keywords: string[]; snippet: string }[]` (min: heading 1–3, todo, bullet, callout, divider, code block, table, quote, link); `pickSlash(query: string): SLASH_ITEM | null` (fuzzy, grouped, recents handled by caller state); `applySlash(item, state): { changes, selection }`.
- Consumes: `NoteEditor` keymap — `/` at an empty line or after whitespace opens the menu at caret; Esc closes; Enter/arrow keys navigate.

- [ ] **Step 1: Write the failing test** — `pickSlash("h2")` returns the heading-2 item; `pickSlash("call")` returns callout; `pickSlash("zzz")` returns null; `applySlash(heading2, ...)` on an empty doc produces `## ` with the cursor after it; callout snippet uses `> [!note] ` Obsidian syntax (no HTML).

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-slash.test.ts` — expect FAIL.

- [ ] **Step 3: Implement `slash.ts` then the React overlay in `SlashMenu.tsx`** — absolutely positioned at `view.coordsAtPos`; keyboard-only (no mouse required); item groups Basic/Advanced.

- [ ] **Step 4: Run** `npx vitest run tests/notes/note-slash.test.ts` — expect PASS; then full `npx vitest run`.

- [ ] **Step 5: Commit** `feat(notes): slash menu at caret`

### Task 5: Gutter handles (`+` insert, `⋮⋮` drag)

**Files:**

- Create: `src/components/notes/gutter.ts`
- Modify: `src/components/notes/NoteEditor.tsx`
- Test: `tests/notes/note-gutter.test.ts`

**Interfaces:**

- Produces: `moveLines(doc: Text, from: number, to: number, targetLine: number): { changes: ChangeSpec, selection }` (pure; moves whole line block, keeps selection on the moved text); gutter DOM built as CM6 gutter extension — hover shows `+` (insert blank line below) and `⋮⋮` (draggable).

- [ ] **Step 1: Write the failing test** — `moveLines` on a 5-line doc moves line 2 to after line 4 and returns a selection landing on the moved line; moving onto itself is a no-op; a multi-line selection moves as a block.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-gutter.test.ts` — expect FAIL.

- [ ] **Step 3: Implement** — gutter extension with hover widgets; drag uses native HTML5 dnd, drop indicator rendered as a line decoration at the target gap; dispatch via `moveLines`.

- [ ] **Step 4: Run** `npx vitest run tests/notes/note-gutter.test.ts` then full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): hover gutter — insert and drag lines`

### Task 6: Page icon / cover from frontmatter

**Files:**

- Create: `src/components/notes/pageIdentity.ts`, `src/components/notes/PageIdentity.tsx`
- Modify: `src/components/workspace/XWorkspace.tsx` (render above the note title in Preview and Edit modes)
- Test: `tests/notes/note-page-identity.test.tsx`

**Interfaces:**

- Produces: `parseIdentity(content: string): { icon?: string; cover?: string; bodyStart: number }` (pure; reads `icon:`/`cover:` from the frontmatter block only; no yaml dep needed — two flat keys via regex on the frontmatter range) and `updateIdentity(content, patch): string` (pure; writes the keys into frontmatter, creating the block if absent, preserving CRLF and everything else byte-exact).
- Consumes: rendered in `XWorkspace` above the title; editing the icon opens an emoji picker, cover takes a vault-relative path or URL.

- [ ] **Step 1: Write the failing test** — `parseIdentity` finds both keys in a CRLF doc and none in a doc without frontmatter; `updateIdentity({icon:"📚"})` on a doc without frontmatter prepends `---\nicon: 📚\n---\n` and leaves the body untouched; on a doc with frontmatter it edits only the `icon` line, byte-identical elsewhere.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-page-identity.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement `pageIdentity.ts` then `PageIdentity.tsx`** (icon button + cover strip; writes go through the same onChange/save path as the editor).

- [ ] **Step 4: Run** full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): page icon and cover from frontmatter`

## Phase 2 — Connect

### Task 7: Command palette + quick switcher

**Files:**

- Create: `src/components/shell/CommandPalette.tsx`, `src/lib/fuzzy.ts`
- Modify: `src/App.tsx` (mount app-wide), `src/components/notes/NoteEditor.tsx`-independent
- Test: `tests/shell/command-palette.test.tsx`

**Interfaces:**

- Produces: `fuzzyScore(query: string, text: string): number | null` (pure, subsequence match, contiguous bonus); `CommandPalette({ open, mode: "commands" | "notes", onClose, onPick })`.
- Consumes: notes list from the existing workspace file listing (`src/client/api.ts` `WorkspaceFile` types); commands registered by callers (Notes: open daily note, toggle preview, new note; later surfaces can register more).
- Keys: `Ctrl/Cmd+K` opens commands, `Ctrl/Cmd+O` opens notes (switcher), Esc closes; arrows + Enter navigate.

- [ ] **Step 1: Write the failing test** — `fuzzyScore("scf", "Save current file")` is non-null and beats `fuzzyScore("scf", "Scale")`; palette renders notes in score order; Enter calls `onPick` with the top hit.

- [ ] **Step 2: Run** `npx vitest run tests/shell/command-palette.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — one overlay, two modes, `>` prefix in the commands mode switches to actions-from-notes; recents first (session state, not persisted).

- [ ] **Step 4: Run** full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(app): command palette and note quick switcher`

### Task 8: Server backlink index + API

**Files:**

- Modify: `domain/workspace/links.ts` (add index builder), `domain/app.ts` (route), `shared/types.ts` (DTOs)
- Test: `tests/notes/backlinks-api.test.ts`

**Interfaces:**

- Produces: `type BacklinkHit = { source: string; line: number; context: string }`; `type BacklinksResult = { linked: BacklinkHit[]; unlinked: BacklinkHit[] }` in `shared/types.ts`; `buildBacklinkIndex(files: { path: string; content: string }[], settings: WorkspaceLinkSettings): Map<string, BacklinksResult>` (pure; resolution identical to `resolveObsidianNotePath`, unlinked = plain-text occurrences of the target's basename outside code fences); route `GET /api/backlinks?path=<workspace-relative>`; index excludes the same trees as `domain/workspace/workspace.ts:6-11`.

- [ ] **Step 1: Write the failing test** — temp vault fixture (three notes, one with an alias link, one with an unlinked mention, one in a nested dir with duplicate basename): assert `GET /api/backlinks?path=…` returns linked hits with 1-based `line` and a one-line `context`, the unlinked mention classified correctly, and an unknown path returns `{ linked: [], unlinked: [] }` (not 404).

- [ ] **Step 2: Run** `npx vitest run tests/notes/backlinks-api.test.ts` — expect FAIL (no route).

- [ ] **Step 3: Implement** — index built on request from the file listing already used by the tree (vault sizes are small; no cache until proven slow); wire through the same auth/gate middleware as other read routes.

- [ ] **Step 4: Run** `npx vitest run tests/notes/backlinks-api.test.ts` then full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(server): backlink index and GET /api/backlinks`

### Task 9: Backlinks rail

**Files:**

- Create: `src/components/notes/BacklinksPane.tsx`
- Modify: `src/components/workspace/XWorkspace.tsx` (right rail, follows the active note), `src/client/api.ts` (`getBacklinks(path): Promise<BacklinksResult>`), `src/client/demo.ts` (demo adapter)
- Test: `tests/backlinks-pane.test.tsx`

**Interfaces:**

- Consumes: `getBacklinks` + `BacklinksResult` from Task 8; existing `openNote(path)` for hit navigation.
- Produces: pane with "Linked mentions" and "Unlinked mentions" sections; each hit shows `context` with the match highlighted; click opens the source note; rail icon shows a count badge.

- [ ] **Step 1: Write the failing test** — mock `getBacklinks` returning two linked + one unlinked hit; assert section headers, highlight span, and that clicking a hit calls `openNote` with `hit.source`.

- [ ] **Step 2: Run** `npx vitest run tests/backlinks-pane.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — refetch when the active path changes; empty state text "No mentions yet".

- [ ] **Step 4: Run** full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): backlinks pane with unlinked mentions`

### Task 10: Rename/move link rewriting

**Files:**

- Modify: `domain/core/store.ts` (`rename`), `domain/workspace/links.ts` (add `rewriteLinks`), `shared/types.ts` (rename result)
- Test: `tests/notes/rename-rewrite.test.ts`

**Interfaces:**

- Consumes: `buildBacklinkIndex` (Task 8) + the link-producer rules in `NotePreview.tsx:173` (`linkFor` — shortest-unique / source-relative / vault-root per settings).
- Produces: `rewriteLinks(files, from: string, to: string, settings): { path: string; content: string }[]` (pure; returns new contents for every file that referenced `from`, including links that resolve through the _old_ path only); `store.rename` applies them in the same mutation as the move, bumps each rewritten file's revision, and returns `{ note, rewritten: string[] }`.
- Rule: a link is rewritten only if it resolved to `from` **before** the rename; unresolved and ambiguous links are left byte-identical (Review Focus 3).

- [ ] **Step 1: Write the failing test** — temp vault: `A.md` links `[[B]]`, `C/Notes.md` links `[x](B.md)`, `D.md` has ambiguous basename links and an unresolved `[[Nope]]`; rename `B.md` → `Archive/Journal.md`; assert `A.md` and `C/Notes.md` re-pointed per the vault's `newLinkFormat`, `D.md`'s ambiguous/unresolved links untouched, the rename response lists `rewritten: ["A.md", "C/Notes.md"]`, and a follow-up write to `A.md` with its pre-rename revision gets 409.

- [ ] **Step 2: Run** `npx vitest run tests/notes/rename-rewrite.test.ts` — expect FAIL.

- [ ] **Step 3: Implement** — reuse `linkFor` semantics for new link text; apply writes through the existing atomic write path so recovery journaling sees them.

- [ ] **Step 4: Run** `npx vitest run tests/notes/rename-rewrite.test.ts` then full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(server): rewrite links on rename/move`

### Task 11: `[[` autocomplete + create-on-link

**Files:**

- Create: `src/components/notes/wikilinkComplete.ts`
- Modify: `src/components/notes/NoteEditor.tsx`, `src/components/notes/NotePreview.tsx` (unresolved link click → create prompt), `src/components/workspace/XWorkspace.tsx`
- Test: `tests/notes/note-wikilink.test.tsx`

**Interfaces:**

- Consumes: note path list (same listing the tree uses, passed to `NoteEditor` as `noteNames: string[]`); link settings.
- Produces: CM6 `autocompletion` source `wikilinkSource(context)` matching after `[[` (fuzzy on basename, shows relative path when duplicated); `insertLink(name, settings): string` — emits `[[Name]]` or `[Name](path)` per `useMarkdownLinks`/`newLinkFormat`; preview: clicking an unresolved wikilink asks "Create note?" and creates it via the existing create-note flow with the backlink already pointing back.

- [ ] **Step 1: Write the failing test** — source returns `Alpha`, `Alpha/Plan`, `Beta` for query `al`; `insertLink("Plan", { useMarkdownLinks: false, newLinkFormat: "shortest" })` is `[[Plan]]`; with `useMarkdownLinks: true` it is `[Plan](Alpha/Plan.md)` (path-qualified when basename duplicated); unresolved click in preview triggers the create flow with the typed name.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-wikilink.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — complete-from + apply on pick; the unresolved-click create path reuses `XWorkspace`'s existing create-note form pre-filled, then navigates.

- [ ] **Step 4: Run** full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): wikilink autocomplete and create-on-link`

### Task 12: Hover preview

**Files:**

- Create: `src/components/notes/HoverPreview.tsx`
- Modify: `src/components/notes/NotePreview.tsx` (emit link hover hooks), `src/components/notes/decorations.ts` (CM side hover hook)
- Test: `tests/notes/note-hover-preview.test.tsx`

**Interfaces:**

- Produces: `HoverPreview({ path, anchorRect, onOpen })` — popover card ≤420px wide, renders note content via the existing `NotePreview`; appears after 350ms hover, Esc or mouse-leave dismisses; never for the link's own note; "Open" affordance calls `onOpen`.
- Consumes: note content fetch (existing read API), `NotePreview`.

- [ ] **Step 1: Write the failing test** — fake timers: hover starts timer, `advanceTimersByTime(349)` nothing rendered, `350` renders card with the mocked note's first lines; leave/Esc unmounts; hover on the current note renders nothing.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-hover-preview.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — single shared popover instance to avoid stacking; position clamped to viewport.

- [ ] **Step 4: Run** full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): hover preview popover on links`

### Task 13: Embedded notes (`![[...]]`)

**Files:**

- Modify: `src/components/notes/NotePreview.tsx` (embed rendering), `src/components/notes/decorations.ts` (CM embed widget), `src/styles/styles.css` (embed card + source chip)
- Test: `tests/notes/note-embeds.test.tsx`

**Interfaces:**

- Consumes: `resolveObsidianNotePath` + the preview render pipeline (`NotePreview`); note content fetch (existing read API, works in demo too).
- Produces: `EmbedOptions = { depth: number; maxDepth: 2; onOpenNote }` threaded through `NotePreview` — an embed renders the target note's content via `NotePreview` recursively at `depth + 1`, read-only, wrapped in a card with a source chip (`source · open` → `onOpenNote`); `![[note]]` and `![[note#heading]]` only — block-ID (`^id`) embeds stay deferred; a self-embed, a cycle, a depth overflow, or an unresolved target renders an inert chip labeled `embed: <target>`, never a guess.
- CM side: `![[...]]` line renders as the embed block widget in live preview; the raw text is untouched underneath (substrate rule).

- [ ] **Step 1: Write the failing test** — fixture: `A.md` embeds `![[B]]`, `B.md` embeds `![[A]]`, `C.md` embeds `![[C]]` and `![[Nope]]`; assert `A` renders `B`'s content at depth 1, the `A`-cycle chip at depth 2, `C`'s self-embed and `![[Nope]]` as inert chips, every embed card carries a source chip calling `onOpenNote` with the target path.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-embeds.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — embed resolution in the existing rehype walk; CM widget reuses the same `NotePreview` at `maxDepth`; embed content fetched on render (no cache until proven slow).

- [ ] **Step 4: Run** `npx vitest run tests/notes/note-embeds.test.tsx` then full suite — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): read-only note embeds with cycle protection`

## Phase 3 — Structure + polish

### Task 14: Properties inspector (frontmatter ↔ properties)

**Files:**

- Create: `src/components/notes/properties.ts`, `src/components/notes/PropertiesInspector.tsx`
- Modify: `src/components/workspace/XWorkspace.tsx` (collapsible panel under the title, Edit + Preview modes), `src/components/notes/NoteEditor.tsx` (frontmatter line styled as a collapsed chip row — decoration only)
- Test: `tests/notes/note-properties.test.tsx`

**Interfaces:**

- Produces (pure, in `properties.ts`): `parseProps(content): { props: FrontmatterProp[]; range: { start: number; end: number } | null }` where `FrontmatterProp = { key: string; value: string; kind: "text" | "list" | "number" | "checkbox" | "date" }` (kind inferred from the value shape; `refs:` stays `text`); `serializeProps(original: string, edits: Map<string, string>): string` — **edits only the lines a property owns**; unknown keys render as plain text and are preserved byte-exact when untouched.
- Consumes: `yaml` for safe parsing; writes go through the editor value/save path (Review Focus 2).

- [ ] **Step 1: Write the failing test** — round-trip: doc with `tags:` list, `status: in-progress`, `done: true`, `due: 2026-12-24`, an unknown `custom-key`, a comment line, and CRLF endings; edit `status` → `done` and `done` → `false`; assert every other byte identical, list stays a YAML list, comment preserved. Editing a doc without frontmatter appends a fresh block.

- [ ] **Step 2: Run** `npx vitest run tests/notes/note-properties.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement `properties.ts` then `PropertiesInspector.tsx`** — typed chips (checkbox toggle, date input, list editor one-per-line, number/text inputs); "+ Add property" with key search over keys already used in the vault (client-side scan of the listing's frontmatter, cheap).

- [ ] **Step 4: Run** full suite + `npm run build` — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): properties inspector over raw frontmatter`

### Task 15: App-wide fluidity restyle

**Files:**

- Modify: `src/styles/styles.css`, `src/components/Sidebar.tsx`, `src/components/workspace/XWorkspace.tsx` (document column ~700px + full-width toggle), link-hover consistency in `NotePreview.tsx`
- Test: manual pass + `npx vitest run` (no behavior change)

**Interfaces:**

- Consumes: token vars from Task 1 only — no new hard-coded colors.
- Produces: editor body 16px/1.7, UI 13px/1.4, hairline elevation (borders, shadows only on modals/menus), 6px control / 10px card radii, `Ctrl/Cmd+[` / `]` back-forward through the note open history.

- [ ] **Step 1: Apply the type scale and column width** — add the full-width toggle to the Notes toolbar, persisted per workspace in existing workspace state JSON.

- [ ] **Step 2: Sweep sections** — Today/Review/Projects/Kanban/Work pick up the token retune automatically; fix only spots with hard-coded hexes (grep `#[0-9a-fA-F]{6}` in `src/`, exclude `tokens.css`).

- [ ] **Step 3: Back/forward history** — wrap existing `openNote` calls to record a nav stack; add the two keybindings; unresolved-path clicks are not recorded.

- [ ] **Step 4: Run** full suite + `npm run build` — expect PASS; visually verify dark and light themes.

- [ ] **Step 5: Commit** `feat(app): unified type scale, hairline elevation, note nav history`

### Task 16: Tabs + split panes

**Files:**

- Create: `src/components/notes/paneState.ts`, `src/components/notes/TabBar.tsx`
- Modify: `src/components/workspace/XWorkspace.tsx` (center area becomes a pane tree), `src/components/notes/BacklinksPane.tsx` (binds to the focused pane)
- Test: `tests/notes/notes-panes.test.tsx`

**Interfaces:**

- Produces (pure, `paneState.ts`): `type PaneState = { panes: { id: string; path: string | null }[]; activeId: string }` and `openInActive(state, path)`, `splitPane(state, paneId, dir: "right" | "down"): PaneState`, `closePane(state, paneId): PaneState` (closing the last pane is refused; panes split in place, splitting right copies the active path), `setActive(state, paneId)`.
- Consumes: the existing `openNote` flow routes into the focused pane; each pane runs its own editor/preview/draft (`useDraft` is already keyed per path); backlinks rail (Task 9) follows the focused pane.
- UI: tab bar per pane (close buttons, click to focus); tab context menu: Split right / Split down; `shortcut: pane layout is not persisted across reloads — add saved layouts when asked`.

- [ ] **Step 1: Write the failing test** — reducer: `openInActive` sets the focused pane's path; `splitPane(right)` inserts a pane after the active one with the same path and focuses it; `splitPane(down)` below; `closePane` removes it and focuses a neighbor; closing the only pane is a no-op; opening a note with two panes targets the active pane.

- [ ] **Step 2: Run** `npx vitest run tests/notes/notes-panes.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement `paneState.ts` then the `TabBar` + pane tree in `XWorkspace.tsx`** — single pane renders exactly as today (no visible chrome change until split).

- [ ] **Step 4: Run** full suite + `npm run build` — expect PASS.

- [ ] **Step 5: Commit** `feat(notes): tabs and split panes`

### Task 17: Demo-mode parity (schema v7)

**Files:**

- Modify: `src/client/demo.ts` (v6→v7 migration at the chained-migration site `~:912-980`; adapter), `shared/types.ts` if needed
- Test: `tests/client/demo-parity.test.tsx`

**Interfaces:**

- Consumes: `createDemoApi` (`src/client/demo.ts:41,70`) — same shapes as Tasks 8–13.
- Produces: v7 adds `backlinksIndex` as a derived view (computed on demand from demo notes, not stored — mirroring the server's on-request build); rename in demo rewrites links with the same `rewriteLinks` semantics (import the shared pure functions where they are client-safe).

- [ ] **Step 1: Write the failing test** — seed a v6 fixture (chained migrate v1→v6 from the existing fixtures); assert migration to v7 succeeds with no data change; demo `getBacklinks` returns the same result as the pure `buildBacklinkIndex` over the same notes; demo rename rewrites links and bumps revisions.

- [ ] **Step 2: Run** `npx vitest run tests/client/demo-parity.test.tsx` — expect FAIL.

- [ ] **Step 3: Implement** — v7 stub `{ version: 7 }` migration + adapter methods; if `rewriteLinks` imports server-only code, extract it to `shared/notes/links.ts` (pure, no node imports) and re-export from `domain/workspace/links.ts`.

- [ ] **Step 4: Run** full suite + `npm run build` — expect PASS; click through demo mode manually (editor, slash, gutter, backlinks, properties, embeds, tabs/split).

- [ ] **Step 5: Commit** `feat(demo): schema v7 and full notes parity`

## Execution notes

- Tasks 2, 3, 4, 5, 11, 12, 13 all touch the editor surface (`NoteEditor.tsx` / `NotePreview.tsx` / `decorations.ts`) — implement strictly in order within phases; hard interface dependencies: 8→9, 8→10, 12→13 (embeds reuse the hover/preview pipeline), 9→16 (backlinks rail binds to the focused pane).
- Worktree: create an isolated worktree for the `Notes` branch at execution time (superpowers:using-git-worktrees).
- The VPS connect session happens before the build starts, per the user's plan.
