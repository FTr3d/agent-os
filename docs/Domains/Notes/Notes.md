# Notes

Notes is the core of Agent OS. It is the only surface that got real work in
v0.0.2. The new direction keeps it central, and the real gap is UX quality: the
owner says the current build is unusable for daily notes.

## Scope rule (owner, 2026-12-18)

The owner's words:

> "if i can do it in word, notion, obsidian or any other note/file/text editor
> i want it to be able to do it in the app"

The scope is **everything** people do in Word, Notion, Obsidian and other note,
file and text editors. Nothing is out of scope by default. The build order is
**open** (OQ-38). The feature catalogue is in [Feature Research](Feature%20Research.md).
The surface spec is in [Spec Sheet](Spec%20Sheet.md).

### Capability areas

These are the scope headings. Each one lists what the area covers. Details and
limits within an area stay open until FTr3d sets build slices.

| Area                                | What it covers                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Writing and formatting**          | Quick typing of Markdown, headings, bold, italic, lists, task lists, quotes, tables, code blocks, callouts, highlights, comments, footnotes, links, images, raw HTML rendering (open, needs a sanitizer), math and Mermaid (deferred). Formatting shortcuts and a formatting menu on selected text. |
| **Keyboard and speed**              | Complete keyboard paths for every task, command palette, quick switcher, shortcuts, auto-pair brackets and quotes, smart lists, find and replace, fast open and fast save.                                                                                                                          |
| **Links and knowledge**             | Wiki-style links with autocomplete, `[` opens the note list, backlinks and unlinked mentions, hover previews, embeds and transclusion, tags, aliases, block links, headings, broken-link handling, rename updates links, graph and local graph (deferred). Links stay valid in Obsidian.            |
| **Structure and files**             | File tree, folders, per-folder `+`, tabs, split panes, saved layouts, drag to move files and blocks, bookmarks, outline, daily notes, templates, trash and file history.                                                                                                                            |
| **Blocks and databases**            | Database views over notes (table, board, gallery, list, calendar, timeline), properties, relations, rollups, formulas, sub-items, synced blocks, columns, buttons and automations, forms. Many of these are deferred and reopened by the scope rule (OQ-37).                                        |
| **Files and embeds**                | Open any file type; new files default to Markdown. Images, PDFs, audio, video, attachments, file previews, drag files in, embed files in notes, and a file converter (open idea, OQ-40).                                                                                                            |
| **Search**                          | Search in a note, search the whole workspace, quick switcher, filters and operators, search and replace, results with context and snippets.                                                                                                                                                         |
| **Import, export and print**        | Paste from the web or Word with formatting kept, import an existing folder or vault, export to PDF, slides, static publish, print, and convert between file types (open idea).                                                                                                                      |
| **People and history**              | Multiuser workspaces and notes, per-note sharing, roles and custom roles (see [Permissions](../Permissions/Permissions.md)), comments, person mentions, versions and history, suggestions or edits by agents, approval before a write.                                                              |
| **Phone, tablet and accessibility** | Responsive at every screen width, touch targets, phone and tablet layouts, keyboard reach, screen reader labels, contrast, reduced motion.                                                                                                                                                          |

## The real gap: UX quality

The owner's verdict on the current build: it is unusable for daily notes. He
said he repeatedly felt he "may as well keep using obsidian because this feels
and looks horrible". Notion, Obsidian and their plugins give many
quality-of-life things that people notice only when they are missing.

The example the owner gave: in Obsidian, typing `[` turns into `[]` and shows a
list of vault notes ready to link. That is the bar. The user should not have to
remember syntax, guess where a control is, or hunt through menus.

This gap is the reason the Notes mockup comes first. The scope of v0.1.0 is
decided later, after plans, mockups and designs exist (see [Vision](../../Vision.md)).

### Quality-of-life checklist (draft for FTr3d to add to)

Status: **Draft**. This list is a starting point for FTr3d to add to, cut and
order. It is not approved and not ordered.

What "good" means: it works without thought, it works from the keyboard, it
does not lose work, and it matches what people know from Obsidian and Notion.

#### Writing and formatting

