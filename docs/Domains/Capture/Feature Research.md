# Capture Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Capture](Capture.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Capture](Capture.md).

## Feature catalogue

| Feature                               | Tool (core or add-on)                    | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                                    | Reference link                                                                                           | Fit with Agent OS (file rules and domain map)                                                    |
| ------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Browser clipper with shortcut         | Readwise Reader (core add-on)            | Click the extension icon or press `Alt+R` to save a clean, readable copy of the page to the Reader inbox. You can highlight on the page first or open the article in Reader. The extension reads the rendered page, so it saves more than the URL. | [Saving Content to Reader](https://docs.readwise.io/reader/docs/saving-content)                          | Capture: web clipper into the inbox. Captured items become notes later; where they land is open. |
| Save by URL                           | Readwise Reader (core)                   | Prefix any public article URL with `https://wise.readwise.io/save?url=` and open it to save it, same as pressing `A` in Reader and pasting the URL. Works as a Quicklink, browser search shortcut or automation step.                              | [Adding Content to Reader](https://docs.readwise.io/reader/docs/faqs/adding-new-content)                 | Capture: quick capture from browser, phone shortcut or workflow.                                 |
| Save from mobile or drag-and-drop     | Readwise Reader (core)                   | Save with the browser extension, the mobile share sheet, or drag-and-drop file upload. Reader also imports from Pocket, Instapaper, Feedly and similar tools.                                                                                      | [What is Readwise Reader?](https://docs.readwise.io/reader/docs)                                         | Capture: several entry points into one inbox.                                                    |
| Read-it-later with offline reading    | Instapaper (core)                        | Save articles, videos and pages with one click, then read them on phone, tablet, Kindle, Kobo or offline. Articles stay in one library.                                                                                                            | [Instapaper](https://www.instapaper.com/)                                                                | Capture: save to read later. Offline reading matches offline mode.                               |
| Send unread articles to an e-reader   | Instapaper (core, Premium for schedules) | Connect a Kindle email, then send unread articles on a daily or weekly schedule or as a manual digest.                                                                                                                                             | [Kindle](https://www.instapaper.com/docs/ereaders/kindle)                                                | Capture: captured items can go out to another device.                                            |
| Import bookmarks and read-later data  | Raindrop.io (core)                       | Upload an export file from another bookmark manager, read-later app or note app. Verified import sources listed include Raindrop backup, Readwise Reader CSV, Instapaper CSV and Evernote ENEX.                                                    | [Import](https://help.raindrop.io/import)                                                                | Capture and Import and Migration: one import path serves bookmarks, notes and read-later items.  |
| Highlight from web or read-later apps | Readwise (core)                          | Save highlights from web articles by using Reader or a connected read-later app such as Instapaper. Those apps clean up the article and sync highlights to Readwise.                                                                               | [Import from Other Sources](https://docs.readwise.io/highlights/docs/importing-highlights/other-sources) | Capture: highlights flow from capture into notes.                                                |
| Kindle highlights sync                | Readwise (core add-on)                   | Choose Kindle on the import page, install the browser extension, log in to Amazon, and the extension visits the Kindle notebook and syncs highlights with a progress indicator. Manual upload of `My Clippings.txt` also works.                    | [Import from Amazon Kindle](https://docs.readwise.io/highlights/docs/importing-highlights/kindle)        | Capture: device highlights sync into one library.                                                |
| Scan or dictate highlights            | Readwise (core)                          | Scan, type or dictate highlights from physical books in the Readwise app.                                                                                                                                                                          | [Import Highlights](https://docs.readwise.io/highlights/docs/importing-highlights)                       | Capture: scan and voice input into notes.                                                        |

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
