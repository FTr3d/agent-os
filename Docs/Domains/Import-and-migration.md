# Import and Migration

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Guided importers exist for every major tool from the start: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more (D-56). Imported notes become real files in a folder (D-13). Fields come in as front matter at the top of each note (D-38). Tags live in front matter (D-63). Links work two ways — standard Markdown links and wiki links — and Agent OS updates both when a note is renamed or moved (D-62). Attachments and images are copied into the workspace folder and linked with standard Markdown links (D-68). People can also connect outside cloud drives and folders instead of importing (D-19, D-30). First run is a guided start that can include import (D-47). Import is separate from export (D-57).

**Proposal.** Import lives in Settings → Import and at the end of first run (D-47). A person picks the tool, connects it or uploads an export file, sees a preview of what will come in (notes, folders, attachments, tags, links, databases and fields), picks a target folder such as `imports/notion-2026-12-22/` or the workspace root, and starts. A progress screen shows what is done, and a report at the end lists broken links, skipped items and unmatched fields. Imported content is normal workspace content after import: real files people can edit, move and delete.

## What it is not

- Not a one-way lock-in. Imported notes are plain files that export again as open files (D-13, D-57).
- Not the same as connecting a folder. A connected folder stays in its own drive and syncs (D-19, D-30); an import makes a copy in a workspace folder.
- Not export. Export sends content out (D-57); import brings content in (D-56).
- Not only for new users. A person can import into a workspace at any time (D-56).

## How people work in it

### Workflow: Bring an Obsidian vault in (Proposal)

- **Goal:** move a vault of notes, links and images into Agent OS.
- **Steps:** open Settings → Import and pick Obsidian (D-56); upload the vault zip or connect the vault folder (D-19); preview shows notes, attachments and tags; pick target folder `Obsidian/`; run the import; notes become Markdown files with front matter fields kept (D-13, D-38); wiki links stay working as wiki links (D-62); attachments copy into `attachments/` and links point to them (D-68); the report lists any links it could not match.
- **What good looks like:** notes open in Agent OS and VS Code, links work, and the vault folder is unchanged.
- **Example:** Maya imports `second-brain/`. The 320 notes, 40 images and tags arrive, and the report shows two links to missing notes.

### Workflow: Move a Notion workspace (Proposal)

- **Goal:** bring pages, databases and relations from Notion into one workspace.
- **Steps:** pick Notion in Settings → Import (D-56) and connect or upload the export; preview lists pages and databases; pages become Markdown notes in `Notion/`; each database becomes a database view over notes with fields in front matter (D-31, D-32, D-38); choices for select fields keep their options (D-39); relations become links or link fields (**Proposal**); the report lists anything that needs a hand.
- **What good looks like:** pages read as normal notes and databases show as tables and boards (D-36).
- **Example:** Sam imports a project tracker. The `Projects` database arrives with `status`, `due` and `owner` fields, and the board groups by `status`.

### Workflow: Import Google Docs and Apple Notes (Proposal)

- **Goal:** bring writing and quick notes into folders.
- **Steps:** pick Google Docs or Apple Notes (D-56); connect the account or upload the export (D-73); each document becomes a Markdown note with images copied to the workspace (D-68); pick a target folder; run the import and read the report.
- **What good looks like:** formatting stays close to the original, and images show in any editor (D-64, D-68).
- **Example:** Maya imports 12 Google Docs into `Docs/`. Headings, lists, tables and images come in; one embedded spreadsheet lands as a file in `Docs/files/`.

### Workflow: Connect instead of copy (Proposal)

- **Goal:** keep a Google Drive or GitHub folder where it is.
- **Steps:** connect the drive or repo as a folder (D-19, D-30); notes and files from all folders show together (D-30); people who want a copy in the cloud folder use Import instead (**Proposal**).
- **What good looks like:** a person picks between keeping the folder connected or importing a copy, and knows the difference.
- **Example:** Maya connects her GitHub repo `pricing-site` as a folder; she imports her old Notion notes as a copy.

### Guide: Import your notes step by step (Proposal)

1. Open Settings → Import, or pick Import at the end of first run (D-47, D-56).
2. Pick the tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs or another listed tool (D-56).
3. Connect the account or upload the export file (D-19, D-73).
4. Read the preview: what comes in, and what does not.
5. Pick the target folder and start the import.
6. Watch progress, then read the report. Open two or three imported notes to check them.
7. Fix or remove anything the report lists (D-62).
8. Delete the importer's temporary files if you used an upload (**Proposal**).

## How agents work in it

- **Decided:** imported notes are normal files, so agents read and edit them inside their tools and scope (D-13, D-23, D-45). Changes go in the activity record (D-66).
- **Proposal:** an agent can help after an import: fix broken links, suggest folders and tags, add front matter fields to notes that need them, and write a short report of what changed. Bulk edits outside the agent's scope need approval (D-23, D-46).
- **Proposal:** an agent can turn loose imported notes into a view or database by proposing fields (D-36, D-38).
- **Proposal:** people and agents can add new importers through plugins (D-80), so the list of supported tools can grow.
- **Idea:** an agent that maps fields from an old tool to the workspace's own fields and views before import.
- **Idea:** scheduled sync from another tool as a "live import" (see [Connections](Connections.md)).
- **Open:** which import tools ship in the base product, whether an agent can start an import, and how import runs appear in the activity record.

## What is decided

D-13, D-19, D-30, D-31, D-32, D-36, D-38, D-39, D-47, D-56, D-57, D-62, D-63, D-68, D-80. See [Decisions](../Decisions.md).

## What is proposed

- The import screen: pick tool, connect or upload, preview, target folder, progress, report.
- Target folder by default: a dated folder like `imports/<tool>-<date>/`, or a folder the person picks.
- A report for each import: items imported, skipped items, broken links, unmatched fields.
- A record of past imports so a person can see what came in and when.
- Import options per tool: keep folder structure, copy attachments, convert links to standard Markdown (D-62, D-68).
- The first set of guided importers: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more (D-56).
- Large import handling: background run, retry after a network loss, and a resume point.

## What is research

The old Import and Migration feature research describes importers in other tools. It is not a choice. Related old research: [Files and Sync](../../research/files-and-sync/feature-research.md) and [Onboarding and Lessons](../../research/onboarding-and-lessons/feature-research.md).

## What is an idea

- Live two-way sync with other note tools (see [Connections](Connections.md)).
- Import from CSV, JSON and plain Markdown folders.
- A plugin format for community importers (D-80).
- An AI clean-up pass: merge duplicates, fix names, add tags.
- Import file history and versions from Git or other tools (D-58).
- Import from other workspace tools: Trello, Asana, Jira, Google Keep, Bear, Craft and more.
- A printable list of what came in and what needs a fix.

## Open questions

- Exact steps and mappings for each tool; which importers come first, and how they rank in the build order (Q-74 deferred).
- Where imports land by default, and whether a person can import into the workspace root.
- How databases import: as files-only databases, full databases, or a choice (D-31, D-32).
- How links and attachments are rewritten, and what happens to links to notes that do not come in (D-62, D-68).
- What happens when a person imports the same tool again: skip, update or duplicate.
- Who can import into a shared workspace, and how role and folder scopes apply (D-37).
- Size and time limits for imports, and plan storage limits (D-61).
- Whether an import can be undone in one step (ties to [History and Restore](History-and-restore.md), D-58).

## Research

- [Import and Migration feature research](../../research/import-and-migration/feature-research.md)
