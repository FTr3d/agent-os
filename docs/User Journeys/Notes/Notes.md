# Notes journey

Status: **Draft**. This seed uses only facts from the brief. It is not approved
and not complete.

## Journey 1 — Write a note and link it with `[`

1. The user opens the workspace. The Notes mockup loads with built-in sample
   notes. (Idea for the mockup; not built.)
2. The user types `[`. The editor inserts `[]` with the caret inside, and a
   list of notes in the workspace opens right away. This is the Obsidian
   example from the owner.
3. The user types a few letters. The list filters to matching notes.
4. The user presses Enter. The note name fills the link, the list closes, and
   the link points at a real note in the folder.
5. The user keeps typing Markdown at normal typing speed. The file is plain
   `.md` and stays valid in Obsidian.

Reference: Obsidian's link autocomplete. Not yet checked in a mockup.

## Journey 2 — Open your own folder

1. The user opens the Notes mockup. It starts with built-in sample data.
2. The user chooses to open their own folder.
3. The user picks a folder of Markdown notes.
4. The file tree shows their notes, and they can open and edit them.
5. How this works on the web and on native apps is open (OQ-14, OQ-28).

## Journey 3 — Edit two notes with split panes

Status: **Idea**. Split panes have code in `paneState.ts` but nothing renders
them.

1. The user opens a note.
2. The user splits the editor pane.
3. The user opens a second note in the new pane.
4. The user edits both notes and saves each one.
5. Whether the tab strip is global or per pane is open (OQ-11).

This journey is tested inside the Notes mockup first, before other surfaces
are built on top of it.

## Keyboard path

Every step above must also work from the keyboard, with visible focus and
Escape to close menus and lists. Responsive at every screen width.
