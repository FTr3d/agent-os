# Notes screen

> Moved from the old `docs/ui-map.md` (§2) on 2026-12-18. Text, selectors and code pointers are kept as recorded on 2026-12-14. This is a map of the v0.0.2 Notes screen, not a spec for the new Notes mockup.

> **Visual reference slot:** `Reference.png` in this folder will hold the Notes reference image when the Notes mockup is approved. It does not exist yet. Do not treat the current screen as an approved visual target.

> **Scope note (2026-12-18):** the owner set a Notes scope rule (everything people do in Word, Notion, Obsidian and other note/file/text editors) and says the current build is unusable for daily notes. This screen map records v0.0.2 only. See [Domains/Notes/Notes.md](../../Domains/Notes/Notes.md).

## 2. Notes surface (`.surface-panel[aria-label="Notes workspace"]`)

Notes is the only surface that is always mounted (hidden + inert when another
surface is active). Its rail is not rendered next to the editor: on desktop it
portals into the shell panel, and its tabs row portals into the panel header.

```
PANEL (260px)                              MAIN
┌───────────────────────────────────────┬──────────────────────────────────┐
│ Notes  Archive  Sessions   ⌕   +   ‹  │ Kanban  Weekly review.md  Chat + │
├───────────────────────────────────────┼──────────────────────────────────┤
│ (count row, only while filtering)     │      Weekly review          ⋯    │
│ ▾ Daily                               │      [frontmatter property chips]│
│     Monday.md                         │      ──────────────────────      │
│ ▾ Projects                            │      # Weekly review             │
│   ▾ Agent OS                          │                                  │
│       Agent OS.md                     │      Some text.                  │
│ Weekly review.md                      │                                  │
│ ───────────────────────────────────   │                                  │
│ + New note                            │                                  │
│ Markdown, text and attachments…       │                                  │
└───────────────────────────────────────┴──────────────────────────────────┘
```

**Measured geometry (1440×900).** Strip 0–58, panel 58–318, content 318–1440.
The note's chrome column — identity row, title and `⋯` — is **700px wide,
centred in the pane** (x 529–1229), so `⋯` sits at x≈1171, not at the window
edge; the Markdown body spans the pane (x 378–1380). `Add icon` / `Add cover`
live in the identity row but only paint on hover, so a resting screenshot shows
neither.

### 2.1 Rail (lives in the panel)

| What you see                                           | Position                                                                            | Component (file:line)              | Selector                                                                                                                       |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| View switch `Notes / Archive / Sessions`               | Panel header, left                                                                  | `XWorkspace.tsx:3938–3966`         | `.rail-tabs` (portalled into `.panel-tabs`), selected button `.selected`                                                       |
| Search glyph (magnifier)                               | Panel header, right group                                                           | `XWorkspace.tsx:3975–3984`         | `.rail-icon`, aria-label `Search notes`                                                                                        |
| Create glyph (`+`)                                     | Panel header, right group                                                           | `XWorkspace.tsx:3985–4000`         | `.rail-icon`, aria-label `Create`, `aria-haspopup="menu"`                                                                      |
| Create menu (`New note` / `New folder`)                | Anchored under the `+`; Escape does not close it in this build — the `+` toggles it | `XWorkspace.tsx:4035–4060`         | `.rail-menu[role="menu"]`                                                                                                      |
| Search field                                           | Below the header, only while search is open                                         | `XWorkspace.tsx:4061–4076`         | `.rail-search` (`#note-filter`)                                                                                                |
| File/folder count ("N files · M folders")              | Above the tree, only while filtering or in a foreign workspace                      | `XWorkspace.tsx:4005–4011`, `4082` | `.rail-count`, `.rail-count-row`                                                                                               |
| Tree                                                   | Body of the panel                                                                   | `XWorkspace.tsx:4125`              | `.tree`, `role="region"`, aria-label `Workspace file tree` (the region is Task 12: axe forbids a bare label on an unroled div) |
| Folder row                                             | Indented by depth × 14px                                                            | `XWorkspace.tsx:529–561`           | `.tree-branch`, `.tree-folder-row`, `.tree-folder`; per-folder `+` = `.tree-folder-add`                                        |
| File row                                               | Indented, icon + name                                                               | `XWorkspace.tsx:637–664`           | `.file-row.tree-file`, selected `.selected`, `aria-label` = path                                                               |
| File-kind badge (`text`, `binary`, …)                  | Right end of a file row                                                             | `XWorkspace.tsx:658–660`           | `.file-kind-badge`                                                                                                             |
| `+ New note` row                                       | Bottom of the list, above the footer                                                | `XWorkspace.tsx:4323–4336`         | `.rail-create-row`, `.rail-create`                                                                                             |
| Footer ("Markdown, text and attachments · local disk") | Bottom of the panel                                                                 | `XWorkspace.tsx:4338–4344`         | `.pane-foot`                                                                                                                   |
| Archive list / empty copy                              | Same body, when `Archive` is selected                                               | `XWorkspace.tsx:4285–4320`         | `.trash-item`, `.empty-copy`                                                                                                   |
| Search results                                         | Same body, when the query is non-empty                                              | `XWorkspace.tsx:4206–4262`         | `.search-hits`, `.search-hit`, `.search-heading`                                                                               |
| Sessions list                                          | Same body, when `Sessions` is selected                                              | `SessionsList.tsx:86–93`           | `.sessions-list`, `.sessions-row`                                                                                              |
| Foreign-workspace marker                               | Count row prefix + disabled create controls                                         | `XWorkspace.tsx:4018–4033`         | `.rail-count` prefix "Selected workspace"                                                                                      |

