# Screens Map

Every visible surface in v0.0.2, where it sits, and the code that draws it. This
file is the index for the screen docs. It also holds the "Where is that?" phrase
index and the ownership notes.

Date: 2026-12-14, third pass (calendar rows re-verified by the Task 12
integration/a11y pass, same day). The map was split into screen docs on
2026-12-18 without changing any row, selector or code pointer. Source: the
running app at v0.0.2, rendered at 1440×900 and 390×844 in Chromium. This is a
**map, not a spec**: it describes what is on screen and points at the component
that draws it. Reference screenshots from the original capture lived at
`/opt/data/agent-os/session-reports/ui-map-screens` and are not in the repo.

**Formatting-only pass, 2026-12-15.** A prettier baseline commit reformatted the
map and every code file it cites. Nothing visible changed.

**Structure-only pass, 2026-12-16.** Component and server files moved into
feature folders. Citations were updated to the new paths. Nothing visible
changed.

**Typography-floor pass, 2026-12-15.** The 11px floor is now a gate, not a habit.
`scripts/typography/check.mjs` fails any `px`/`rem`/`em` below 11px anywhere
under `src/`, and `tests/browser/typography.spec.ts` reads the rendered rail
tabs, note body, note preview and chat thread.

**Use it like this.** A spatial phrase ("bottom left of the Notes page", "the
box that opens from the three dots") resolves in three steps:

1. Open the screen doc below.
2. Find the region in that screen's table — position, what you see, selector.
3. Edit the component named there; the selector is the stable anchor, the line
   numbers are orientation only (they drift, selectors rarely do).

| Screen or area | Doc                                              | Covers                                                                                            |
| -------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Shell          | [Shell.md](Shell.md)                             | Icon strip, panel, page strip, overlays, menus, dialogs, phone layout                             |
| Notes          | [Notes/Screen.md](Notes/Screen.md)               | Notes rail, page strip, editor pane, phone chrome (and `Reference.png` slot)                      |
| Kanban         | [Kanban.md](Kanban.md)                           | Kanban surface: Board, Calendar and List views in v0.0.2                                          |
| Chat           | [Chat.md](Chat.md)                               | Chat surface: thread, composer, agent and model chips                                             |
| Utilities      | [Utilities/Utilities.md](Utilities/Utilities.md) | Approvals, Permissions, Recovery, Repositories, Providers, Routes, Import Hermes config, Sessions |
| Calendar       | [Calendar/Calendar.md](Calendar/Calendar.md)     | No separate Calendar screen exists in v0.0.2; open questions only                                 |

If the phrase does not fit any row, §7 below indexes the phrases this map was
built for, and §8 records the three portal hosts that make "the rail" live in a
different file than the thing that renders it.

---

## 7. "Where is that?" index

| If the user says…                                        | It is…                | Edit                                       |
| -------------------------------------------------------- | --------------------- | ------------------------------------------ |
| -------------------------------------------------------- | --------------------- | ------------------------------------------ |
| "the icons down the left"                                | Surface strip         | `ShellStrip.tsx`                           |
| "the little hamburger bottom-left"                       | Utilities trigger     | `App.tsx:946–963`, `ui/workspace-menu.tsx` |
| "the yellow dot"                                         | Connection status     | `ShellStrip.tsx:82–87`                     |
| "the tabs above the page"                                | Page strip            | `tabs/PageTabs.tsx`                        |
| "the tabs inside the sidebar" (`Notes/Archive/Sessions`) | Rail view switch      | `XWorkspace.tsx:3938–3966`                 |
| "the search / plus in the sidebar header"                | Rail glyphs           | `XWorkspace.tsx:3973–4001`                 |
| "the file list / tree on the left"                       | Rail tree             | `XWorkspace.tsx:4125+`                     |
| "the grey line at the bottom of the sidebar"             | Rail footer           | `XWorkspace.tsx:4338–4344`                 |
| "the title of the note"                                  | Editor heading        | `XWorkspace.tsx:3552–3567`                 |
| "the three dots next to the title"                       | Note actions menu     | trigger `XWorkspace.tsx:3366`, menu `3604` |
| "the property chips under the title"                     | Frontmatter inspector | `notes/PropertiesInspector.tsx`            |
| "the row of buttons above the board"                     | Kanban toolbar        | `TaskBoard.tsx:349–365`                    |
| "the box with title/brief fields"                        | Task form             | `TaskBoard.tsx:371–463`                    |
| "the four columns"                                       | Kanban board          | `TaskBoard.tsx:467–529`                    |
| "the card row inside a column"                           | Task card             | `TaskBoard.tsx:481–513`                    |
| "the box floating at the bottom of Chat"                 | Composer              | `Chat.tsx:753–864`                         |
| "the '(No agent)' pill"                                  | Agent chip            | `Chat.tsx:762–774`                         |
| "the 'Model:' label"                                     | Model chip            | `Chat.tsx:822`                             |
| "the window that opens when I press ⌘K"                  | Command palette       | `CommandPalette.tsx`                       |
| "the sheet that lists shortcuts"                         | Shortcut sheet        | `ShortcutSheet.tsx`                        |
| "the bar along the bottom on my phone"                   | Phone strip           | `styles.css:1191–1231`                     |
| "the pill dock inside a note on mobile"                  | Note dock             | `XWorkspace.tsx:3494–3534`                 |

---

## 8. Ownership, portals, and keeping this true

**Three portal hosts move markup between files.** If a request names a place on
screen, edit the file that _builds_ it, not the host that shows it:

| Visible in                            | Built in                           | Hosted by                                       |
| ------------------------------------- | ---------------------------------- | ----------------------------------------------- |
| Panel body (file tree)                | `XWorkspace.tsx:4023` (`fileRail`) | `ShellPanel.tsx:81` via `registerNotesRailHost` |
| Panel header (view tabs, search, `+`) | `XWorkspace.tsx:3938–4001`         | `ShellPanel.tsx:64` via `registerNotesTabsHost` |
| Page strip                            | `XWorkspace.tsx:3929`              | `App.tsx:999` via `registerPageStripHost`       |

**CSS owners.** `src/styles/tokens.css` (palette, type, spacing — the only colour
source), `src/styles/styles.css` (shell grid, content, editor, base controls),
`src/styles/shadcn-theme.css` (shadcn variable bridge), then per-surface sheets:
`components/workspace/x-workspace.css`, `components/chat/chat.css`,
`components/kanban/task-workflows.css`, `components/notes/note-preview.css`,
`components/settings/permissions.css`, `components/settings/providers.css`,
`components/settings/recovery-settings.css`, `components/settings/repository-dialog.css`,
`components/workspace/file-history-panels.css`. `styles.css` rules sit inside
`@layer components`, so unlayered surface sheets win ties — an override that
only matches specificity silently loses.

**Breakpoints.** 1600px (wide content), 1100px (panel peeks instead of
persisting), 1000px (kanban density), 760px (phone shell), plus
`prefers-reduced-motion` for the strip pill and surface fade.

**Keeping it true.** Selectors and component names are the durable anchors;
line numbers were read at `277c3ee` (+ working tree) and will drift. When a
surface gains or loses a region, update its table in the same commit — this
file is docs-only and changes no runtime behaviour, so `npm test` does not
cover it. The working rule in `AGENTS.md` (`A visible change updates the UI
map`) makes that part of the definition of done.
