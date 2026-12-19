# Export Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Export](Export.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Export](Export.md).

## Feature catalogue

| Feature                          | Tool (core or add-on)  | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                                            | Reference link                                                                               | Fit with Agent OS (file rules and domain map)                                    |
| -------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Export highlights to note apps   | Readwise (core)        | Export highlights to Notion, Obsidian, Apple Notes, Markdown/CSV and others. New highlights on an already exported document are appended to the end of the note.                                                                                           | [Exporting Highlights](https://docs.readwise.io/highlights/docs/exporting-highlights)        | Export: sends content out. Append-only export protects the target file.          |
| Obsidian export is append-only   | Readwise (core add-on) | The Obsidian plugin syncs new highlights. A new book or article makes a new page; an existing one gets new highlights appended at the bottom. Nothing in Obsidian is overwritten. Some sources sync only a few times a day; you can force a manual resync. | [Readwise to Obsidian](https://docs.readwise.io/readwise/docs/exporting-highlights/obsidian) | Export: Markdown pages and links must stay valid in Obsidian.                    |
| Export one document's highlights | Readwise Reader (core) | In the Notebook tab choose Export: copy all highlights and notes as plain text, download annotations as a Markdown file, or edit the export template (Jinja2). Template variables include url, tags, title, author, summary and category.                  | [Exporting](https://docs.readwise.io/reader/docs/faqs/exporting)                             | Export: Markdown export, with a template for naming and shape.                   |
| Takeout archive                  | Google Takeout (core)  | Choose products and data types, then download an archive. Good: one place to take many kinds of data out.                                                                                                                                                  | [Download your Google data](https://support.google.com/accounts/answer/3024190)              | Export: content out of the app. Export stays separate from Import and Migration. |
| CSV export for read-later items  | Instapaper (core)      | Instapaper lets you export as CSV from the account page; Raindrop lists it as a verified import source.                                                                                                                                                    | [Import](https://help.raindrop.io/import)                                                    | Export: CSV as a simple portable format.                                         |
| Markdown and CSV backup          | Readwise (core)        | Download all highlights as plain text files, or a single document as Markdown. Export list also includes Markdown and CSV.                                                                                                                                 | [Exporting Highlights](https://docs.readwise.io/highlights/docs/exporting-highlights)        | Export: plain files are the output.                                              |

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
