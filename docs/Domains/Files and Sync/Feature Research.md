# Files and Sync Feature Research

Research date: 2026-12-19. This catalogue collects features and workflows from
current products for the [Files and Sync](Files%20and%20Sync.md) domain.

Tools researched: Google Drive, Dropbox, Syncthing, Backblaze, Arq; Readwise, Raindrop, Instapaper; Dropbox Rewind, Google Drive version history, Google Takeout, Obsidian Importer, Time Machine.

How we researched it: web search and help-page excerpts for each tool. Each row comes from a help page, guide or official docs page. Each row says what the feature does, how it
behaves and the workflow it shows, and what good looks like. Links sit in each
row. Nothing here is an approved Agent OS feature. No build order or v0.1.0 cut
is set; the owner decides scope.

App file rules used in the notes: new files default to Markdown; any file opens
in place; links become path routes inside the workspace; `.txt` links work
inside Agent OS only; Markdown stays usable in Obsidian. Where a row has no
file-rule effect, the Fit column says so.

Related docs: [Domains Map](../../Domains.md), [Files and Sync](Files%20and%20Sync.md).

## Feature catalogue

| Feature                                   | Tool (core or add-on)                  | How it behaves and the workflow it shows (what good looks like)                                                                                                                                                                                                                                             | Reference link                                                                   | Fit with Agent OS (file rules and domain map)                                                                 |
| ----------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Selective sync (folder-level)             | Dropbox (core)                         | Pick which folders live on one computer's disk. Unchecked folders stay in the account, not on disk. Only whole folders can be chosen, not single files. The choice is per computer and does not change other computers. Workflow: keep a big archive in the cloud and only the current project on a laptop. | [Selective sync overview](https://help.dropbox.com/sync/selective-sync-overview) | Files and Sync: matches mixing cloud and local files. Local copy is per device.                               |
| Streaming vs mirroring                    | Google Drive (core, Drive for desktop) | Streaming (default) keeps files in the cloud and downloads only files you open or mark offline. Mirroring keeps a full local copy, so all files work offline and stay on disk if the app crashes. Shared drives use streaming; computer folders use mirroring.                                              | [Manage Drive for desktop](https://support.google.com/drive/answer/16631477)     | Files and Sync: the cloud/local split the domain already allows. Offline mode if enabled.                     |
| Make files available offline              | Dropbox (core)                         | Right-click a file or folder and choose Make available offline. Offline edits do not sync until the device is back online, then sync automatically. Workflow: mark a project folder offline before a flight.                                                                                                | [Access files offline](https://help.dropbox.com/sync/access-files-offline)       | Files and Sync: offline mode. Plain files stay the source of truth.                                           |
| Conflict copy instead of silent overwrite | Syncthing (core)                       | When two devices change the same file at once and the content differs, one copy is renamed `<name>.sync-conflict-<date>-<time>-<device>.<ext>`. The older modification time becomes the conflict copy. The conflict file then syncs as a normal file to other devices, so the clash is visible everywhere.  | [Understanding Synchronization](https://docs.syncthing.net/users/syncing)        | Files and Sync: a conflict rule the workspace can show and resolve. No conflict rule is decided for Agent OS. |
| Folder sync states                        | Syncthing (core, GUI)                  | A folder shows one state: Up to Date, Scanning, Syncing, Waiting to Sync, Paused, Stopped, or Local Additions (receive-only). The folder view shows Global State, Local State and Out of Sync size. Good: the user can tell "all synced" from "still working" and "out of sync".                            | [An Intro to the GUI](https://docs.syncthing.net/intro/gui)                      | Files and Sync: a state vocabulary for device and file sync.                                                  |
| Receive-only folder and Revert            | Syncthing (core)                       | A receive-only folder accepts changes from other devices but keeps local edits apart. Local additions show a red Revert Local Changes button. Pressing it deletes added files and re-syncs the cluster version.                                                                                             | [Folder Types](https://docs.syncthing.net/users/foldertypes.html)                | Files and Sync: a read-only copy mode. Local and cloud roles are still open.                                  |
| Per-folder versioning location            | Syncthing (core)                       | Versioning is set per folder and per device. Old versions go to `.stversions` inside the shared folder by default. A custom path must be on the same partition, or moves can fail. Local edits are not archived; only changes received from other devices are.                                              | [File Versioning](https://docs.syncthing.net/users/versioning)                   | Files and Sync plus Storage: old copies take disk space. The Storage divide is open.                          |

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