| Item                            | What it does                                                                             | What "good" looks like                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Markdown shortcuts              | Typing `# `, `- `, `1. `, `- [ ] `, `> `, `**text**` formats as you type.                | The block changes as you type, undo restores the text, and it never eats characters.              |
| Selection formatting menu       | Select text and a small menu appears (bold, italic, heading, link, colour or turn into). | One click or shortcut, keyboard reachable, no jump in scroll position. (Notion pattern)           |
| Slash commands                  | Type `/` to add a block or run an action (`/heading`, `/table`, `/todo`, `/image`).      | List filters as you type, Enter applies, Escape closes, works with the keyboard. (Notion pattern) |
| Live preview and reading view   | See formatting inline while editing, or switch to a clean read view.                     | One shortcut toggles view without losing the caret or selection.                                  |
| Tables                          | Create, add rows and columns, move between cells, edit in place.                         | A table is easy to build and edit without hand-aligning pipes.                                    |
| Callouts, highlights, footnotes | Render `> [!note]`, `==highlight==`, `[^1]` footnotes.                                   | They render cleanly and stay plain Markdown in the file.                                          |
| Word and selection count        | Show word count for the note and for selected text.                                      | Always easy to find, updates live.                                                                |

#### Keyboard and speed

| Item                          | What it does                                                                                                             | What "good" looks like                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Auto-pair brackets and quotes | Typing `(` gives `()`, `[` gives `[]`, `"` gives `""`, backtick gives a pair.                                            | Typing the closing char steps over it; wrapping selected text works; delete removes the pair.                               |
| Auto-pair Markdown syntax     | Pairs `**`, `*`, `_`, `~~` and code fences.                                                                              | Bold and italic wrap cleanly; no stray symbols left behind.                                                                 |
| Smart lists                   | Enter continues a bullet, numbered or task list; Tab indents, Shift+Tab outdents; Enter on an empty item exits the list. | Numbering stays right, checkboxes toggle, indentation is predictable. (Obsidian "Smart lists")                              |
| Quick switcher                | `Ctrl/Cmd+O` opens a search box for notes; Enter opens the note; a missing name offers to create it.                     | Fuzzy match by name and path, recent notes first, one key to open. (Obsidian pattern)                                       |
| Command palette               | `Ctrl/Cmd+P` or `Ctrl/Cmd+K` searches every command and shows its shortcut.                                              | Fuzzy match, recent and pinned commands, Escape closes. The app already has a palette (`CommandPalette.tsx`); check parity. |
| Full keyboard path            | Every core action works without a mouse: open files, type, complete links, open menus, switch tabs and panes, save.      | Focus is always visible, focus returns after a menu or dialog, Escape closes.                                               |
| Find and replace              | Find in the open note; search and replace safely; search the whole workspace.                                            | Match count, next and previous, replace and replace all with a confirm.                                                     |
| Spellcheck                    | Native spellchecker with a custom dictionary.                                                                            | Misspellings marked, right-click suggestions work. (Obsidian setting)                                                       |
| Undo and redo                 | Undo and redo typing, format changes and block moves.                                                                    | A single undo reverses the whole action, never half of it.                                                                  |

#### Links and knowledge

| Item                              | What it does                                                                  | What "good" looks like                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Link autocomplete on `[` and `[[` | Typing `[` inserts `[]` and lists workspace notes; typing `[[` does the same. | List opens at once, filters by name and path, Enter inserts the link, Escape closes. Owner's Obsidian example.    |
| Rename updates links              | Renaming or moving a note updates every link in the workspace.                | No broken links after a rename; prompt or automatic, and the user can see which files changed. (Obsidian default) |
| Broken link handling              | A link to a missing note looks different and stays usable.                    | Clicking it offers to create the note; the user never hits a dead end. (Obsidian unresolved links)                |
| Backlinks panel                   | Shows notes that link to the open note, plus unlinked mentions.               | Shows context around each mention; clicking opens the note at the line.                                           |
| Hover preview                     | Hovering a link shows a small preview of the target note.                     | Preview is readable, does not get in the way, works on focus.                                                     |
| Embeds                            | `![[note]]` embeds a note; `![[note#heading]]` embeds a section.              | Renders in preview and keeps the Markdown valid.                                                                  |
| Outline panel                     | Heading tree for the open note; click to jump.                                | Updates as you type; works from the keyboard.                                                                     |
| Tags and aliases                  | `#tag` index and search; `aliases` in frontmatter.                            | Tags autocomplete; aliases work in links.                                                                         |
| Tabs                              | Open many notes in tabs; close, reorder, reopen closed tab.                   | The active tab is clear, titles follow renames, tabs persist per workspace.                                       |
| Split panes                       | Open a second pane beside or below, each with its own note.                   | Split, resize and close are obvious; links open in the right pane. Tested in the mockup first.                    |

#### Structure, files and embeds

