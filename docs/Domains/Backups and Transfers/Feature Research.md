# Backups and Transfers Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Backups and Transfers](Backups%20and%20Transfers.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Backups and Transfers](Backups%20and%20Transfers.md).

## Feature catalogue

| Feature                         | Tool (core or add-on) | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                 | Reference link                                                                                                                               | Fit with Agent OS (file rules and domain map)                                                      |
| ------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Version history retention       | Backblaze (core)      | Backblaze keeps pre-change and deleted files for a set period: 30 days by default, or 1 year / Forever with version 7.0 or newer. After that, only the current version stays in the backup.                                     | [Version History](https://www.backblaze.com/computer-backup/docs/version-history)                                                            | Backups and Transfers: backups keep old versions. History and Restore handles viewing and restore. |
| Restore by time                 | Backblaze (core)      | In View/Restore Files, set "Files uploaded from: Beginning of Backup" and "Files uploaded to" a date, then click Go to see files as they were at that time.                                                                     | [Restore deleted or previous versions](https://www.backblaze.com/computer-backup/docs/create-a-restore-of-deleted-or-previous-file-versions) | History and Restore plus Backups: point-in-time restore.                                           |
| Three restore ways              | Backblaze (core)      | Choose Download (ZIP, stays available 7 days, up to 500 GB and 20 active zips), Save Files to B2, or USB hard drive. Good: restore fits a single file, a whole machine or a bad network.                                        | [Create a Restore (Web UI)](https://www.backblaze.com/computer-backup/docs/create-a-restore-web-ui)                                          | Backups and Transfers: restore delivery choices and transfer of large sets.                        |
| Restore app with target choices | Backblaze (core app)  | The desktop restore app downloads files directly. Destinations: Custom Folder, Same location and skip identical files, or Same location and overwrite identical files.                                                          | [How to use the restore app](https://help.backblaze.com/hc/en-us/articles/15383074527771-How-to-use-the-restore-app)                         | Backups and Transfers: safe restore rules for existing files.                                      |
| Many backup destinations        | Arq (core)            | Back up to your own cloud account, SFTP server, external drive, NAS or several destinations at once. Uses filesystem snapshots for point-in-time backups. Good: no vendor lock-in, backups are encrypted and versioned.         | [Arq homepage](https://www.arqbackup.com/)                                                                                                   | Backups and Transfers: backups can target different places.                                        |
| Restore without overwrite       | Arq (core)            | Choose a backup record by date, preview contents, restore. If an item exists, choose Overwrite or Do Not Overwrite; the second creates a "Restored by Arq" folder. Restore can ask for admin rights to avoid permission errors. | [Restoring From Backup](https://www.arqbackup.com/docs/arqbackup/pages/restoring.html)                                                       | Backups and Transfers: preview and overwrite choice before restore.                                |
| Restore from the restore app    | Backblaze (core)      | The app shows restore time and destination; restore returns files to their folder or a custom folder. Good: restore works from the desktop client as well as the web.                                                           | [Create a Restore](https://www.backblaze.com/computer-backup/docs/create-a-restore)                                                          | Backups and Transfers: desktop and web restore paths.                                              |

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