### 2.2 Page strip (top of the content column, over every surface)

| What you see                                 | Position                             | Component                   | Selector                                              |
| -------------------------------------------- | ------------------------------------ | --------------------------- | ----------------------------------------------------- |
| Tab (title, 13px; active = accent underline) | Top row of content                   | `tabs/PageTabs.tsx:66–87`   | `.page-tab`, active `.page-tab--active`; `role="tab"` |
| Close `×`                                    | Inside a tab, only on hover/focus    | `tabs/PageTabs.tsx:88–102`  | `.page-tab-close`, aria-label `Close <title>`         |
| `+` new tab                                  | After the last tab, never inside one | `tabs/PageTabs.tsx:136–144` | `.page-tab-new`, aria-label `New tab`                 |

Task 12: the tablist now owns only tabs — a `display: contents` wrapper
(`role="tablist"` aria-label `Open pages`) sits inside `.page-tabs` so the
trailing `+` is a sibling, never a child of the list (axe
`aria-required-children`). Selectors and layout are unchanged.

The strip is built in `XWorkspace.tsx:3929–3937` and portals into the shell's
slot (`App.tsx:999`); on the phone it renders inline at the top of the editor.

### 2.3 Editor pane (the page)

| What you see                                                                           | Position                                                                   | Component (file:line)                                                   | Selector                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add icon / Add cover zone                                                              | Top of the chrome column, above the title; paints on hover                 | `notes/PageIdentity.tsx:157–280`, mounted `XWorkspace.tsx:3535–3551`    | `.page-identity`, `.page-identity-cover`, `.page-identity-icon`, `.page-identity-add`                                                                        |
| Note title (file name without `.md`)                                                   | Left of the `⋯`                                                            | `XWorkspace.tsx:3552–3567`                                              | `.editor-heading`, `.editor-title h2`                                                                                                                        |
| `⋯` note actions                                                                       | Right end of the title row                                                 | trigger `XWorkspace.tsx:3366–3376`; menu `3604–3632`                    | `.note-actions-trigger` (aria-label `Note actions`), menu `.note-menu-pop`                                                                                   |
| Note actions menu items                                                                | Anchored right under `⋯`                                                   | `XWorkspace.tsx:3300–3365`                                              | items: `Edit`/`Preview` (label follows state), `History`, `Rename / move`, `Add property` (only when the note has no properties), `Move to trash`            |
| Phone version of the same menu                                                         | Bottom sheet                                                               | `XWorkspace.tsx:3574–3603`                                              | `.note-actions-sheet`, `.note-actions-menu`                                                                                                                  |
| Properties panel (collapsible `Properties` header, one row per key)                    | Between the title row and the editor body                                  | `notes/PropertiesInspector.tsx:76+`, mounted `XWorkspace.tsx:3641–3655` | `.props-panel`, `.props-toggle`, `.props-row`, `.props-key`, `.props-value`, `.props-add`; the raw frontmatter also stays visible in the editor source below |
| Body                                                                                   | Fills the rest of the page                                                 | `XWorkspace.tsx:3887–3918`                                              | `.page-body` (+ `data-tab-id`)                                                                                                                               |
| Markdown editor                                                                        | The body for a note                                                        | `notes/NoteEditor.tsx` (CodeMirror), mounted `XWorkspace.tsx:1193–1206` | `.markdown-editor`                                                                                                                                           |
| General-file heading (path + size + media type)                                        | Title row for a non-note file                                              | `XWorkspace.tsx:3659–3679`                                              | `.editor-heading`, `.editor-title h2`, `.micro`                                                                                                              |
| General-file toolbar (Download)                                                        | Directly under that heading                                                | `XWorkspace.tsx:3680–3690`                                              | `.editor-toolbar`, `.download-link`                                                                                                                          |
| Text file editor                                                                       | Body for a `.txt`-like file                                                | `XWorkspace.tsx:1212–1223`                                              | `.markdown-editor.text-file-editor`                                                                                                                          |
| Image / binary preview                                                                 | Body for an attachment                                                     | `XWorkspace.tsx:3726–3760`                                              | `.general-file`, `.binary-image`                                                                                                                             |
| Read-limit card ("Note too large to open")                                             | Body, when the note exceeds the read limit                                 | `XWorkspace.tsx:3460–3486`                                              | `.general-file--limited`                                                                                                                                     |
| Blank page ("Untitled" + chooser)                                                      | Body, when no tab is open                                                  | `XWorkspace.tsx:3786–3801`                                              | `.note-blank`, `.note-blank-title`, `.note-blank-hint`                                                                                                       |
| Page chooser ("Choose a page" dropdown: `New page`, `Open page`, `Terminal — not yet`) | On the blank page                                                          | `tabs/NewPageChooser.tsx:37–57`                                         | `.page-chooser`, `.page-chooser-trigger`, `.page-chooser-deferred`                                                                                           |
| History panel (snapshots, diffs, restore)                                              | Replaces the body while `History` is on                                    | `XWorkspace.tsx:3810–3820` → `FileHistory.tsx:589`                      | `.note-history`, `.fhp`, `.fhp-diff`                                                                                                                         |
| Rich preview                                                                           | Replaces the body in Preview mode. Note links use same-page workspace URLs | `XWorkspace.tsx:1177–1192` → `NotePreview.tsx:1630`                     | `.note-preview.note-preview--rich`                                                                                                                           |
| Link-settings notice + retry                                                           | Above the body when link settings fail                                     | `XWorkspace.tsx:3841–3860`                                              | `.link-format-note`, `.link-settings-retry`                                                                                                                  |
| Slash menu (`/` in the editor)                                                         | Floating at the caret                                                      | `notes/SlashMenu.tsx:34`                                                | `.slash-menu`, `.slash-menu__group`                                                                                                                          |
| Hover preview of a wikilink                                                            | Floating card near the link                                                | `notes/HoverPreview.tsx:228`                                            | `.hover-preview__card`, `.hover-preview__path`                                                                                                               |
| Wikilink autocomplete                                                                  | CodeMirror tooltip at the caret                                            | `notes/wikilinkComplete.ts`                                             | CodeMirror `.cm-tooltip-autocomplete` (no app class)                                                                                                         |
| "Move note to trash?" dialog                                                           | Centered modal                                                             | `XWorkspace.tsx:4376–4389` → `ui/confirm-dialog.tsx:70`                 | `.confirm-dialog`                                                                                                                                            |

There is **one page at a time**. The pane split tree still exists in
`notes/paneState.ts` but is not rendered (`XWorkspace.tsx:3879–3886`): do not
describe or style a second pane.

### 2.4 Phone-only chrome in Notes (≤760px)

| What you see                                             | Position                                     | Component                                   | Selector                         |
| -------------------------------------------------------- | -------------------------------------------- | ------------------------------------------- | -------------------------------- |
| `← Files` back button                                    | Left of the title row                        | `XWorkspace.tsx:3554–3560` (and 3464, 3661) | `.mobile-back`                   |
| Floating dock: back, search, new note, word count, panel | Pinned near the bottom of the editor         | `XWorkspace.tsx:3494–3534`                  | `.note-dock`, `.note-dock-count` |
| Panel as a bottom sheet                                  | Slides over the content above the bottom bar | `styles.css:1232–1246`                      | `.shell-panel` (fixed, 70dvh)    |

---
