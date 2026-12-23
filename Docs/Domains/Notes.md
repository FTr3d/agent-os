# Notes

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Includes **Idea** and **Open** items for live collaboration (Later, D-81). Last mapped: 2026-12-23._

![Freebuff PC editor with the block menu open](../Images/Freebuff-pc-editor.png)

*Research screenshot — the freebuff PC version editor in Markdown mode. The `+` button opens a menu to insert content: Text, Heading 1, Heading 2, Heading 3, Bulleted list, Numbered list, Checklist, Quote, Table, Divider, Code block, Equation, Callout, Table of contents, Chart and Image. Blocks have a drag handle that says "Drag to move", like Notion. The editor also shows "Type / for blocks, or start writing".*

## What it is

**Decided.** Notes are real Markdown files in workspace folders (D-13). They live in the cloud folder or connected folders (D-19, D-30). Fields sit at the top of a note as front matter (D-38).

**Decided.** Links work two ways: standard Markdown links and wiki links both work, and Agent OS updates both when a note is renamed or moved. When a person creates a new link, Agent OS leans toward a standard Markdown link (D-62).

**Decided.** Tags are a front matter field, for example `tags: [launch, pricing]` (D-63). The editor is a rich editor that keeps plain Markdown: formatting works like a normal document, the file stays plain Markdown, and a source toggle shows the raw text (D-64).

**Decided.** Images and files attached to a note are copied into the workspace folder (for example `attachments/` or beside the note) and linked with a standard Markdown link, so any editor shows them and moving the workspace keeps them (D-68).

**Decided.** Images show in notes and in a viewer with zoom and full screen. On insert, people can resize, crop and compress an image. Agents and plugins can generate or edit images, with results saved as files in the workspace (D-76).

**Decided.** Core note features come from the start: backlinks, outline, split panes, note templates, file tree and quick open search (D-65). Templates are plain files. People can set a template folder, or select any file as a template when they want to use one, and use it again whenever they want (D-69). Daily notes are not a built-in feature; people create daily notes themselves with Agent OS features (D-69).

## What it is not

- Not a closed database. Notes stay files that any editor opens (D-13).
- Not wiki links or Markdown links only. Both work (D-62).
- Not a block editor that hides the Markdown. The file stays plain Markdown (D-64).
- Not a daily-notes app. Daily notes are not a built-in feature; people make their own (D-69).

## How people work in it

### Workflow: Write a note and link it (Proposal)

- **Goal:** write a launch note and connect it to pricing.
- **Steps:** create `Launch plan.md`; type `# Launch plan` and format with the rich editor (D-64); add `tags: [launch]` in front matter (D-63); type `[Pricing]` and pick `Pricing.md`; Agent OS writes a standard Markdown link (D-62); rename `Pricing.md` to `Prices.md` and the link updates (D-62).
- **What good looks like:** the note opens in Agent OS and VS Code; the link works in both; the tag shows in views (D-36).
- **Example:** Maya writes `Launch plan.md`, links `Pricing.md`, then renames it to `Prices.md`. The link in `Launch plan.md` now points to `Prices.md`.

### Workflow: Start a note from a template (Proposal)

- **Goal:** start a meeting note with the same fields every time.
- **Steps:** set a template folder or pick `templates/meeting.md` as a template (D-69); when you need a note from it, pick the template and Agent OS copies it into the target folder (D-69); fill fields in front matter (D-38); open a second note beside it in a split pane (D-65).
- **What good looks like:** templates are plain files that any editor can change, and picking one takes a moment.
- **Example:** Maya sets `templates/` as her template folder. She picks `meeting.md` and gets `Meetings/Sync.md` with `date` and `tags: [meeting]` at the top.

### Workflow: Add a screenshot to a note (Proposal)

- **Goal:** attach a screenshot to a note so it shows in any editor.
- **Steps:** paste the image into `Launch plan.md`; Agent OS saves `attachments/launch-plan-1.png` and writes `![Screenshot](attachments/launch-plan-1.png)` (D-68); resize, crop or compress it on insert if needed (D-76); open the folder in VS Code to see the same image (D-68).
- **What good looks like:** the file stays in the workspace folder and moves with it.
- **Example:** Maya pastes a dashboard screenshot. It shows in Agent OS and in any Markdown editor.

