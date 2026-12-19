# Import and Migration Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Import and Migration](Import%20and%20Migration.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Import and Migration](Import%20and%20Migration.md).

## Feature catalogue

| Feature                        | Tool (core or add-on)      | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                                                                                                                                                       | Reference link                                                                          | Fit with Agent OS (file rules and domain map)                                                |
| ------------------------------ | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Import Notion by API or zip    | Obsidian (Importer plugin) | Two paths. Account/API connects to the workspace and preserves databases and formulas (converted to Bases), but needs a token and internet. File import uses a `.zip` export and does not preserve databases, but needs no token or internet. Both show a preview before import. Recommended: import all Notion data in one go so internal links reconcile correctly. | [Import from Notion](https://obsidian.md/help/import/notion)                            | Import and Migration: whole-workspace import to Markdown. Links must stay valid in Agent OS. |
| Import Evernote ENEX           | Obsidian (Importer plugin) | Export notebooks from Evernote as `.enex`, choose Evernote in Importer, select the file, review the template and preview, then import. Advanced options include keeping a tag hierarchy and handling notebook stacks.                                                                                                                                                 | [Import from Evernote](https://obsidian.md/help/import/evernote)                        | Import and Migration: tags and folders must map to workspace structure.                      |
| Import Markdown and zip        | Obsidian (Importer plugin) | Pick files, folders or `.zip` archives, review detected folders and output options, preview examples, then import. Can standardise formatting, move inline tags to properties and apply a template.                                                                                                                                                                   | [Import Markdown files](https://obsidian.md/help/import/markdown)                       | Import and Migration: Markdown default fits. Templates and properties map to notes.          |
| Many source apps               | Obsidian (Importer plugin) | One plugin wizard lists sources: Notion, OneNote, Evernote, Apple Notes, Apple Journal, Google Keep, Bear, Craft, Roam, Logseq, HTML, Markdown, Textbundle, Tomboy and CSV, among others. Set a default import template in a dialog with a variable list.                                                                                                             | [Importer plugin](https://github.com/obsidianmd/obsidian-importer)                      | Import and Migration: a single import entry point with per-tool guides.                      |
| Import guides and wizard       | Obsidian (Importer)        | Landing page describes exporting from the current app, installing Importer, then following the wizard. Each source has its own steps. Good: the user does not need to know the file format first.                                                                                                                                                                     | [Import data into Obsidian](https://obsidian.md/import)                                 | Import and Migration: guided import flow.                                                    |
| Import bookmarks and notes     | Raindrop.io (core)         | Upload an export file from another app. Verified formats include Raindrop backup, Readwise Reader CSV, Instapaper CSV and Evernote ENEX.                                                                                                                                                                                                                              | [Import](https://help.raindrop.io/import)                                               | Import and Migration: file upload import for bookmarks, notes and read-later items.          |
| Migrate reading library        | Readwise Reader (core)     | Connect an Instapaper account in Integrations; articles sync, and new saves cross over. Archived items go to Archive, the ten newest unarchived go to Inbox, the rest to Later. Filtered view `saved_using:instapaper` finds them all.                                                                                                                                | [Migrate Existing Content](https://docs.readwise.io/reader/docs/migrating-content)      | Import and Migration: connected-account migration, with destination folders.                 |
| Import highlights in bulk      | Readwise (core)            | Upload a CSV file for bulk highlights, or upload `My Clippings.txt` for Kindle, or use a Mac tool for Apple Books. Good: several small import formats in one place.                                                                                                                                                                                                   | [Import Your Highlights](https://docs.readwise.io/highlights/docs/importing-highlights) | Import and Migration: CSV and text import.                                                   |
| Download a Google data archive | Google Takeout (core)      | Pick products and data types, then create an archive for transfer to another service. Changes made between request and archive creation may not be in the file.                                                                                                                                                                                                       | [Download your Google data](https://support.google.com/accounts/answer/3024190)         | Export and Backups and Transfers: archive for transfer out, with a snapshot delay.           |

## Gaps and unreached sources

- Google Drive version history, Activity and offline-access help pages were not
  opened (search was rate limited). Only the Drive for desktop advanced guide
  was used for mirroring, streaming and offline cache details.
- Raindrop.io dedicated help pages for the browser clipper, collections and
  backup/export were not opened. Only the Import page was reached; it names an
  export page but that page was not fetched.
- Instapaper help docs beyond the Kindle page were not opened. The homepage and
  the Raindrop import page were used for offline reading and CSV export.
- Time Machine was listed in the brief but no official Apple page was reached;
  no row was written for it.
- Syncthing conflict behaviour is from the official syncing and versioning
  docs. A third-party summary of Syncthing 2.2 tests appeared in search but was
  not used as a source.
- No Dropbox or Google Drive conflict-copy rule was confirmed from official
  pages; the conflict row is from Syncthing only.
