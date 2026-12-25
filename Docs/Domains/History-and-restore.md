# History and Restore

_This doc describes the History and Restore domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
History and restore owns versions (every change as a named version with a message, who and when), the History panel (timeline, diff, compare, restore), branches and merges, deleted file recovery, what history covers, retention and space, who can see and restore history, and how live edits become versions. It does not own the conflict stop-and-pick rule and offline sync (Workspace and folders), the activity record (Approvals and audit), export files (Import, export and migration), backups (Later in Import, export and migration), live collaboration itself (Editor), or file formats (their domains). (D-235)

### Every change has a named version
Full file history works like Git: every change has a named version with a message, and people can branch and merge (D-58). Notes and files are real files in folders (D-13).

### What history covers
History covers workspace cloud folders and synced local folders. For a local Git repo, its commits are the versions and its branches are the branches, and pushing, pulling and merges follow Git (D-243). Other local folders (Google Drive, Dropbox, plain folders) get Agent OS versions where Agent OS can keep them. Binary files keep versions too, shown as "binary file" with size instead of a text diff. History for app data such as views, comments and chats stays an **Idea** (the activity record covers actions, D-66). (D-236)

### Branches: scope and switching
A branch is a named line of work for the whole workspace. The main line is called `main` and cannot be deleted. A person can create, switch, merge and delete branches from the History view. The branch a person views is their own choice. Merging needs edit access on the changed files. Agent scopes stay by folder and do not change per branch. (D-237)

### Overlapping changes stop for a person
When two changes to the same file overlap, sync stops and a person picks a version; nothing is overwritten automatically (D-52). Changes that do not overlap merge on their own (D-120). While people edit online, their edits merge in real time (D-105); D-52 governs offline and sync conflicts and branch merges (D-105).

### How live edits become versions
While people edit together online, live changes merge in real time (D-105). A version is saved at natural points: when a person pauses editing, closes the note, makes a named save, on a sync, or when an agent finishes a change. It is not one version per keystroke. Every version names who or what made the change, and a named save makes a version at once. (D-239)

### History offline and on sync
Offline changes make versions on the local copy and sync together with the change. When two copies sync, changes that do not overlap merge on their own (D-120) and overlapping ones stop for a person (D-52). Each merge makes a version with a message. History works offline from the local copy (D-59). (D-242)

### Who can see and restore history
A person can see history for items they can open, checked when they open it. In diffs, fields they cannot see stay hidden per field rules (D-37). Restoring a file needs edit power on that file; restoring a whole folder needs edit power on that folder; merging a branch needs edit power on the changed files. A person cannot see versions of items outside their role scope (D-37). Agents follow the same checks inside scope (D-23, D-171). (D-240)

### Deleted files and the link to the activity record
A deleted file appears in the History view of its folder with who deleted it and when, and can be restored (D-58). Versions show the activity record entry that caused them when there is one, for agent and workflow changes (D-66). An item's History view links to its Activity view and back. (D-241)

### Retention and space
History keeps all versions by default. A workspace can set history retention in workspace settings: keep forever, or drop versions older than a chosen period while always keeping the latest. History storage counts toward plan storage (D-61); exact numbers stay Open with NFR-07 and Q-68 (D-124, D-256). Deleting a file keeps its history until retention removes it, so it can be restored. (D-238)

### Local Git repositories
In a local Git repo, commits are the versions, branches are the repo's own branches, and switching, pulling, pushing and merging are Git operations. Agent OS never rewrites history or force-pushes. When a Git merge conflicts, Agent OS shows the same pick view as for other conflicts (D-52) where it can, and otherwise the person resolves it in Git. (D-243)

### Agents change workspace files
Agents in the cloud and local agents through the helper app change workspace files (D-35, D-42). Agents stay in scope and every change is in the activity record (D-66, D-23, D-46).

### Export covers everything as open files
Export covers everything as open files (D-57). A full workspace export includes the version history of workspace folders as a Git bundle alongside the readable files, so people keep their history when they leave; content-only and single-item exports leave history out; for a local Git repo, history stays in the repo. (D-245)

### History panel, restore and branches (Proposal)
**Proposal.** History is part of every workspace. Each save or sync creates a version of a file with a message: a person can write one, or Agent OS writes one such as "Edit `Pricing.md`" or "Agent: update pricing page" when an agent changes the file. A History panel shows the versions of a note, a folder or the workspace as a timeline, with who or what made the change, when, the message and a diff. A person can open any version, compare two versions, and restore one. Restoring adds a new version on top, so nothing is lost. A person can create a named branch to try a big change, switch between branches, and merge a branch back. When two branches change the same lines, the person picks which change to keep (like D-52).

## What it is not

- Not a simple undo stack. Versions are named, kept with a message, and can be branched and merged (D-58).
- Not silent overwriting. Conflicts and overlapping merges wait for a person (D-52).
- Not a separate backup product. Backups and Transfers is a **Later** part of [Import, export and migration](Import-export-and-migration.md) (D-81, D-165).
- Not only for people. Agent and workflow changes are versions too (D-66, D-58).
- Not one version per keystroke (D-239).
- Not a rewrite of Git history. Agent OS never force-pushes (D-243).
- Not history for app data in the base product. Views, comments and chats history is an **Idea**; the activity record covers actions (D-236, D-66).

## How people work in it

### Workflows

#### Workflow: Undo a bad agent edit (Proposal)

- **Goal:** put `Pricing.md` back the way it was before an agent changed it.
- **Steps:** the agent edits `Pricing.md`; the change shows as a new version with who or what did it, the message and a diff (D-58, D-66); Maya opens History on the note and reads the diff; she picks the version before the change and clicks Restore; Agent OS writes the old content as a new version on top with the message "Restore to version from 10:20" (**Proposal**); the file on disk is back, and the agent's version stays in history (D-58).
- **What good looks like:** the old content is back, nothing is lost, and the restore is recorded (D-58, D-66).
- **Example:** Maya restores `Pricing.md` after an agent rewrites a price by mistake.