### Guide: Find and connect notes (Proposal)

1. Open quick open and type part of a note name (D-65).
2. Open the note and check the backlinks panel to see notes that link to it (D-65).
3. Add a link to another note: type `[` and pick a note. Agent OS leans toward a standard Markdown link (D-62).
4. Add a tag in front matter, for example `tags: [launch]` (D-63).
5. Toggle source to see the raw Markdown (D-64).

### Guide: Work on one note with another person today (Decided base)

1. Share the workspace with a role, or share the note with a person or public link (D-22, D-27, D-28).
2. Edit the note. Changes sync between people and apps (D-19, D-59).
3. If two edits overlap, Agent OS stops and a person picks a version (D-52).
4. Use comments and notifications to talk about the change (D-33, D-43).
5. Open the note's history to see named versions, branch or merge (D-58).
6. Check the activity record to see who or what changed an item (D-66).

## How agents work in it

- Agents read and edit notes as files inside their tools and scope (D-23, D-45).
- Agents read front matter fields and tags (D-38, D-63) and follow links (D-62).
- Agent changes to notes are recorded in the workspace activity record (D-66).
- **Proposal:** agents can use templates through tools; the exact tools are **Open**.

## What is decided

D-13, D-14, D-19, D-22, D-27, D-28, D-30, D-33, D-38, D-43, D-52, D-58, D-59, D-62, D-63, D-64, D-65, D-66, D-68, D-69, D-76, D-81. See [Decisions](../Decisions.md).

## What is proposed

- How the backlinks panel looks and where it sits.
- Template placeholders and how a template is picked (menu, command or button).
- Split pane layouts and how they are saved (D-55).
- How the rich editor handles tables, code blocks and images.

## What is research

Old Notes feature research describes other tools. It is not choices. The screenshot at the top shows the freebuff PC editor; it is research, not a choice. Related old research: Files and Sync and Agents. They describe other tools and are not choices.

## What is an idea

- Graph view, canvas and spaced repetition.
- Inline hashtags as tags (not chosen; tags live in front matter, D-63).
- Note plugins.
- Daily notes (not a built-in feature; people can make their own, D-69).

**Idea — live collaboration (Later, D-81).** People editing together in real time: presence (who is here), cursors, selections and live view updates; also live agent presence and diffs while an agent works. No choice has been made on whether Agent OS builds these, and how they work. **Decided base:** people already share notes through workspaces and shares (D-14, D-22, D-27, D-28); overlapping changes stop and wait for a person (D-52); apps work offline and sync when online (D-59); history is Git-like (D-58); comments notify in four channels (D-33, D-43), and the activity record shows who or what changed an item (D-66). Any real-time design must fit D-52, or the owner changes D-52 in a new decision.

- Presence: see who is viewing or editing an item.
- Cursors and selections for each person.
- Live view updates for boards, lists and databases.
- Live agent presence and live diffs while an agent works.
- Example: Maya and Sam edit `Launch plan.md` together. Whether they see each other's cursors is **Open**. A live board would update without reload.

## Open questions

- How links are stored and updated in detail; how backlinks work across folders and connected drives.
- How a public link shows a note (D-28) and how comments show on it (D-33).
- Image details: viewer controls, when compression offers a copy, and which image tools agents get (D-76).
- Do we build real-time editing at all, and when: in the first version or later?
- Which items get live updates: notes and files, comments, chats, boards and views, calendars, tasks?
- How does real-time editing fit D-52 (conflicts stop and wait) and offline copies (D-59)?
- How does real-time editing fit Git-like history and branches (D-58)?
- Who can see presence, and can a person hide it?
- How do people see and follow an agent's live edits?
- How much work and cost does real-time sync add to every app?

## Research

- [Notes feature research](../../research/notes/feature-research.md)
