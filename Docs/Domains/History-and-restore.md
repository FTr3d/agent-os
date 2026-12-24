# History and Restore

_This doc describes the History and Restore domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-22._

## What it is

### Every change has a named version
Full file history works like Git: every change has a named version with a message, and people can branch and merge (D-58). Notes and files are real files in folders (D-13).

### Overlapping changes stop for a person
When two changes to the same file overlap, sync stops and a person picks a version; nothing is overwritten automatically (D-52). While people edit online, their edits merge in real time (D-105); D-52 governs offline and sync conflicts and branch merges (D-105).

### All apps work offline and sync when online
Every app works offline, and changes sync when online (D-59).

### Agents change workspace files
Agents in the cloud and local agents through the helper app change workspace files (D-35, D-42).

### Agents stay in scope and leave a record
Every workspace keeps an activity record of file changes and agent actions (D-66). Agents act inside their scope and ask outside it (D-23, D-46).

### Export covers everything as open files
Export covers everything as open files (D-57).

### History panel, restore and branches (Proposal)
**Proposal.** History is part of every workspace. Each save or sync creates a version of a file with a message: a person can write one, or Agent OS writes one such as "Edit `Pricing.md`" or "Agent: update pricing page" when an agent changes the file. A History panel shows the versions of a note, a folder or the workspace as a timeline, with who or what made the change, when, the message and a diff. A person can open any version, compare two versions, and restore one. Restoring adds a new version on top, so nothing is lost. A person can create a named branch to try a big change, switch between branches, and merge a branch back. When two branches change the same lines, the person picks which change to keep (like D-52).

## What it is not

- Not a simple undo stack. Versions are named, kept with a message, and can be branched and merged (D-58).
- Not silent overwriting. Conflicts and overlapping merges wait for a person (D-52).
- Not a separate backup product. Backups and Transfers is a **Later** part of [Import, export and migration](Import-export-and-migration.md) (D-81, D-165).
- Not only for people. Agent and workflow changes are versions too (D-66, D-58).

## How people work in it

### Workflows

#### Workflow: Undo a bad agent edit (Proposal)

- **Goal:** put `Pricing.md` back the way it was before an agent changed it.
- **Steps:** the agent edits `Pricing.md`; the change shows as a new version with who or what did it, the message and a diff (D-58, D-66); Maya opens History on the note and reads the diff; she picks the version before the change and clicks Restore; Agent OS writes the old content as a new version on top with the message "Restore to version from 10:20" (**Proposal**); the file on disk is back, and the agent's version stays in history (D-58).
- **What good looks like:** the old content is back, nothing is lost, and the restore is recorded (D-58, D-66).
- **Example:** Maya restores `Pricing.md` after an agent rewrites a price by mistake.

#### Workflow: Try a big rewrite on a branch (Proposal)

- **Goal:** rework the launch notes without touching the main files until ready.
- **Steps:** open History and click New branch, name it `pricing-rewrite` (D-58); edit notes or let a helper work on the branch; compare the branch with the main line, version by version (**Proposal**); when happy, merge the branch (D-58); if not, leave or delete the branch and the main files are unchanged.
- **What good looks like:** the main folder stays safe while the new work is on its own line (D-58).
- **Example:** Maya tries a new pricing page on a branch, runs checks with an agent, then merges it.

#### Workflow: Merge a teammate's branch (Proposal)

- **Goal:** bring Sam's branch into the shared folder.
- **Steps:** Sam works on `feedback-form` and asks Maya to merge (D-58); Maya opens the merge view and sees the changes; where both branches changed the same lines, Agent OS stops and asks which to keep (D-52); Maya picks, finishes the merge, and a merge version is recorded (D-58); the folder now has both sets of changes.
- **What good looks like:** changes that do not overlap merge on their own, and overlapping lines wait for a person (D-52, D-58).
- **Example:** Sam adds a section to `Launch plan.md`; Maya edits another part. Both changes merge; a conflicting price line waits for Maya to pick.

#### Workflow: Find what an agent changed last week (Proposal)

- **Goal:** see every file an agent touched on Tuesday.
- **Steps:** open History for the workspace or folder; filter by who or what (people, agents, workflows) and by date (**Proposal**); click a version to see the diff (D-58); the activity record shows the matching agent run and tool actions (D-66); restore any file from there (D-58).
- **What good looks like:** people can see and undo what agents did, inside a person's permissions (D-66, D-74).
- **Example:** Maya filters History by "agent: notes helper" and Tuesday; she sees three files and keeps two changes.

### Guides

#### Guide: Restore a note to an earlier version (Proposal)

1. Open the note and click History (D-58).
2. Read the version list: date, who or what, message (D-58).
3. Click a version to see it, and compare it with the current file (**Proposal**).
4. Click Restore (D-58).
5. Add a short message if you want (**Proposal**), and confirm.
6. Check the note. The restore is a new version on top; older versions stay (D-58).

## How agents work in it

### Agents record changes and save versions
Every agent file change is recorded in the activity record (D-66). Agent changes create a named version in history (D-58, **Proposal** for the version message format). **Proposal:** an agent saves a version with a clear message for each change, and can save a named version before a big edit.

### Agents branch, compare and merge (Proposal)
**Proposal:** an agent can work on a branch to try a change, compare it, and merge it back when it passes checks (D-58). Merges that overlap need a person (D-52).

### Agents read history and restore inside scope (Proposal)
**Proposal:** an agent can read history and explain what changed and why, and can restore a file inside its scope (D-23, D-58). Restoring outside scope needs approval (D-46).

### Agent history ideas
- **Idea:** one-click "undo this agent run" that restores every file the run changed (D-58, D-66).
- **Idea:** an agent that writes release notes from the versions since the last named version.

### Open agent history questions
- **Open:** whether agents can merge branches without a person, how approval covers restore, and which version tools agents get (D-45, D-46).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The History panel: version timeline, filter by person, agent, workflow or date, and a diff view.
- Restore creates a new version on top with a message; older versions stay.
- Version messages: written by a person, or written by Agent OS for an edit, agent change, workflow change or restore.
- Branches as named lines of work; merge with a simple pick for overlapping lines (D-52, D-58).
- A "Save version" button with a message for important points.
- Deleted files can be found in history and restored (**Proposal**).
- History covers workspace folders, and what happens with local and local folders is **Open**.

## What is research

The old History and Restore feature research describes version history in other tools. It is not a choice. Related old research: [Files and Sync](../../research/files-and-sync/feature-research.md).

## What is an idea

- Named milestones or releases across a workspace.
- History for app data too, such as views, forms and chats.
- Compare any two versions side by side.
- A branch per task or per agent run.
- Linking a branch to a task, so the task shows the work in progress.
- History for binary files such as images and recordings (D-68, D-76).

## Open questions

- Which files and folders history covers: cloud folders, local folders from other drives or computers, and Git repos (D-19, D-30, D-58).
- How history works with Git on a local repo: branches, pushes and merges.
- How long versions are kept, and how much space they use (D-58; plan storage limits D-61).
- Whether branches cover a folder or the whole workspace, and how people find and switch branches.
- How large binary files are versioned.
- How history works offline and when two offline copies sync (D-52, D-59).
- How live edits merge into versions and branches, and how they fit Git-like history (D-106, D-58, D-105).
- Who can view and restore history in a shared workspace, and how role scopes apply (D-37).
- How the history of agent and workflow changes links to the activity record (D-66).
- How history and export work together (D-57).

## Research

- [History and Restore feature research](../../research/history-and-restore/feature-research.md)
- [Files and Sync feature research](../../research/files-and-sync/feature-research.md)
