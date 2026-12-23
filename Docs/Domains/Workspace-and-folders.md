# Workspace and folders

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Includes Files and sync (merged 2026-12-23). Last mapped: 2026-12-23._

## What it is

**Decided.** A workspace is a place where a person or a group keeps notes and files and works with agents. A workspace belongs to one or more people, and a person can be in several workspaces. Solo and shared workspaces use the same model (D-14).

Every workspace has one **Agent OS cloud folder**; the web app reads and writes real files there. A person can add **connected folders**: outside cloud drives (for example Google Drive, Dropbox or GitHub) or own folders (a local folder on desktop, or a Git repo). Agent OS syncs them. Notes, files and events from all folders show together (D-19, D-30). Sharing and agent scopes can apply per folder (D-30).

**Decided.** Agent OS keeps content in two layers: notes and files are real files in folders; things that are not files (views, agent chats, comments, sharing rules, accounts) live in Agent OS data (D-13). When the same file changes in two places and the changes overlap, **the conflict stops and waits**: nothing is overwritten automatically, and a person picks a version (D-52). Every app works offline (desktop, mobile and web), including agents where possible; changes sync when online (D-59). Full file history works like Git: every change has a named version with a message, and people can branch and merge (D-58). Export covers everything as open files, with files-only and single-item choices (D-57). Attachments and images are copied into the workspace folder and linked from notes with standard Markdown links (D-68). Storage management is folded into this domain and Billing and Usage (D-81).

## What it is not

- Not one folder only. A workspace has a cloud folder plus optional connected folders (D-30).
- Not an account. A person can be in several workspaces (D-14).
- Not public by default. Everything is private unless someone chooses to share it (D-22).
- Not only a web store. Files stay real files (D-13).
- Not silent overwriting. Conflicts wait for a person (D-52).
- Not a separate Storage domain. Storage management is folded into this domain and Billing and Usage (D-81).

## How people work in it

### Workflow: Start a workspace for notes and code (Proposal)

- **Goal:** keep launch notes and a code repo in one place.
- **Steps:** (1) Create a workspace `Work`; its cloud folder is created (D-19). (2) Add a connected GitHub folder `pricing-site` (D-19, D-30). (3) Write notes in `Work`. (4) Both folders show together. (5) Invite Sam as an editor if needed (D-22). (6) Share only `notes/launch` with a contractor (D-22, D-30).
- **What good looks like:** one workspace, the right folders, and access set per folder or item.
- **Example:** Maya's `Work` holds `Launch plan.md` in the cloud folder and the pricing site in a GitHub folder. A workspace agent is scoped to `pricing-site` and `notes/launch`, not the rest (D-23, D-30).

### Workflow: Use a shared workspace with a team (Proposal)

- **Goal:** a team works on notes, tasks and agents together.
- **Steps:** an owner invites people with roles (D-22, D-27); custom roles can limit actions to folders and items (D-37); workspace agents get scopes (D-23, D-29). **Deferred:** default powers of each template (Q-50).
- **What good looks like:** everyone sees only what their role allows, and one person remains the owner.

### Workflow: Edit your notes in another app (Proposal)

- **Goal:** use Obsidian or VS Code on the same notes.
- **Steps:** the cloud folder syncs to a computer (desktop app); edit the note in Obsidian; fields at the top (front matter) show the same values (D-38); Agent OS sees the change and views update (D-36).
- **What good looks like:** the same Markdown file opens in both apps and stays in step.
- **Example:** Maya edits `Launch plan.md` in Obsidian and then checks the task board in Agent OS.

### Workflow: Recover when two changes touch the same file (Proposal)

- **Goal:** nothing is lost when two edits overlap.
- **Steps:** you edit `Launch plan.md` offline; an agent edits the same lines in the cloud; sync sees the overlap and stops (D-52); Agent OS shows both versions and asks a person to pick one.
- **What good looks like:** a clear screen shows both versions, and the person picks; work resumes.
- **Example (screen is Proposed):** a banner says "`Launch plan.md` changed in two places. Pick a version." **Open:** what the pick screen shows and whether non-overlapping changes merge on their own.

### Guide: Connect an outside folder (Proposal)

1. Open workspace settings → Folders.
2. Choose a source: Google Drive, Dropbox, GitHub, or a folder on your computer (local folders need the desktop app or the helper app, D-42).
3. Sign in or choose the folder.
4. Agent OS syncs the folder and shows its notes, files and events next to the cloud folder (D-19, D-30).
5. Set sharing and agent scopes for that folder (D-30).

### Guide: Open your cloud folder on a computer (Proposal)

1. Install the desktop app (D-42).
2. Sign in and let it sync your workspace folders.
3. Open the folder in any editor or IDE (D-13).
4. Changes sync back when you are online (D-19). Every app works offline, including agents where possible (D-59).

## How agents work in it

- Workspace agents get a role and a scope, often a folder (D-23). Personal agents act with their owner's access (D-23).
- Cloud agents work on cloud folders. Local agents work on local folders through the helper app (D-35, D-42).
- Agents act inside their tools and scope, with approvals outside it (D-23, D-45, D-46).
- Scopes and sharing can apply per folder (D-30). **Open:** how subfolders inherit access.
- An agent change and a person change can conflict; D-52 stops and waits for a person.

## What is decided

D-13, D-14, D-15, D-19, D-22, D-23, D-27, D-29, D-30, D-35, D-37, D-42, D-52, D-57, D-58, D-59, D-61, D-68, D-81. See [Decisions](../Decisions.md).

## What is proposed

- When a workspace has several folders, new notes and events go to a **default folder** chosen by the person. **Open** (not decided).
- Leaving a workspace, transferring ownership and deleting a workspace: clean steps still to confirm.
- Folder count and size limits come with plans (D-48); exact limits depend on the plan (D-61).
- The conflict screen and wording; whether clean, non-overlapping edits merge automatically (not set by D-52).
- A "sync now" button and a per-folder status display.

## What is research

The old workspace stub and the Files and Sync, Storage, Backups and Transfers, and History and Restore research files describe folders, repositories and routes in other tools. They are not choices.

## What is an idea

- Folder routes and recovery views from the old prototype.
- Backups and transfer tools.
- Workspace templates (for example "writing workspace", "company workspace") in a marketplace.

## Open questions

- Where new notes, tasks and events go when a workspace has several folders.
- How connected folders sync in detail (rate, conflicts across three copies, Git branches and pushes); how offline sync works on each app (D-59).
- What happens to a workspace when the last owner leaves; how to delete or archive it; folder count and size limits (D-61).
- File size and storage limits with plans; how long history versions are kept (D-58).
- Role default powers are deferred to a later roles session (Q-50).

## Research

- [Files and Sync feature research](../../research/files-and-sync/feature-research.md)
- [Old Workspace stub](https://github.com/FTr3d/agent-os/blob/3761893e6c5df5de5343b9f2370c3221b9cdae55/docs/Domains/Workspace/Workspace.md)
