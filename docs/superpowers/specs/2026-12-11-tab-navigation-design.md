# Universal tab bar — design

Status: **specified, not implemented.** Branch `app-shell`, HEAD `d6acec6`.

## The model (user-confirmed, 2026-12-11)

The tab bar is the app's navigation. One strip, always present, independent of
which rail list is showing. Every tab is a **page**: a note, a project, a board,
a chat, a surface's home. Several can be open; each has its own identity and
closes on its own.

1. **Strip icons launch.** Pressing Notes / Projects / Kanban / Chat appends a
   tab for that surface's default page. It never switches a hidden "current
   surface" behind the pane.
2. **Rail lists are lists.** `Notes · Archive · Sessions` changes only what the
   panel shows. The main pane, the tab bar and the open page are untouched.
3. **One tab per page.** Opening a note appends (or focuses) a tab titled with
   its filename. Five notes means five tabs.
4. **Any page type can be a tab.** A tab carries a page reference, not an index
   into a surface.
5. **No tabs open → a chooser**: new page, open page, and terminal later.
6. **Split panes are out of scope** for this pass. One page visible at a time.

## Page reference

```ts
type PageRef =
  | { kind: "note"; path: string }
  | { kind: "surface"; surface: "Projects" | "Kanban" | "Chat" }
  | { kind: "session"; id: string }; // a chat thread
```

Titles derive from the reference: a note shows its filename, a surface shows its
name, a session shows its title (falling back to its source · time). A tab's id is
stable for its lifetime so focus, close and reorder never depend on the reference.

## Behaviour

- **Open or focus**: choosing a page that is already open focuses its tab instead
  of opening a duplicate. This applies to rail rows, strip icons, wikilinks, the
  palette and deep links alike.
- **Close**: per-tab `×`, hover/focus revealed, closes that tab only; closing the
  active tab activates its right neighbour, else its left; closing the last tab
  shows the chooser.
- **Persist**: the open tab set and the active tab are stored per workspace and
  restored on reload, keyed like the other workspace state. A tab whose page has
  disappeared (note deleted on disk) opens as a "not found" tab rather than
  vanishing silently — the same honesty rule the rest of the app follows.
- **Deep links**: `?surface=Notes&path=…` opens or focuses that page's tab; the
  URL follows the active tab.
- **Rail switch keeps the pane**: changing the list never closes, reorders or
  re-renders the open page.

## What this replaces

Today a single pane owns a `TabBar` and holds **one** path; `paneState.ts` carries
a split tree, per-pane editors and per-pane tab strips. This pass collapses that to
one page per tab, one strip for the surface, and leaves the split machinery dormant
for a later decision rather than deleting it blind.

## The five reported defects, and where they land

| #   | Defect                                                                                                                       | Lands in                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| D1  | Switching rail lists cleared the main pane                                                                                   | Satisfied by the model (task 3)                                                      |
| D2  | Folder `+` renders below the row, overlapping the first child                                                                | Task 7 (CSS: row-relative, vertically centred)                                       |
| D3  | Hovering `New note` reveals another folder's `+`                                                                             | Task 7 (scope the reveal to the folder's own row/subtree)                            |
| D4  | Tab `+` replaced the open note instead of appending                                                                          | Satisfied by the model (task 2/4)                                                    |
| D5  | Notes chrome reads as random: boxed tab pill, `Add icon` / `Add cover` as body buttons, `⋯` floating centred under the title | Task 7 (strip styling, page-identity placement, `⋯` pinned right in the heading row) |

## Not in scope

Split panes, per-pane tab strips, dragging tabs between surfaces, terminal tabs
(reference kind only), session-to-chat wiring beyond opening a session page, and
any change to the note editor's writing behaviour.

## Risks

- **Persistence is new surface area**: a stale tab list must never block boot. Store
  references only, resolve lazily, and drop references that fail to resolve after
  one retry.
- **Chat without a session list**: sessions were deleted from the chat surface with
  its rail, so a session tab resolves by id only. If that proves hollow, the panel's
  `Chats` list is the place it comes back — not a chat-internal rail.