| Item                          | What it does                                                                                      | What "good" looks like                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| File tree and folder actions  | Create, rename, move, delete folders and files; per-folder `+` creates a note inside that folder. | Drag to move works, nothing disappears without a confirm or trash, folder state is clear.                                            |
| Drag to move blocks and lines | Drag a block or line handle to reorder text.                                                      | A clear drop line shows where it lands; undo works. (Notion block handle pattern)                                                    |
| Drag files and images in      | Drop an image or file from the file manager into a note.                                          | The file is copied into the workspace and a link or embed is inserted at the drop point. (Obsidian drag and drop)                    |
| Native files                  | The app opens any file type; new files default to Markdown.                                       | Unknown types still open or show a clear message; Markdown stays the default.                                                        |
| Paste from web or Word        | Pasting formatted text becomes clean Markdown: headings, bold, lists, links, tables.              | Formatting is kept, junk styles are dropped, and a paste-as-plain-text shortcut exists. (Obsidian "Convert pasted HTML to Markdown") |
| Daily notes and templates     | One click opens or creates today's note; templates fill a new note.                               | Daily note path is predictable; templates are easy to pick.                                                                          |
| History and trash             | Snapshot history with diffs and restore; trash with restore.                                      | Nothing is lost by mistake; restore preview shows what changes.                                                                      |
| Print, export and publish     | Print or export a note or folder to PDF; export notes as a site; slides.                          | Layout is clean and links work in the export. Deferred items stay marked as ideas.                                                   |

#### Phone, tablet and accessibility

| Item                           | What it does                                                       | What "good" looks like                                                                |
| ------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Responsive at every width      | Phone, tablet, laptop and wide desktop all work.                   | No horizontal page scroll; panes and rails adapt instead of squashing or overflowing. |
| Touch targets and phone chrome | Buttons are easy to hit; bottom bar and note dock work on a phone. | Tap targets at least 44px; no hover-only controls on touch.                           |
| Screen reader and contrast     | Labels on icon buttons, landmarks, focus order, contrast floors.   | Keyboard and screen reader users can do every core task.                              |

