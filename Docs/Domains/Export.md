# Export

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Export covers everything as open files: folders and databases as Markdown, CSV, `.ics` and zip; app data (chats, views, comments, roles) as readable files; and a one-click workspace download. People can also choose to export content files only, or single items (D-57). Notes and files are real files in folders, and app data such as views, chats, comments, sharing rules and accounts live in Agent OS data (D-13). Calendar events are `.ics` files (D-21). Fields live in front matter at the top of notes (D-38). Comments live in app data (D-33). Every workspace keeps an activity record (D-66). The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48). Export is separate from [Import and Migration](Import-and-migration.md) (D-56, D-57).

**Proposal.** Export lives in Settings → Export and in the menu of a note, folder, view or database. A person picks the scope: the whole workspace, content files only, a folder, or one or more single items. A workspace export is one zip file with a clear folder layout and a README file that explains what is inside. A progress screen shows what is packed, and a download link stays valid for a short time.

## What it is not

- Not a backup service. Backups and Transfers is a Later row; export is a download a person starts (D-57, D-81).
- Not a database dump only. Files come out as open formats: Markdown, CSV, `.ics` and zip (D-57).
- Not a locked format. Any editor can open the notes; spreadsheets open the CSV; calendars open the `.ics` files (D-13, D-21, D-57).
- Not only the whole workspace. Single items and content files only are part of export (D-57).

## How people work in it

### Workflow: Download a whole workspace (Proposal)

- **Goal:** keep a full copy of everything in one download.
- **Steps:** open Settings → Export and pick "Everything" (D-57); click Download workspace (D-57); the zip packs the workspace files (notes, attachments, events, files) plus app data (chats, views, comments, roles, activity record) as readable files; open the zip and read `README.md` first (**Proposal**); check `notes/`, `attachments/`, `events/`, `databases/` and `app/`.
- **What good looks like:** the zip opens on any computer, notes open in any Markdown editor, and app data is readable without Agent OS (D-13, D-57).
- **Example:** Maya downloads `work-workspace-2026-12-22.zip`. It holds `Launch plan.md`, `attachments/launch-banner.png`, `events/Dentist.ics`, `databases/Projects.csv`, and `app/chats/` with her agent chats as Markdown files.

### Workflow: Export one note or folder to share (Proposal)

- **Goal:** send a note and its images to someone outside Agent OS.
- **Steps:** open the note or folder menu and pick Export (D-57); choose Markdown with attachments; Agent OS packs a small zip and keeps links between the files working (**Proposal**); send the zip; the other person opens it in any editor (D-13, D-68).
- **What good looks like:** the note opens with its images, and no other workspace content is in the zip (D-57).
- **Example:** Maya exports `Launch plan.md` with its `attachments/` to send to a contractor.

### Workflow: Move from Agent OS to another tool (Proposal)

- **Goal:** leave with all content in open formats.
- **Steps:** export everything as files (D-57); open the notes folder in Obsidian or VS Code (D-13); open `databases/*.csv` in a spreadsheet (D-57); open `events/*.ics` in Apple Calendar, Google Calendar or Outlook (D-21); read `app/` files as text for chats, views, comments and roles (D-57).
- **What good looks like:** no format needs Agent OS to open.
- **Example:** Sam moves a research project to Obsidian using the files-only export (D-57).

### Workflow: Export a database or view (Proposal)

- **Goal:** get a table of tasks or rows for a report.
- **Steps:** open the database or saved view (D-36); pick Export and choose CSV (D-57); the CSV has one row per item and a column per field; note rows keep their fields in front matter too (D-38); open the CSV in a spreadsheet.
- **What good looks like:** the CSV matches what the view shows, including filters and sort (**Proposal**).
- **Example:** Maya exports the "Launch work" board as CSV and sends it to her accountant.

### Guide: Export your workspace (Proposal)

1. Open Settings → Export (D-57).
2. Pick what to export: everything, content files only, or chosen folders and items (D-57).
3. Pick formats or keep the defaults: Markdown, CSV, `.ics` and zip (D-57).
4. Click Export. Watch the progress screen (**Proposal**).
5. Download the zip when it is ready (**Proposal**).
6. Open the zip and check the README, a note, an image and one app data file (D-57).

## How agents work in it

- **Decided:** export covers agent chats as readable files along with other app data (D-57).
- **Proposal:** an agent can prepare an export for a person inside that person's permissions: pick the items, pack the zip and give the link (D-57, D-74). A personal agent never has more access than its owner (D-23).
- **Proposal:** an agent can write a short summary file for an export, for example what is inside and what was left out because of permissions.
- **Proposal:** export runs by an agent go in the activity record (D-66).
- **Idea:** an agent that packs a project folder into a zip, or writes a report from a database export.
- **Open:** who may export what in a shared workspace, and whether an agent may export on a person's behalf (ties to [Permissions and sharing](Permissions-and-sharing.md), D-37, Q-50).

## What is decided

D-13, D-16, D-21, D-22, D-27, D-33, D-36, D-38, D-48, D-57, D-60, D-66. See [Decisions](../Decisions.md).

## What is proposed

- The Export screen: scope choices (everything, content only, folders, items), format choices and progress.
- The zip layout: folders for content, `attachments/`, `events/`, `databases/` and `app/`, plus a README file.
- How app data is written as readable files: Markdown for chats, comments and docs; JSON or CSV for structured data like views, roles and the activity record.
- Relative links inside the zip so notes still link to their attachments after unpacking (D-62, D-68).
- The one-click "Download workspace" button in workspace settings (D-57).
- File names and long-file handling; a download link time limit.

## What is research

The old Export feature research describes export in other tools. It is not a choice.

## What is an idea

- Scheduled and automatic exports to a connected drive (D-19).
- Export to a Git repository.
- Encrypted export with a password.
- Export of history versions and branches (D-58).
- PDF or HTML export of notes and views.
- Export a single public page (Publishing is a Later row).
- A machine-readable full export with a schema file for people who move to another app.

## Open questions

- Who can export in a workspace: which roles and permissions, and what a public link allows (D-28, D-37, Q-50).
- Exactly how app data looks as files: which format for chats, views, comments, roles and the activity record (D-57).
- Whether an "everything" export includes file history and branches (D-58), deleted items and the full activity record (D-66), and files from connected folders that live on another drive (D-19, D-30).
- Export size and time limits, and large workspaces (D-61).
- Whether comments and chats on items outside a person's access are left out (D-74).
- What happens to exports in progress if a file changes or an agent is running (D-58, D-66).
- Whether a person can export from a phone or only from web and desktop (D-54).

## Research

- [Export feature research](../../research/export/feature-research.md)
