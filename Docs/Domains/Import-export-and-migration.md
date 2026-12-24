# Import, export and migration

_This doc describes the Import, export and migration domain. Scope: Core (D-81, D-79). Includes Import and Migration, Export, and Backups and transfers (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Guided importers cover every major tool
Guided importers cover every major tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more. People can also connect outside cloud drives and folders instead of importing. First run includes an import step. Import brings content in; export sends content out. (D-56, D-19, D-30, D-47, D-57)

### Imported notes stay real files
Imported notes become real files in a folder. Fields come in as front matter at the top of each note. Tags live in front matter. Links work two ways — standard Markdown links and wiki links — and Agent OS updates both when a note is renamed or moved. Attachments and images are copied into the workspace folder and linked with standard Markdown links. (D-13, D-38, D-63, D-62, D-68)

**Proposal.** Import lives in Settings → Import and at the end of first run (D-47). A person picks the tool, connects it or uploads an export file, sees a preview of what comes in (notes, folders, attachments, tags, links, databases and fields), picks a target folder such as `imports/notion-2026-12-22/` or the workspace root, and starts. A progress screen shows what is done, and a report at the end lists broken links, skipped items and unmatched fields. Imported content is normal workspace content after import: real files people can edit, move and delete.

### Export covers everything as open files
Export covers everything as open files: folders and databases as Markdown, CSV, `.ics` and zip; app data (chats, views, comments, roles) as readable files; and a one-click workspace download. People can also choose to export content files only, or single items. (D-57)

Notes and files are real files in folders, and app data such as views, chats, comments, sharing rules and accounts live in Agent OS data. Calendar events are `.ics` files. Fields live in front matter at the top of notes. Comments live in app data. Every workspace keeps an activity record. (D-13, D-21, D-38, D-33, D-66)

The whole app is open source under AGPL 3.0, and self-hosting is free. Roles are custom, with templates, and agent chats come in three depths people choose; an export writes both as readable app data. (D-16, D-48, D-27, D-60, D-56, D-57)

**Proposal.** Export lives in Settings → Export and in the menu of a note, folder, view or database. A person picks the scope: the whole workspace, content files only, a folder, or one or more single items. A workspace export is one zip file with a clear folder layout and a README file that explains what is inside. A progress screen shows what is packed, and a download link stays valid for a short time.

### Backups and transfers (Later)
Backups and Transfers is a **Later** row (D-81, D-165). It is outside the base product. Backups and transfers of workspace data is an **Idea**: scheduled copies, restore points, and moving a workspace or its content to another place. No product choice has been made on scope or how it works.

## What it is not

- Not a one-way lock-in. Imported notes are plain files that export again as open files (D-13, D-57).
- Not the same as connecting a folder. A local folder stays in its own drive and syncs (D-19, D-30); an import makes a copy in a workspace folder.
- Not the same as export. Export sends content out (D-57); import brings content in (D-56).
- Not only for new users. A person can import into a workspace at any time (D-56).
- Not a backup service in the base product. Backups and Transfers is a **Later** part of this domain (D-81, D-165); export is a download a person starts (D-57).
- Not History and Restore. History works like Git with named versions, branches and merges (D-58); see [History and Restore](History-and-restore.md).
- Not a database dump only. Files come out as open formats: Markdown, CSV, `.ics` and zip (D-57).
- Not a locked format. Any editor can open the notes; spreadsheets open the CSV; calendars open the `.ics` files (D-13, D-21, D-57).
- Not only the whole workspace. Single items and content files only are part of export (D-57).
- Not public by default. Nothing is public unless someone chooses it (D-22).

## How people work in it

### Workflows

#### Workflow: Bring an Obsidian vault in (Proposal)

- **Goal:** move a vault of notes, links and images into Agent OS.
- **Steps:** open Settings → Import and pick Obsidian (D-56); upload the vault zip or connect the vault folder (D-19); preview shows notes, attachments and tags; pick target folder `Obsidian/`; run the import; notes become Markdown files with front matter fields kept (D-13, D-38); wiki links stay working as wiki links (D-62); attachments copy into `attachments/` and links point to them (D-68); the report lists any links it could not match.
- **What good looks like:** notes open in Agent OS and VS Code, links work, and the vault folder is unchanged.
- **Example:** Maya imports `second-brain/`. The 320 notes, 40 images and tags arrive, and the report shows two links to missing notes.

#### Workflow: Move a Notion workspace (Proposal)

- **Goal:** bring pages, databases and relations from Notion into one workspace.
- **Steps:** pick Notion in Settings → Import (D-56) and connect or upload the export; preview lists pages and databases; pages become Markdown notes in `Notion/`; each database becomes a database view over notes with fields in front matter (D-31, D-32, D-38); choices for select fields keep their options (D-39); relations become links or link fields (**Proposal**); the report lists anything that needs a hand.
- **What good looks like:** pages read as normal notes and databases show as tables and boards (D-36).
- **Example:** Sam imports a project tracker. The `Projects` database arrives with `status`, `due` and `owner` fields, and the board groups by `status`.

#### Workflow: Import Google Docs and Apple Notes (Proposal)

- **Goal:** bring writing and quick notes into folders.
- **Steps:** pick Google Docs or Apple Notes (D-56); connect the account or upload the export (D-73); each document becomes a Markdown note with images copied to the workspace (D-68); pick a target folder; run the import and read the report.
- **What good looks like:** formatting stays close to the original, and images show in any editor (D-64, D-68).
- **Example:** Maya imports 12 Google Docs into `Docs/`. Headings, lists, tables and images come in; one embedded spreadsheet lands as a file in `Docs/files/`.

#### Workflow: Connect instead of copy (Proposal)

- **Goal:** keep a Google Drive or GitHub folder where it is.
- **Steps:** connect the drive or repo as a folder (D-19, D-30); notes and files from all folders show together (D-30); people who want a copy in the cloud folder use Import instead (**Proposal**).
- **What good looks like:** a person picks between keeping the folder connected or importing a copy, and knows the difference.
- **Example:** Maya connects her GitHub repo `pricing-site` as a folder; she imports her old Notion notes as a copy.

#### Workflow: Download a whole workspace (Proposal)

- **Goal:** keep a full copy of everything in one download.
- **Steps:** open Settings → Export and pick "Everything" (D-57); click Download workspace (D-57); the zip packs the workspace files (notes, attachments, events, files) plus app data (chats, views, comments, roles, activity record) as readable files; open the zip and read `README.md` first (**Proposal**); check `notes/`, `attachments/`, `events/`, `databases/` and `app/`.
- **What good looks like:** the zip opens on any computer, notes open in any Markdown editor, and app data is readable without Agent OS (D-13, D-57).
- **Example:** Maya downloads `work-workspace-2026-12-22.zip`. It holds `Launch plan.md`, `attachments/launch-banner.png`, `events/Dentist.ics`, `databases/Projects.csv`, and `app/chats/` with her agent chats as Markdown files.

#### Workflow: Export one note or folder to share (Proposal)

- **Goal:** send a note and its images to someone outside Agent OS.
- **Steps:** open the note or folder menu and pick Export (D-57); choose Markdown with attachments; Agent OS packs a small zip and keeps links between the files working (**Proposal**); send the zip; the other person opens it in any editor (D-13, D-68).
- **What good looks like:** the note opens with its images, and no other workspace content is in the zip (D-57).
- **Example:** Maya exports `Launch plan.md` with its `attachments/` to send to a contractor.

#### Workflow: Move from Agent OS to another tool (Proposal)

- **Goal:** leave with all content in open formats.
- **Steps:** export everything as files (D-57); open the notes folder in Obsidian or VS Code (D-13); open `databases/*.csv` in a spreadsheet (D-57); open `events/*.ics` in Apple Calendar, Google Calendar or Outlook (D-21); read `app/` files as text for chats, views, comments and roles (D-57).
- **What good looks like:** no format needs Agent OS to open.
- **Example:** Sam moves a research project to Obsidian using the files-only export (D-57).

#### Workflow: Export a database or view (Proposal)

- **Goal:** get a table of tasks or rows for a report.
- **Steps:** open the database or saved view (D-36); pick Export and choose CSV (D-57); the CSV has one row per item and a column per field; note rows keep their fields in front matter too (D-38); open the CSV in a spreadsheet.
- **What good looks like:** the CSV matches what the view shows, including filters and sort (**Proposal**).
- **Example:** Maya exports the "Launch work" board as CSV and sends it to her accountant.

#### Workflow: Restore from a backup (Idea — needs a decision)

- **Goal:** get a workspace or folder back after a bad change or loss.
- **Steps:** pick a backup or time; choose a workspace, folder or item to restore; restore it to a new folder or over the old one; conflicts or overlaps wait for a person (D-52). **Open:** all of this.
- **What good looks like:** nothing is overwritten silently, and a person sees the changes before restore.
- **Example:** Maya restores `Launch plan.md` from yesterday's backup after an agent removes a section.

### Guides

#### Guide: Import your notes step by step (Proposal)

1. Open Settings → Import, or pick Import at the end of first run (D-47, D-56).
2. Pick the tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs or another listed tool (D-56).
3. Connect the account or upload the export file (D-19, D-73).
4. Read the preview: what comes in, and what does not.
5. Pick the target folder and start the import.
6. Watch progress, then read the report. Open two or three imported notes to check them.
7. Fix or remove anything the report lists (D-62).
8. Delete the importer's temporary files if you used an upload (**Proposal**).

#### Guide: Export your workspace (Proposal)

1. Open Settings → Export (D-57).
2. Pick what to export: everything, content files only, or chosen folders and items (D-57).
3. Pick formats or keep the defaults: Markdown, CSV, `.ics` and zip (D-57).
4. Click Export. Watch the progress screen (**Proposal**).
5. Download the zip when it is ready (**Proposal**).
6. Open the zip and check the README, a note, an image and one app data file (D-57).

## How agents work in it

### Imported notes are normal files
Imported notes are normal files, so agents read and edit them inside their tools and scope. Changes go in the activity record. (D-13, D-23, D-45, D-66)

### Agents help after an import (Proposal)
**Proposal:** an agent can help after an import: fix broken links, suggest folders and tags, add front matter fields to notes that need them, and write a short report of what changed. Bulk edits outside the agent's scope need approval (D-23, D-46).

### Agents can build views from imported notes (Proposal)
**Proposal:** an agent can turn loose imported notes into a view or database by proposing fields (D-36, D-38).

### Plugins can add importers (Proposal)
People and agents can add new importers through plugins, so the list of supported tools can grow. (D-80, **Proposal**)

### Agent chats export as readable files
Export covers agent chats as readable files along with other app data. (D-57)

### Agents can prepare an export
**Proposal:** an agent can prepare an export for a person inside that person's permissions: pick the items, pack the zip and give the link (D-57, D-74). A personal agent never has more access than its owner (D-23).

### Agents can write a summary file
**Proposal:** an agent can write a short summary file for an export, for example what is inside and what was left out because of permissions.

### Export runs go in the activity record
**Proposal:** export runs by an agent go in the activity record (D-66).

### Agents and backups (Later)
**Idea:** an agent could run a backup or restore through tools, with a person's approval. **Open** (D-45, D-46). Agent runs and changes are recorded in the activity record. (D-66)

### Ideas and open items
- **Idea:** an agent that maps fields from an old tool to the workspace's own fields and views before import.
- **Idea:** scheduled sync from another tool as a "live import" (see [Connections and plugins](Connections-and-plugins.md)).
- **Idea:** an agent that packs a project folder into a zip, or writes a report from a database export.
- **Open:** which import tools Agent OS provides, whether an agent can start an import, and how import runs appear in the activity record.
- **Open:** who may export what in a shared workspace, and whether an agent may export on a person's behalf (ties to [Permissions and sharing](Permissions-and-sharing.md), D-37, Q-50).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The import screen: pick tool, connect or upload, preview, target folder, progress, report.
- Target folder by default: a dated folder like `imports/<tool>-<date>/`, or a folder the person picks.
- A report for each import: items imported, skipped items, broken links, unmatched fields.
- A record of past imports so a person can see what came in and when.
- Import options per tool: keep folder structure, copy attachments, convert links to standard Markdown (D-62, D-68).
- Guided importers: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more (D-56).
- Large import handling: background run, retry after a network loss, and a resume point.
- The Export screen: scope choices (everything, content only, folders, items), format choices and progress.
- The zip layout: folders for content, `attachments/`, `events/`, `databases/` and `app/`, plus a README file.
- How app data is written as readable files: Markdown for chats, comments and docs; JSON or CSV for structured data like views, roles and the activity record.
- Relative links inside the zip so notes still link to their attachments after unpacking (D-62, D-68).
- The one-click "Download workspace" button in workspace settings (D-57).
- File names and long-file handling; a download link time limit.

## What is research

The old Import and Migration and Export feature research describes importers and export in other tools. It is not a choice. Related old research: [Files and Sync](../../research/files-and-sync/feature-research.md) and [Onboarding and Lessons](../../research/onboarding-and-lessons/feature-research.md).

## What is an idea

- Live two-way sync with other note tools (see [Connections and plugins](Connections-and-plugins.md)).
- Import from CSV, JSON and plain Markdown folders.
- A plugin format for community importers (D-80).
- An AI clean-up pass: merge duplicates, fix names, add tags.
- Import file history and versions from Git or other tools (D-58).
- Import from other workspace tools: Trello, Asana, Jira, Google Keep, Bear, Craft and more.
- A printable list of what came in and what needs a fix.
- Scheduled and automatic exports to a local folder (D-19).
- Export to a Git repository.
- Encrypted export with a password.
- Export of history versions and branches (D-58).
- PDF or HTML export of notes and views.
- Export a single public page (Publishing is a **Later** part of [Permissions and sharing](Permissions-and-sharing.md), D-81, D-165).
- A machine-readable full export with a schema file for people who move to another app.
- Scheduled backups and restore points.
- Restore for one note, folder or whole workspace.
- Backups to outside cloud drives.
- Moving or transferring a workspace to another owner or workspace.
- Encrypted backups and a restore preview.

## Open questions

- Exact steps and mappings for each tool; which importers exist, and how they rank (Q-74).
- Where imports land by default, and whether a person can import into the workspace root.
- How databases import: as files-only databases, full databases, or a choice (D-31, D-32).
- How links and attachments are rewritten, and what happens to links to notes that do not come in (D-62, D-68).
- What happens when a person imports the same tool again: skip, update or duplicate.
- Who can import into a shared workspace, and how role and folder scopes apply (D-37).
- Size and time limits for imports, and plan storage limits (D-61).
- Whether an import can be undone in one step (ties to [History and Restore](History-and-restore.md), D-58).
- Who can export in a workspace: which roles and permissions, and what a public link allows (D-28, D-37, Q-50).
- Exactly how app data looks as files: which format for chats, views, comments, roles and the activity record (D-57).
- Whether an "everything" export includes file history and branches (D-58), deleted items and the full activity record (D-66), and files from local folders that live on another drive (D-19, D-30).
- Export size and time limits, and large workspaces (D-61).
- Whether comments and chats on items outside a person's access are left out (D-74).
- What happens to exports in progress if a file changes or an agent is running (D-58, D-66).
- Whether a person can export from a phone or only from web and desktop (D-54).
- What Backups and Transfers covers.
- What is backed up: files only, or files and app data (D-13).
- Where backups live, how long they are kept, and who pays for the space (D-61).
- How restore fits conflicts (D-52) and history (D-58).
- What "transfer" means: moving a workspace, sharing a copy, or both.

## Research

- [Import and Migration feature research](../../research/import-and-migration/feature-research.md)
- [Export feature research](../../research/export/feature-research.md)
