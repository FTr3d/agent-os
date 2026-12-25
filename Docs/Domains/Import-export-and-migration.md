# Import, export and migration

_This doc describes the Import, export and migration domain. Scope: Core (D-81, D-79). Includes Import and Migration, Export, and Backups and transfers (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Import, export and migration owns importers (tools, steps and field mappings), where imports land, the import preview and report, export (scopes, formats, zip layout, download), migration help (open files and field mapping), and Backups and transfers (Later). It does not own connecting or syncing local folders (Workspace and folders), file formats and their content (their domains), versions and branches (History and restore), who can open items (Permissions and sharing), the activity record (Approvals and audit), the first-run screen itself (Workspace and folders runs the first run; this domain provides the import step), plan limits (Open with Q-68, D-256), or outside tools that connect through plugins (Connections and plugins). (D-246)

### Guided importers cover every major tool
Guided importers cover every major tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more. People can also connect outside cloud drives and folders instead of importing. First run includes an import step. Import brings content in; export sends content out. (D-56, D-19, D-30, D-47, D-57)

Base guided importers cover Obsidian, Notion, Evernote, Apple Notes and Google Docs, plus CSV, JSON and Markdown folders. More tools such as Trello, Asana, Jira, Keep, Bear and Craft stay **Ideas**. Plugins can add importers (**Proposal**). (D-80, D-253)

### Imported notes stay real files
Imported notes become real files in a folder. Fields come in as front matter at the top of each note. Tags live in front matter. Links work two ways — standard Markdown links and wiki links — and Agent OS updates both when a note is renamed or moved. Attachments and images are copied into the workspace folder and linked with standard Markdown links. (D-13, D-38, D-63, D-62, D-68)

### Who can import and where imports land
A member can import into any folder they can edit. A custom role can be given or denied import power (D-274). An agent can import only inside its scope. An import creates new files and never overwrites existing notes unless the person asks. Importing the same tool again defaults to a new dated folder. (D-247)

### How an import runs
A person picks the tool, connects it or uploads an export file, reads a preview of what comes in (notes, folders, attachments, tags, links, databases, fields), picks a target folder (default `imports/<tool>-<date>/`, or root if they choose), and starts. The import runs in the background with progress, can resume after a network loss, and ends with a report listing imported items, skipped items, broken links and unmatched fields. Past imports are listed with what came in. (D-248)

### How databases import
In the preview, each database becomes a full Agent OS database view. Its entries import as note rows (Markdown files with fields in front matter) by default, and the person can choose app-data rows instead. Select options are kept. Relations become link fields or links (**Proposal**). (D-254)

### Export covers everything as open files
Export covers everything as open files: folders and databases as Markdown, CSV, `.ics` and zip; app data (chats, views, comments, roles) as readable files; and a one-click workspace download. People can also choose to export content files only, or single items. (D-57)

Notes and files are real files in folders, and app data such as views, chats, comments, sharing rules and accounts live in Agent OS data. Calendar events are `.ics` files. Fields live in front matter at the top of notes. Comments live in app data. Every workspace keeps an activity record. (D-13, D-21, D-38, D-33, D-66)

The whole app is open source under AGPL 3.0, and self-hosting is free. Roles are custom, with templates, and agent chats come in three depths people choose; an export writes both as readable app data. (D-16, D-48, D-27, D-60, D-56, D-57)

### What an "everything" export includes
A full export includes all workspace cloud folder files, attachments, events, databases, app data (chats, views, comments, roles and the activity record as readable files) and the history as a Git bundle (D-245). It leaves out files in connected local folders that live on other drives (they stay there), deleted items no longer in history (D-238), and anything the exporter cannot see. (D-238, D-249)

### Who can export and agent exports
A whole-workspace export needs export permission: owners and admins by default, and a custom role can get it. Exporting a folder or item needs view access to it. An agent can prepare an export for a person only inside that person's permissions and never more (D-171, D-207), and agent export runs go in the activity record (D-66). A personal agent never exports more than its owner. (D-250)

### How app data is written in an export
The person chooses the format for each kind of data where more than one way is possible. Defaults: Markdown for chats, comments and notes; JSON or CSV for structured data such as views, roles, settings and the activity record. Comments and chats on items outside the exporter's access are left out. Each export zip has a `README.md` that explains the layout. (D-251)

### Export mechanics and source changes
An export takes a point-in-time snapshot when it starts, so edits made during a long export do not break the zip and agents are not paused. A single note or folder export keeps relative links working after unpacking (D-62, D-68). A download link lasts a short time. Large exports run in the background. (D-252)

**Proposal.** Import lives in Settings → Import and at the end of first run (D-47). Imported content is normal workspace content after import: real files people can edit, move and delete.

**Proposal.** Export lives in Settings → Export and in the menu of a note, folder, view or database. A workspace export is one zip file with a clear folder layout and a README file that explains what is inside. A progress screen shows what is packed.

### Backups and transfers (Later)
Backups and Transfers is a **Later** row (D-81, D-165) and sits outside the base product. No product choice is made here. Scheduled backups, restore points, moving a workspace and backups to cloud drives stay **Ideas**. (D-255)

## What it is not

- Not a one-way lock-in. Imported notes are plain files that export again as open files (D-13, D-57).
- Not the same as connecting a folder. A local folder stays in its own drive and syncs (D-19, D-30); an import makes a copy in a workspace folder.
- Not the same as export. Export sends content out (D-57); import brings content in (D-56).
- Not only for new users. A person can import into a workspace at any time (D-56).
- Not a backup service in the base product. Backups and Transfers is a **Later** part of this domain (D-81, D-255); export is a download a person starts (D-57).
- Not History and Restore. History works like Git with named versions, branches and merges (D-58); see [History and Restore](History-and-restore.md).
- Not a database dump only. Files come out as open formats: Markdown, CSV, `.ics` and zip (D-57).
- Not a locked format. Any editor can open the notes; spreadsheets open the CSV; calendars open the `.ics` files (D-13, D-21, D-57).
- Not one format only. The person chooses the format for each kind of data where more than one way is possible (D-251).
- Not only the whole workspace. Single items and content files only are part of export (D-57).
- Not public by default. Nothing is public unless someone chooses it (D-22).
- Not overwriting by default. An import creates new files unless the person asks (D-247).

## How people work in it

### Workflows

#### Workflow: Bring an Obsidian vault in (Proposal)

- **Goal:** move a vault of notes, links and images into Agent OS.
- **Steps:** open Settings → Import and pick Obsidian (D-56, D-253); upload the vault zip or connect the vault folder (D-19); preview shows notes, attachments and tags; pick target folder `Obsidian/`; run the import; notes become Markdown files with front matter fields kept (D-13, D-38); wiki links stay working as wiki links (D-62); attachments copy into `attachments/` and links point to them (D-68); the report lists any links it could not match (D-248).
- **What good looks like:** notes open in Agent OS and VS Code, links work, and the vault folder is unchanged.
- **Example:** Maya imports `second-brain/`. The 320 notes, 40 images and tags arrive, and the report shows two links to missing notes.

#### Workflow: Move a Notion workspace (Proposal)

- **Goal:** bring pages, databases and relations from Notion into one workspace.
- **Steps:** pick Notion in Settings → Import (D-56, D-253) and connect or upload the export; preview lists pages and databases; pages become Markdown notes in `Notion/`; each database becomes a full database view (D-254); entries import as note rows with fields in front matter by default, or as app-data rows if the person chooses (D-254); choices for select fields keep their options (D-39); relations become links or link fields (**Proposal**); the report lists anything that needs a hand (D-248).
- **What good looks like:** pages read as normal notes and databases show as tables and boards (D-36).
- **Example:** Sam imports a project tracker. The `Projects` database arrives with `status`, `due` and `owner` fields, and the board groups by `status`.

#### Workflow: Import Google Docs and Apple Notes (Proposal)

- **Goal:** bring writing and quick notes into folders.
- **Steps:** pick Google Docs or Apple Notes (D-56, D-253); connect the account or upload the export (D-73); each document becomes a Markdown note with images copied to the workspace (D-68); pick a target folder; run the import in the background and read the report (D-248).
- **What good looks like:** formatting stays close to the original, and images show in any editor (D-64, D-68).
- **Example:** Maya imports 12 Google Docs into `Docs/`. Headings, lists, tables and images come in; one embedded spreadsheet lands as a file in `Docs/files/`.

#### Workflow: Connect instead of copy (Proposal)

- **Goal:** keep a Google Drive or GitHub folder where it is.
- **Steps:** connect the drive or repo as a folder (D-19, D-30); notes and files from all folders show together (D-30); people who want a copy in the cloud folder use Import instead (**Proposal**).
- **What good looks like:** a person picks between keeping the folder connected or importing a copy, and knows the difference.
- **Example:** Maya connects her GitHub repo `pricing-site` as a folder; she imports her old Notion notes as a copy.

#### Workflow: Download a whole workspace (Proposal)

- **Goal:** keep a full copy of everything in one download.
- **Steps:** open Settings → Export and pick "Everything" (D-57); click Download workspace (D-57); the export takes a snapshot at the start (D-252); the zip packs the workspace files (notes, attachments, events, files), app data (chats, views, comments, roles, activity record) as readable files and the history as a Git bundle (D-245, D-249); choose the format for each kind of data where more than one way is possible (D-251); open the zip and read `README.md` first (**Proposal**); check `notes/`, `attachments/`, `events/`, `databases/` and `app/`.
- **What good looks like:** the zip opens on any computer, notes open in any Markdown editor, and app data is readable without Agent OS (D-13, D-57).
- **Example:** Maya downloads `work-workspace-2026-12-22.zip`. It holds `Launch plan.md`, `attachments/launch-banner.png`, `events/Dentist.ics`, `databases/Projects.csv`, `app/chats/` with her agent chats as Markdown files, and the history bundle.

#### Workflow: Export one note or folder to share (Proposal)

- **Goal:** send a note and its images to someone outside Agent OS.
- **Steps:** open the note or folder menu and pick Export (D-57); choose Markdown with attachments; Agent OS packs a small zip and keeps links between the files working (**Proposal**, D-252); send the zip; the other person opens it in any editor (D-13, D-68).
- **What good looks like:** the note opens with its images, and no other workspace content is in the zip (D-57).
- **Example:** Maya exports `Launch plan.md` with its `attachments/` to send to a contractor.

#### Workflow: Move from Agent OS to another tool (Proposal)

- **Goal:** leave with all content in open formats.
- **Steps:** export everything as files (D-57, D-249); choose the format for each kind of data (D-251); open the notes folder in Obsidian or VS Code (D-13); open `databases/*.csv` in a spreadsheet (D-57); open `events/*.ics` in Apple Calendar, Google Calendar or Outlook (D-21); read `app/` files as text for chats, views, comments and roles (D-57).
- **What good looks like:** no format needs Agent OS to open.
- **Example:** Sam moves a research project to Obsidian using the files-only export (D-57).

#### Workflow: Export a database or view (Proposal)

- **Goal:** get a table of tasks or rows for a report.
- **Steps:** open the database or saved view (D-36); pick Export and choose CSV (D-57, D-251); the CSV has one row per item and a column per field; note rows keep their fields in front matter too (D-38); open the CSV in a spreadsheet.
- **What good looks like:** the CSV matches what the view shows, including filters and sort (**Proposal**).
- **Example:** Maya exports the "Launch work" board as CSV and sends it to her accountant.

#### Workflow: Restore from a backup (Idea — Later)

- **Goal:** get a workspace or folder back after a bad change or loss.
- **Steps:** pick a backup or time; choose a workspace, folder or item to restore; restore it to a new folder or over the old one; conflicts or overlaps wait for a person (D-52). **Open:** all of this, and Backups and transfers stays **Later** (D-255).
- **What good looks like:** nothing is overwritten silently, and a person sees the changes before restore.
- **Example:** Maya restores `Launch plan.md` from yesterday's backup after an agent removes a section.

### Guides

#### Guide: Import your notes step by step (Proposal)

1. Open Settings → Import, or pick Import at the end of first run (D-47, D-56).
2. Pick the tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs, or CSV, JSON or Markdown folders (D-253); plugins can add more (D-80).
3. Connect the account or upload the export file (D-19, D-73).
4. Read the preview: what comes in, and what does not.
5. Pick the target folder and start the import; it runs in the background (D-248).
6. Watch progress, then read the report. Open two or three imported notes to check them.
7. Fix or remove anything the report lists (D-62).
8. Delete the importer's temporary files if you used an upload (**Proposal**).

#### Guide: Export your workspace (Proposal)

1. Open Settings → Export (D-57).
2. Pick what to export: everything, content files only, or chosen folders and items (D-57).
3. Pick formats for each kind of data where more than one way is possible; defaults are Markdown, CSV, JSON, `.ics` and zip (D-57, D-251).
4. Click Export; it takes a snapshot at the start and runs in the background (D-248, D-252).
5. Download the zip when it is ready (**Proposal**).
6. Open the zip and check the README, a note, an image and one app data file (D-57).

## How agents work in it

### Imported notes are normal files
Imported notes are normal files, so agents read and edit them inside their tools and scope. Changes go in the activity record. (D-13, D-23, D-45, D-66) An agent can import only inside its scope. (D-247)

### Agents help after an import (Proposal)
**Proposal:** an agent can help after an import: fix broken links, suggest folders and tags, add front matter fields to notes that need them, and write a short report of what changed. Bulk edits outside the agent's scope need approval (D-23, D-46).

### Agents can build views from imported notes (Proposal)
**Proposal:** an agent can turn loose imported notes into a view or database by proposing fields (D-36, D-38).

### Plugins can add importers (Proposal)
People and agents can add new importers through plugins, so the list of supported tools can grow. (D-80, D-253)

### Agent chats export as readable files
Export covers agent chats as readable files along with other app data. (D-57, D-251)

### Agents can prepare an export
An agent can prepare an export for a person only inside that person's permissions and never more (D-57, D-171, D-207, D-250). Export runs by an agent go in the activity record (D-66). A personal agent never exports more than its owner (D-23).

### Agents can write a summary file (Proposal)
**Proposal:** an agent can write a short summary file for an export, for example what is inside and what was left out because of permissions.

### Agents and backups (Idea — Later)
**Idea:** an agent could run a backup or restore through tools, with a person's approval. **Open** (D-45, D-46, D-255). Agent runs and changes are recorded in the activity record. (D-66)

### Ideas and open items
- **Idea:** an agent that maps fields from an old tool to the workspace's own fields and views before import.
- **Idea:** scheduled sync from another tool as a "live import" (see [Connections and plugins](Connections-and-plugins.md)).
- **Idea:** an agent that packs a project folder into a zip, or writes a report from a database export.
- **Open:** how import runs appear in the activity record (D-66); whether an agent can start an import (different from helping after an import).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The import screen: pick tool, connect or upload, preview, target folder, progress, report.
- Target folder by default: a dated folder like `imports/<tool>-<date>/`, or a folder the person picks.
- A report for each import: items imported, skipped items, broken links, unmatched fields.
- A record of past imports so a person can see what came in and when.
- Import options per tool: keep folder structure, copy attachments, convert links to standard Markdown (D-62, D-68).
- Large import handling: background run, retry after a network loss, and a resume point.
- The Export screen: scope choices (everything, content only, folders, items), format choices per kind of data, and progress.
- The zip layout: folders for content, `attachments/`, `events/`, `databases/`, `app/` and the history bundle, plus a README file.
- How format choices are shown for each kind of data (D-251).
- Relative links inside the zip so notes still link to their attachments after unpacking (D-62, D-68).
- The one-click "Download workspace" button in workspace settings (D-57).
- File names and long-file handling; a download link time limit.
- Exact mappings for each importer and how broken links are fixed (D-62, D-68).

## What is research

The old Import and Migration and Export feature research describes importers and export in other tools. It is not a choice. Related old research: [Files and Sync](../../research/files-and-sync/feature-research.md) and [Onboarding and Lessons](../../research/onboarding-and-lessons/feature-research.md).

## What is an idea

- Live two-way sync with other note tools (see [Connections and plugins](Connections-and-plugins.md)).
- An AI clean-up pass: merge duplicates, fix names, add tags.
- Import file history and versions from Git or other tools (D-58).
- Import from other workspace tools: Trello, Asana, Jira, Google Keep, Bear, Craft and more.
- A printable list of what came in and what needs a fix.
- Undo a whole import in one step.
- Scheduled and automatic exports to a local folder (D-19).
- Export to a Git repository.
- Encrypted export with a password.
- PDF or HTML export of notes and views.
- Export a single public page (Publishing is a **Later** part of [Permissions and sharing](Permissions-and-sharing.md), D-81, D-165).
- A machine-readable full export with a schema file for people who move to another app.
- Scheduled backups and restore points.
- Restore for one note, folder or whole workspace.
- Backups to outside cloud drives.
- Moving or transferring a workspace to another owner or workspace.
- Encrypted backups and a restore preview.

## Open questions

- Exact steps and mappings for each tool (Q-74, D-253).
- How links and attachments are rewritten, and what happens to links to notes that do not come in (D-62, D-68).
- Size and time limits for imports and exports, and plan storage limits (D-61, Q-68).
- Whether a person can export from a phone or only from web and desktop (D-54).
- How import runs appear in the activity record, and whether an agent can start an import (D-66).
- What Backups and Transfers covers (**Later**, D-255).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Import and Migration feature research](../../research/import-and-migration/feature-research.md)
- [Export feature research](../../research/export/feature-research.md)
