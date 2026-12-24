# Editor

_This doc describes the Editor domain. Includes Images. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

![Freebuff PC editor with the block menu open](../Images/Freebuff-pc-editor.png)

*Research screenshot — the freebuff PC editor in Markdown mode. The `+` button inserts content, blocks have a drag handle like Notion, and the editor shows "Type / for blocks, or start writing".*

> **In short.** Editor is where people write Markdown notes and edit any text or code file. Notes stay real files. People edit together in real time. Open items are listed under Open questions. (D-91, D-96, D-101)

## What it is

### Notes are Markdown files in your folders
A note is one Markdown file in a workspace folder. The name of a note is its file name without `.md`. Markdown is the standard note format. The cloud folder or a local folder holds the file. Fields sit at the top of the note as front matter. (D-13, D-19, D-30, D-91, D-92, D-101)

A workspace belongs to one or more people. It has one cloud folder plus optional extra local folders. Notes, files and events from all folders show together, and sharing and agent scopes can apply per folder. (D-14, D-30)

### One editor for every text file
Opening a note gives a rich editor that formats text but keeps plain Markdown. A source toggle shows the raw text. Opening any other text or code file gives a source editor with colors by file type, line numbers and find, and no rich formatting. (D-64, D-91, D-109)

Each file kind opens in the view that fits it:

| Kind of file | Where it opens |
|---|---|
| Markdown note | Rich editor, with source toggle (D-64) |
| Other text or code file | Source editor: raw text, colors, line numbers, find (D-109) |
| Calendar event (`.ics`) | Calendar event form (D-26); raw file in the source editor (D-109) |
| Image | Image viewer (D-76) |
| CSV | Source editor as text; a table grid is an **Idea** (D-109) |
| Other non-text file, or an unreadable file | File card with download or preview (D-109) |
| View-only access | Read-only editor (D-109) |
| Very large text file | Read-only editor with a warning; the size limit is **Open** in NFR targets (D-109) |

The source editor base covers raw text, colors, line numbers, find, undo and redo. Code help goes through a plugin, not the Editor base. (D-109, D-80)

Other domains own the rest: Views and databases own saved views, boards and tables; Tasks owns tasks and checkbox lines (D-132); Calendar owns `.ics` events; Workspace and folders owns capture into `inbox/` (D-72); Search owns the index, filters and ranking; Comments owns comments; History and Restore owns versions and branches; Import, export and migration owns conversion. (D-91)

### Changing the title renames the file
The title at the top of a note is its file name. Changing the title renames the file, and links follow it. A `# Heading` in the body is only a heading and does not rename the file. (D-92, D-94, D-110)