References used for this draft: Obsidian Help
([Settings and editor options](https://help.obsidian.md/settings),
[Internal links](https://obsidian.md/help/links),
[Command palette](https://obsidian.md/help/plugins/command-palette),
[Drag and drop](https://obsidian.md/help/drag-and-drop),
[Views and editing mode](https://obsidian.md/help/edit-and-read)) and Notion
Help ([Writing and editing basics](https://www.notion.com/help/writing-and-editing-basics),
[Keyboard shortcuts](https://www.notion.com/help/keyboard-shortcuts)).

### Rules that must not break

- **No dead controls.** If a control has no backend, disable it and say why, or
  do not show it.
- **Never lose work.** Undo, save and history must be safe before fast editing
  tricks.
- **Plain Markdown stays plain.** A file edited in Agent OS must still open and
  read well in Obsidian.

## File and link rules (settled by FTr3d, 2026-12-18)

- **Native files are what they are.** The app can open any file. New files
  default to Markdown.
- **Links become path routes.** A link points to the file path inside the
  workspace and opens as a route in Agent OS.
- **Markdown links must resolve as usable wikilinks in Obsidian too.** No
  app-only link syntax in Markdown.
- **Text files (`.txt`) allow the same links inside Agent OS.** The app parses
  the link pattern in the text file and makes it clickable.
- **No permanent label on those links.** Do not put a badge or marker on link
  text to show it is a link or that it is app-only.
- **One-time notice for file types whose links do not resolve outside Agent
  OS.** The first time a user creates a link in such a file type, show a small
  popup on the side or a bubble that says links do not resolve outside Agent
  OS. Show it once per user, or once per file type; which one is **open**
  (OQ-35).
- **Open idea: a file converter** from any file type to any file type. It is
  not approved. Conversions lose formatting, and it needs a format list and
  per-pair rules (OQ-40).

## Responsive and keyboard requirements

- **Responsive at every screen width.** Phone, tablet, laptop and wide desktop
  all work. No horizontal page scroll.
- **Complete keyboard paths.** A user can do every core task without a mouse.
  Focus is always visible, and Escape closes a menu or dialog.

## Data

- **Built-in sample data.** The Notes mockup must work at once with built-in
  sample notes, so a visitor can try it with no setup.
- **Open the user's own folder.** The mockup must also open the user's own
  folder. On the web this needs a clear story (see OQ-14 and OQ-28 in
  [Open-Questions](../../Open-Questions.md)); on native apps it can be a real
  folder picker.
- Plain Markdown files stay the source of truth.

## Split panes

- Split panes are tested **inside the Notes mockup first**, before any other
  surface is built on top of them.
- `src/components/notes/paneState.ts` holds a reducer and layout tree. Nothing
  renders it today.
- Open question: is the tab strip global or per pane? See OQ-11.

## Session history tab

The Notes rail has a `Sessions` view for agent sessions. It stays in the app
code and is **left out of the Notes mockup**. It belongs to the Agents domain
in the new structure.

## Current code

State labels are defined in [Vision](../../Vision.md).

| Feature                                                  | Code                                                                                                                                               | State                                                                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Markdown editor (CodeMirror), edit and preview           | `src/components/notes/NoteEditor.tsx`, `NotePreview.tsx`                                                                                           | Implemented, tests exist in `tests/notes/` (see note below)                                                                   |
| Wikilinks, aliases, embeds, wikilink autocomplete        | `src/components/notes/wikilinkComplete.ts`, `shared/notes/links.ts`, `tests/notes/`                                                                | Implemented, tests exist                                                                                                      |
| Hover preview, mentions panel, backlinks                 | `src/components/notes/HoverPreview.tsx`, `MentionsPanel.tsx`, `tests/notes/`                                                                       | Implemented, tests exist                                                                                                      |
| Slash menu, gutter, decorations                          | `src/components/notes/SlashMenu.tsx`, `gutter.ts`, `decorations.ts`                                                                                | Implemented, tests exist                                                                                                      |
| Frontmatter properties panel                             | `src/components/notes/PropertiesInspector.tsx`, `PinnedProperties.tsx`, `PropControl.tsx`                                                          | Implemented, tests exist                                                                                                      |
| File tree, page tabs, search, daily note, history, trash | `src/components/workspace/XWorkspace.tsx`, `src/components/workspace/FileHistory.tsx`, `src/components/tabs/PageTabs.tsx`, `src/components/shell/` | Implemented, tests exist (browser and unit)                                                                                   |
| Per-folder `+`                                           | `XWorkspace.tsx` (`createNoteInFolder`, `.tree-folder-add`)                                                                                        | Implemented but unverified: the deferral note said it was UI-only, and later code appears wired. Re-check before trusting it. |
| Split panes                                              | `src/components/notes/paneState.ts`                                                                                                                | Implemented but **not rendered** (dormant code; reducer tests exist). No UI path.                                             |
| Canvas                                                   | none                                                                                                                                               | Idea (deferred in [Deferrals](../../Deferrals.md))                                                                            |
| Database views over notes                                | none                                                                                                                                               | Idea (deferred; reopened by [Views](../Views/Views.md) and the scope rule)                                                    |
| Raw HTML rendering                                       | `NotePreview.tsx` keeps raw HTML as plain text                                                                                                     | Idea (deferred; needs a sanitizer pass)                                                                                       |
| Path-route links, `.txt` link parsing, one-time notice   | none                                                                                                                                               | Idea (settled rules, not built)                                                                                               |
| File converter                                           | none                                                                                                                                               | Idea (open, OQ-40)                                                                                                            |
| Session history tab                                      | `src/components/chat/SessionsList.tsx` in the rail                                                                                                 | Implemented; stays in app code; out of the Notes mockup                                                                       |
| Multiuser note permissions                               | none                                                                                                                                               | Idea (see [Permissions](../Permissions/Permissions.md))                                                                       |

"Tests exist" means the repo has tests for the area. Those tests ran in CI at
v0.0.2. This doc does not claim every edge works; it claims the code and tests
exist. The owner has not verified the UX, and says the current build is not
usable for daily notes.

> Decision for later: **reuse or replace** the current Notes code. The brief
> says not to decide yet. Record it as a later decision for this domain (OQ-10).

## Open items

- **OQ-09** The new visual direction.
- **OQ-10** Reuse or replace the current Notes code.
- **OQ-11** Split-pane behavior (global strip or per pane).
- **OQ-12** Which deferred Notes features are in the next build.
- **OQ-13** Raw HTML rendering or plain text.
- **OQ-14** Sample data and opening the user's own folder.
- **OQ-15** Which old rejected items come back under the scope rule.
- **OQ-34** What does "path route" mean for links in the app UI and URLs?
- **OQ-35** One-time link notice: once per user or once per file type?
- **OQ-36** Which file types allow the same links as `.txt` inside Agent OS?
- **OQ-37** Scope-rule revisit of old rejected items.
- **OQ-38** Build order for the Notes capability areas.
- **OQ-40** File converter: formats and per-pair rules.
- **OQ-42** How deep does interface customisation go? (Partly about Notes.)

## Mockup

The Notes mockup comes before code changes and lives in
[Mockups/Notes](../../Mockups/Notes/Readme.md). Its visual reference will be
added as `docs/Screens/Notes/Reference.png` when approved.

## Flows

Recurring flows will live here. Current flows recorded from v0.0.2:

- **Open or create a note:** pick a file in the tree, or use the create action;
  the page opens in a tab.
- **Link notes:** type `[[` or `[` in the editor; autocomplete lists workspace
  notes; pick one (new UX bar: `[` alone opens the list).
- **Edit with split panes (planned):** split the editor, open a second note
  beside it, edit both. Not rendered yet.
