# Storage Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Storage](Storage.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Storage](Storage.md).

## Feature catalogue

| Feature                           | Tool (core or add-on)                  | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                     | Reference link                                                                   | Fit with Agent OS (file rules and domain map)                                        |
| --------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Free space by unchecking folders  | Dropbox (core)                         | Unchecking a folder in selective sync removes it from the hard drive but keeps it in the account. Only folders can be checked, so space is managed at folder level. Good: local disk use is easy to see and change. | [Selective sync overview](https://help.dropbox.com/sync/selective-sync-overview) | Storage: local versus cloud space. Divide with Files and Sync is open.               |
| Online-only files vs local copies | Google Drive (core, Drive for desktop) | Streaming uses minimal disk space for opened or offline files. Mirroring uses significant disk space for a full copy. Users pick the tradeoff per computer.                                                         | [Manage Drive for desktop](https://support.google.com/drive/answer/16631477)     | Storage: same cloud/local choice.                                                    |
| Old-version storage on disk       | Syncthing (core)                       | Old versions sit in `.stversions` inside the shared folder. A custom version path must stay on the same filesystem. Good: version copies have a visible home, and users can find what takes space.                  | [File Versioning](https://docs.syncthing.net/users/versioning)                   | Storage: version copies are part of storage use. History and Restore keeps versions. |
| Out-of-sync data size             | Syncthing (core, GUI)                  | The folder view shows Global State, Local State and the amount of Out of Sync data. Good: the user sees how much data is waiting to move.                                                                           | [An Intro to the GUI](https://docs.syncthing.net/intro/gui)                      | Storage: visible pending data.                                                       |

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