#### Workflow: Try a big rewrite on a branch (Proposal)

- **Goal:** rework the launch notes without touching the main files until ready.
- **Steps:** open History and click New branch, name it `pricing-rewrite` (D-58, D-237); the branch covers the whole workspace (D-237); edit notes or let a helper work on the branch; compare the branch with `main`, version by version (**Proposal**); when happy, merge the branch (D-58); if not, leave or delete the branch and the main files are unchanged.
- **What good looks like:** the main folder stays safe while the new work is on its own line (D-58).
- **Example:** Maya tries a new pricing page on a branch, runs checks with an agent, then merges it.

#### Workflow: Merge a teammate's branch (Proposal)

- **Goal:** bring Sam's branch into the shared folder.
- **Steps:** Sam works on `feedback-form` and asks Maya to merge (D-58); Maya opens the merge view and sees the changes; where both branches changed the same lines, Agent OS stops and asks which to keep (D-52); Maya picks, finishes the merge, and a merge version is recorded (D-58); the folder now has both sets of changes.
- **What good looks like:** changes that do not overlap merge on their own, and overlapping lines wait for a person (D-52, D-58, D-120).
- **Example:** Sam adds a section to `Launch plan.md`; Maya edits another part. Both changes merge; a conflicting price line waits for Maya to pick.

#### Workflow: Find what an agent changed last week (Proposal)

- **Goal:** see every file an agent touched on Tuesday.
- **Steps:** open History for the workspace or folder; filter by who or what (people, agents, workflows) and by date (**Proposal**); click a version to see the diff (D-58); follow the link to the matching activity record entry (D-66, D-241); restore any file from there (D-58).
- **What good looks like:** people can see and undo what agents did, inside a person's permissions (D-66, D-74, D-240).
- **Example:** Maya filters History by "agent: notes helper" and Tuesday; she sees three files and keeps two changes.

#### Workflow: Recover a deleted file (Proposal)

- **Goal:** bring back a note someone deleted by mistake.
- **Steps:** open History for the folder; the deleted file shows with who deleted it and when (D-241); open it and click Restore (D-58); it comes back as the latest version.
- **What good looks like:** deleted files are easy to find and restore until retention removes them (D-238, D-241).

### Guides

#### Guide: Restore a note to an earlier version (Proposal)

1. Open the note and click History (D-58).
2. Read the version list: date, who or what, message (D-58).
3. Click a version to see it, and compare it with the current file (**Proposal**).
4. Click Restore (D-58).
5. Add a short message if you want (**Proposal**), and confirm.
6. Check the note. The restore is a new version on top; older versions stay (D-58).

#### Guide: Set history retention (Proposal)

1. Open workspace settings → History (D-238).
2. Choose keep forever (default) or drop versions older than a chosen period; the latest version is always kept (D-238).
3. Confirm; removed versions cannot be restored after that.

## How agents work in it

### Agents record changes and save versions
Every agent file change is recorded in the activity record (D-66). Agent changes create a named version in history (D-58, **Proposal** for the version message format). **Proposal:** an agent saves a version with a clear message for each change, and can save a named version before a big edit.

### Agents read history and restore inside scope
Agents can read history and explain changes inside their scope. An agent can restore a file inside its scope without asking and needs approval outside it (D-23, D-46, D-215). (D-244)

### Agents branch, compare and merge
An agent can create a branch, work on it and propose a merge (D-58, D-237). Merging changes into files outside its scope needs approval (D-244). Merges that overlap need a person (D-52). Agents never force-push or rewrite history (D-243, D-244).

### Agent history ideas
- **Idea:** one-click "undo this agent run" that restores every file the run changed (D-58, D-66).
- **Idea:** an agent that writes release notes from the versions since the last named version.

### Agent version tool details are open
**Proposal:** the exact agent history tool names and parameters (D-45, D-171, D-244).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The History panel: version timeline, filter by person, agent, workflow or date, and a diff view.
- Restore creates a new version on top with a message; older versions stay.
- Version messages: written by a person, or written by Agent OS for an edit, agent change, workflow change or restore.
- Branches as named lines of work; merge with a simple pick for overlapping lines (D-52, D-58).
- A "Save version" button with a message for important points.
- Binary file previews in history (size instead of a text diff).
- Where Agent OS keeps versions for local folders that are not Git repos, and how much space they take (D-236).
- Exact wording of the retention screen and how removed versions are shown (D-238).
- Exact agent history tool names and parameters (D-244).

## What is research

The old History and Restore feature research describes version history in other tools. It is not a choice. Related old research: [Files and Sync](../../research/files-and-sync/feature-research.md).

## What is an idea

- Named milestones or releases across a workspace.
- History for app data too, such as views, forms and chats.
- Compare any two versions side by side.
- A branch per task or per agent run.
- Linking a branch to a task, so the task shows the work in progress.
- One-click "undo this agent run".
- An agent that writes release notes from versions.

## Open questions

- Where Agent OS keeps versions for local folders that are not Git repos, and how much space they use (**Proposal**, D-236).
- Exact storage numbers and retention defaults by plan (NFR-07, Q-68, D-238, D-124).
- Exact branch menus and labels (**Proposal**, D-237).
- Exact agent history tool names and parameters (**Proposal**, D-244).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [History and Restore feature research](../../research/history-and-restore/feature-research.md)
- [Files and Sync feature research](../../research/files-and-sync/feature-research.md)