### New notes start ready to name
A new note starts as `Untitled.md` in the current folder, with the title ready to type over. Agent OS adds `.md`. Names that a file system refuses, such as `/`, `\`, `:` or `?`, are refused with a prompt for another name. A name clash in the same folder asks the person to rename one. (D-113, D-94)

A person can also create a note directly in any folder they choose at that moment. Without a chosen folder, a new note goes to the person's default folder; the workspace default starts at the cloud folder root. (D-119)

### Fields work like page properties
Front matter stays in the note file as the only home for a note's fields. In the rich editor, fields show as a properties panel at the top of the note, like Notion page properties: one row per field, a value control that fits the field (a text box, a date picker, a status pill), plus **Add a property**. Changes update the front matter in the file. Raw front matter stays editable in the source toggle. (D-38, D-64, D-111)

Tags are a front matter field, for example `tags: [launch, pricing]`. Views and agents read them. (D-63)

If front matter is not valid YAML, the note still opens and edits as text. Agent OS does not rewrite it. A small warning shows on the note, and tasks, views and agents ignore its fields until someone fixes them. (D-114)

### Edits save themselves
Edits save to the file after a short pause and when leaving the note. Ctrl+S saves at once. There is no separate draft and no Save prompt. Online edits merge live. Offline edits save to the local copy and sync when online; if two offline changes overlap, Agent OS stops and a person picks a version. Versions belong to History and Restore. (D-112, D-105, D-59, D-52, D-58)

### Links and backlinks work both ways
Standard Markdown links and wiki links both work, and Agent OS updates both when a note is renamed or moved. New links lean toward a standard Markdown link. Links use relative paths and resolve across all workspace folders, cloud and local. (D-62, D-93)

A wiki link always keeps a path in the background and shows the note name in the text and editor. Standard Markdown links use relative paths with their own link text. (D-102)

The backlinks panel lists every note in the workspace that links to it, from any folder. Links in every text and code file count too, not only links in notes. A plain link to something outside the workspace is not tracked or updated. (D-93, D-115)

Two notes with the same name can live in different folders, but not in the same folder. Links get fixed and follow renames. When a target is deleted, the link text stays and the link shows as broken; a restore brings it back. (D-94, D-103)

### Attachments and images live in the workspace
Images and files attached to a note are copied into the workspace folder and linked with a standard Markdown link, so any editor shows them and moving the workspace keeps them. By default they go to one `attachments/` folder at the top of the folder that holds the note; a person can set a standard folder or choose to save beside the note. (D-68, D-99)

Images show in notes and in a viewer with zoom and full screen. On insert, people can resize, crop and compress an image. Agents and plugins can generate or edit images, with results saved as files in the workspace. (D-76)

### Images in captures and fields
Quick capture can save an image as a note in `inbox/`. A file field in a database can hold an image. (D-72, D-39)

### Image viewer and editor (Proposal)
**Proposal.** An image in a note opens in a viewer with zoom in and out, fit to screen, actual size, pan, full screen and next or previous image in the note. The viewer shows the file name, size, dimensions and folder, and a button to copy the file path. On insert and after, a person can resize, crop, rotate and compress an image, with a size preview and a choice to keep the original copy. Formats include common ones such as PNG, JPEG, WebP, GIF and SVG. File tree and cards show small thumbnails.

### Templates and core features
Core note features are backlinks, outline, split panes, note templates and file tree. The Search bar covers jump by name and content search, and shows note names first. (D-65, D-117)

Templates are plain files. People can set a template folder, or select any file as a template when they want to use one, and use it again whenever they want. A person picks a template from a note menu or command; placeholders like `{{title}}`, `{{date}}` and `{{time}}` are filled when the note is made, and unknown placeholders stay as written. Daily notes are not a built-in feature; people create daily notes themselves with Agent OS features. (D-69, D-97)

### Live collaboration
Live collaboration belongs to the core product (D-81, D-90, D-96). People edit together in real time, with presence, cursors, selections, live view updates, and live agent presence and diffs while an agent works. (D-96)

Every shared item with an editor updates live: notes and other text/code files, comments, chats, boards and views (lists, tables, boards, calendars), tasks and events. One live model for all. (D-104)

While people are online, their edits merge in real time. Offline and sync conflicts and branch merges still stop and wait for a person to pick a version. (D-105, D-52)

An agent's live edits show like a person's, inside its scope and approvals. People who can open the item see the edits live and can open a live diff; changes go in the activity record. (D-107, D-66)

Presence follows access. Only people who can open the item see who is there. Each person can hide their own presence for all items or per item. Agents show presence like people. (D-108)

The cost of live collaboration is **Open**. (D-116)

## What it is not

- **Not closed:** not a closed database — notes stay files that any editor opens (D-13); not only notes — saved views, task rules, `.ics` events, comments and versions belong to their own domains (D-91).
- **Not one format or link kind:** not Markdown only — the editor also opens and edits other text and code files (D-91); not wiki links or Markdown links only — both work (D-62).
- **Not hidden data:** not a block editor that hides the Markdown — the file stays plain Markdown (D-64); not a separate copy of fields — front matter in the file is the only home for a note's fields, and the properties panel edits those lines (D-111).
- **Not other features:** not a daily-notes app — daily notes are not a built-in feature, and people make their own (D-69); not inline hashtags as tags — tags live in front matter (D-63); not a separate quick open — the Search bar (D-74) jumps to notes and files by name and searches content (D-117).
- **Not a code IDE:** the source editor has colors, line numbers and find; code help goes through plugins (D-109).
- **Not a full image studio:** layers, filters and a built-in generator panel are not the chosen base (Q-65 option B; D-76).
- **Not a closed image library:** images stay real files in the workspace folder (D-13, D-68); agents and plugins can make and change images as files (D-76).

## How people work in it

### Workflows

Workflows live in [Docs/Workflows](../Workflows/Index.md). Editor workflows:

- [Write a note and link it](../Workflows/Write%20a%20note%20and%20link%20it.md) (Proposal)
- [Start a note from a template](../Workflows/Start%20a%20note%20from%20a%20template.md) (Proposal)
- [Add a screenshot to a note](../Workflows/Add%20a%20screenshot%20to%20a%20note.md) (Proposal)

Image workflows stay in this doc until they move to `Docs/Workflows/`:

#### Workflow: Make a launch banner with an agent (Proposal)

- **Goal:** get a banner image for the launch note.
- **Steps:** ask the design or notes helper: "Make a 1200×630 banner with the launch title and save it next to `Launch plan.md`"; the agent uses an image model or plugin tool (D-76); the result is saved as a file, for example `attachments/launch-banner.png`; the agent links it in the note with a standard Markdown link (D-68); the run and tool actions go in the activity record (D-66).
- **What good looks like:** the image is a real file in the workspace, linked from the note, and the person can view and edit it like any image (D-68, D-76).
- **Example:** Maya asks for three banner options. The agent saves three files and adds them to the note in a small table.

#### Workflow: Use one image in several notes (Proposal)

- **Goal:** reuse a logo in a note, a view and a database row.
- **Steps:** keep `attachments/logo.png` once (D-68); link it from notes with standard Markdown; add it to an image field in a full database (D-39); edit it once and every note shows the new file.
- **What good looks like:** one file, many links, no copies.
- **Example:** Sam updates `attachments/logo.png`; the notes that link it show the new logo.

### Guides

#### Guide: Find and connect notes (Proposal)

1. Press the search shortcut or click the search bar and type part of a note name (D-74, D-117).
2. Open the note and check the backlinks panel to see notes that link to it (D-65, D-93).
3. Add a link to another note: type `[` and pick a note. Agent OS leans toward a standard Markdown link (D-62).
4. Add a tag in the properties panel or front matter, for example `tags: [launch]` (D-111, D-63).
5. Toggle source to see the raw Markdown (D-64).

#### Guide: Open a code file or a calendar event (Proposal)

1. Pick `pricing-site/app.py` in the file tree. The source editor opens with colors and line numbers (D-109).
2. Edit the text (D-109).
3. Pick `events/Dentist.ics` from the calendar or the file tree. The Calendar event form opens (D-26, D-109).
4. To fix the raw file, open it in the source editor (D-109).

#### Guide: Work on one note with another person

1. Share the workspace with a role, or share the note with a person or public link (D-22, D-27, D-28).
2. Edit the note. Edits save to the file on their own (D-112). People online edit together in real time and their edits merge (D-96, D-105). Changes sync between people and apps (D-19, D-59). If an offline copy syncs back and changes overlap, Agent OS stops and a person picks a version (D-52, D-105).
3. Use comments and notifications to talk about the change (D-33, D-43).
4. Open the note's history to see named versions, branch or merge (D-58).
5. Check the activity record to see who or what changed an item (D-66).

#### Guide: View and edit an image in a note (Proposal)

1. Click the image in a note to open the viewer (D-76).
2. Zoom, fit to screen or go full screen (D-76).
3. Click Edit to resize, crop or compress (D-76).
4. Check the size preview, and choose to keep the original copy if you want (**Proposal**).
5. Save. Agent OS writes the changed file in the workspace folder (D-68, D-76).
6. Check the file opens in any editor or file viewer (D-68).

#### Guide: Add an image from the clipboard or phone (Proposal)

1. Copy a screenshot and paste it into a note, or drag a file into the note.
2. Agent OS saves it in `attachments/` or beside the note and writes the Markdown link (D-68).
3. On a phone, share an image to Agent OS quick capture. It lands in `inbox/` as a note with a captured date (D-72).
4. Move or rename the image from the file tree; Agent OS updates the links (D-62).

## How agents work in it

### Agents edit the same files as people
Agents read and edit notes and any other text or code file as files, inside their scope and tools. Agent and user parity is a hard requirement: anything a person can do in the app, an agent can do through tools, inside its scope. The exact tools and MCP design are **Open**. (D-23, D-45, D-98, D-109)

### Agents read fields, tags and links
Agents read front matter fields and tags and follow links. (D-38, D-63, D-62, D-93)

### Agents use templates
Agents have a dedicated template tool, as part of the whole MCP and tool design. (D-97)

### Agents edit live inside scope
Agents show live presence and live diffs while they work, like people. People who can open the item see the edits, inside the agent's scope and approvals. (D-107, D-98)

### Agents record their changes
Agent changes to notes go in the workspace activity record. (D-66)

### Agents generate and edit images as files
Agents and plugins can generate or edit images, with results saved as files in the workspace. (D-76)

### Agents look at and change images (Proposal)
- **Proposal:** agents can open and look at images in the workspace when their model supports image input, and link an image into a note with a standard Markdown link (D-68).
- **Proposal:** an agent can resize, crop, compress, convert, write alt text, or generate a new image through a model or plugin tool (D-76, D-80). Each result is saved as a new file or a versioned change, never a silent overwrite (D-52, D-58).
- **Proposal:** image tools come from models, plugins and connections (D-45, D-73), so the list can grow without changing the app.
- **Idea:** an agent that turns a whiteboard photo into notes and tasks, or takes screenshots of a built app and adds them to docs.
- **Open:** which image tools Agent OS provides and how people turn them on or off (D-45, D-76).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled. Two items from this domain belong to other domains: how a public link shows a note, its front matter and comments is owned by Permissions and sharing with Comments and notifications (D-95); how live edits fit Git-like history and branches is owned by History and Restore (D-106).

## What is proposed

- **Editing look:** how the rich editor handles tables, code blocks and images (D-100); properties panel look: field icons, value controls, field order and the **Add a property** menu (D-111).
- **Source editor look:** line number style, word wrap, the find bar, the file card and the Read only banner (D-109).
- **Panels and layout:** how the backlinks panel looks and where it sits (D-100); split pane layouts and how they are saved (D-55, D-100).
- **Images:** the viewer controls: zoom, fit, actual size, pan, full screen, previous and next; the insert and edit panel: resize, crop, rotate, compress with a size preview, and an option to keep the original copy; supported formats and how an uncommon format is shown or converted; thumbnails in the file tree, views and cards; alt text: a prompt on insert and an option for an agent to write it; file naming for pasted and generated images.

## What is research

Old Notes feature research describes other tools. It is not choices. The screenshot at the top shows the freebuff PC editor; it is research, not a choice. Related old research: Files and Sync, Agents and Images. They describe other tools and are not choices. The old Images feature research describes image tools in other products. It is not a choice.

## What is an idea

- Graph view, canvas and spaced repetition.
- Note plugins.
- A table grid for CSV files (D-109).
- Code help in the Editor: autocomplete, error marks and jump-to-definition, through plugins (D-109, D-80).
- A built-in layers and filters editor.
- Background removal, upscale and style transfer as built-in tools.
- A gallery view over images in a folder or database (D-36).
- Annotations: arrows, boxes and text on a screenshot.
- A shared image library with tags and owners.
- OCR text search inside images (see [Search](Search.md)).
- Image comparison views for generated options.
- Image templates in the sharing library (see [Connections and plugins](Connections-and-plugins.md)).

## Open questions

| Open item | Where it is owned |
|---|---|
| Cost of live collaboration | Non-functional requirements (D-116) |
| Size limit for very large text files that open read-only in the source editor | Non-functional requirements (D-109) |
| How live edits fit Git-like history and branches | History and Restore (D-106) |
| How a public link shows a note, its front matter and comments | Permissions and sharing and Comments and notifications (D-95) |
| Image viewer controls, when compression offers a copy, and which image tools agents get | Editor, this doc (D-95, D-76) |

Image open questions:

- The exact viewer controls and how the viewer looks (from Q-65).
- When compression offers a copy and what quality it picks (from Q-65).
- Which image tools agents get, and whether they come from plugins, models or the app (D-45, D-76).
- Size limits per file and per plan (D-61); how large images and many images affect sync and search (D-74).
- How images in public links show, and how a person stops image download (D-28).
- Whether generated images carry a label or metadata.
- How images behave offline on each app (D-59) and in file history with large files (D-58).

## Research

No live links. Old Notes research is history and is not choices (D-06).
