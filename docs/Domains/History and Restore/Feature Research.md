# History and Restore Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [History and Restore](History%20and%20Restore.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [History and Restore](History%20and%20Restore.md).

## Feature catalogue

| Feature                                    | Tool (core or add-on)      | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                                                                                                                      | Reference link                                                                                            | Fit with Agent OS (file rules and domain map)                                                |
| ------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| File version history                       | Dropbox (core)             | Open a file's Activity, then Version history, preview a version and click Roll back to this version. Retention depends on plan: 30 days on Basic/Plus/Family, 180 days on Professional/Essentials/Business/Standard, 365 days on Advanced/Business Plus/Enterprise. Does not cover web-based Google or Office Online files.          | [Dropbox version history overview](https://help.dropbox.com/delete-restore/version-history-overview)      | History and Restore: per-file version list, preview and restore. Plain files fit this model. |
| Recover older version from the desktop app | Dropbox (core)             | Right-click the file in File Explorer or Finder, choose Version history, pick a version and roll back. The restored file syncs to other devices.                                                                                                                                                                                     | [Recover older versions](https://help.dropbox.com/delete-restore/recover-older-versions)                  | History and Restore: restore works from the local folder too.                                |
| Deleted files page                         | Dropbox (core)             | Restore deleted items one at a time or in a batch. Plan recovery periods match version history.                                                                                                                                                                                                                                      | [Restore or recover deleted files](https://help.dropbox.com/delete-restore/recover-deleted-files-folders) | History and Restore: separate trash view.                                                    |
| Account or folder rewind                   | Dropbox (core, paid plans) | Rewind undoes file edits, renames, additions and deletions, including actions in shared folders and team folders. Pick a time and rewind a folder (with everything inside) or the whole account. It cannot undo changes older than version history or restore permanently deleted files. Changes show for all shared folder members. | [How to use Dropbox Rewind](https://help.dropbox.com/delete-restore/rewind)                               | History and Restore: bulk restore to a point in time. Shared effect needs a clear warning.   |
| Rewind safety questions                    | Dropbox (core)             | Rewind FAQs say changes made during the rewind affect all members, and a few missing items can be brought back from Deleted files or that file's version history. Good: bulk restore and single-file restore are separate tools.                                                                                                     | [Dropbox Rewind FAQs](https://help.dropbox.com/delete-restore/rewind-faqs)                                | History and Restore: clear scope before a bulk restore.                                      |
| Sync version history                       | Obsidian (Sync add-on)     | Sync history shows recently created or modified notes and attachments, and on desktop shows who last edited a synced file. Version history keeps older versions of notes and attachments for restore; retention depends on plan (Standard 1 month, Plus 12 months; attachments 2 weeks). Restore replaces the note contents.         | [Obsidian version history](https://obsidian.md/help/sync/version-history)                                 | History and Restore: Markdown notes and attachments both have versions.                      |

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
