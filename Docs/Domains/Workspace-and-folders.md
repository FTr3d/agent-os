# Workspace and folders

_This doc describes the Workspace and folders domain. Includes Files and sync, Capture and Onboarding (D-222). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### A workspace holds people and folders
A workspace is a place where a person or a group keeps notes and files and works with agents. A workspace belongs to one or more people, and a person can be in several workspaces. Solo and shared workspaces use the same model. (D-14)

### First run gives a ready workspace
First run is a guided start with a ready workspace: a new person picks what they mostly do (notes, writing, code, team), connects an agent or model or skips that step, and lands in a workspace with a welcome note, a sample task and a quick tour they can delete. (D-47) Ready-made agent helpers work out of the box (D-49). Guided importers exist for major tools: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more (D-56). Sign-in must be smooth and easy (D-24; see [Security, privacy and compliance](Security-privacy-and-compliance.md)).

### Last owner, archive and delete
A workspace always keeps at least one owner. Ownership transfer is a guided action. An owner can archive a workspace (read-only, can restore it) or delete it by typing the workspace name. Delete removes the cloud folder, app data (views, chats, comments, roles, activity record) and file history. Local folders stay on their own drive; Agent OS only disconnects them. (D-121)

### Cloud folder and local folders
Every workspace has one **Agent OS cloud folder**; the web app reads and writes real files there. A person can add **local folders**: outside cloud drives (for example Google Drive, Dropbox or GitHub) or own folders (a local folder on desktop, or a Git repo). Agent OS syncs them. Notes, files and events from all folders show together. (D-19, D-30) Sharing and agent scopes can apply per folder. (D-30)

### Default folder for new notes and events
Each workspace has a **default folder** set in settings, and each person can pick their own default folder for new notes and events. It starts at the cloud folder root. A person can also create a note directly in any folder they choose at that moment; **New note here** in a folder overrides the default for that action. Capture always writes to `inbox/` (D-72). Tasks follow the Tasks domain and are app records, not files. (D-119, D-132)

### Folder shares and scopes cover subfolders
A share or agent scope on a folder covers that folder and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise. The full rules belong to Permissions and sharing. (D-37, D-123)

### Files and app data
Agent OS keeps content in two layers: notes and files are real files in folders; things that are not files (views, agent chats, comments, sharing rules, accounts) live in Agent OS data. (D-13)

### Conflicts wait for a person
When the same file changes in two places and the changes overlap, **the conflict stops and waits**: nothing is overwritten automatically, and a person picks a version. Changes that touch different lines of the same text file merge on their own; a conflicting binary file stops and waits. (D-52, D-120)

### Every app works offline
Every app works offline (desktop, mobile and web), including agents where possible; changes sync when online. (D-59)

### Full file history
Full file history works like Git: every change has a named version with a message, and people can branch and merge. (D-58)

### Export
Export covers everything as open files, with files-only and single-item choices. (D-57)

### Attachments
Attachments and images are copied into the workspace folder and linked from notes with standard Markdown links; by default into an `attachments/` folder at the top of the folder that holds the note. (D-68, D-99)

### Storage management
Storage management belongs to this domain; plan limits are Open with Q-68 (D-81, D-256).

### Capture saves to the inbox
Capture includes all three ways: quick capture everywhere (desktop, mobile, a browser right-click or share sheet, and a global shortcut; text, a link or an image lands in `inbox/` as a note with a captured date); a full web clipper that saves a whole page or a selection as Markdown with templates and tags; and voice notes and document scans turned into notes. (D-72)

Captured notes are real files in the workspace folder, and fields live in front matter. Mobile adds quick capture. (D-13, D-38, D-54)

## What it is not

- Not one folder only. A workspace has a cloud folder plus optional local folders (D-30).
- Not an account. A person can be in several workspaces (D-14); accounts and sign-in live in Security, privacy and compliance (D-222).
- Not an empty workspace with no help (D-47).
- Not import-only. Import stays available (D-56).
- Not public by default. Everything is private unless someone chooses to share it (D-22).
- Not only a web store. Files stay real files (D-13).
- Not silent overwriting. Overlapping conflicts and binary conflicts wait for a person (D-52, D-120).
- Not a separate Storage domain. Storage management belongs to this domain (D-81, D-256).
- Not one input only. Quick capture, the web clipper, voice and scan are all included (D-72).
- Not a separate store for captures. Captured notes are real files in `inbox/` (D-72, D-13).
- Not locked to one device. Quick capture works on desktop, mobile and the browser (D-72).

## How people work in it

### Workflows

#### Workflow: Start a workspace for notes and code (Proposal)

- **Goal:** keep launch notes and a code repo in one place.
- **Steps:** (1) Create a workspace `Work`; its cloud folder is created (D-19). (2) Add a local GitHub folder `pricing-site` (D-19, D-30). (3) Write notes in `Work`. (4) Both folders show together. (5) Invite Sam as an editor if needed (D-22). (6) Share only `notes/launch` with a contractor (D-22, D-30).
- **What good looks like:** one workspace, the right folders, and access set per folder or item.
- **Example:** Maya's `Work` holds `Launch plan.md` in the cloud folder and the pricing site in a GitHub folder. A workspace agent is scoped to `pricing-site` and `notes/launch`, not the rest (D-23, D-30).

#### Workflow: Your first ten minutes (Proposal)

- **Goal:** a new person gets a useful workspace fast.
- **Steps:** sign in with Google, GitHub, Apple, Microsoft, email or another method (D-24); pick what you mostly do: notes, writing, code or team (D-47); connect an agent or model, or click Skip (D-47); land in `My workspace` with a welcome note, a sample task and a quick tour; delete the sample when ready (D-47); use a ready-made agent helper (D-49).
- **What good looks like:** the person writes or edits something real in the first few minutes and knows where agents live.
- **Example:** Maya picks "Notes and writing", clicks Skip on the agent step, reads the welcome note and completes the sample task.

#### Workflow: Bring a whole workspace from another tool (Proposal)

- **Goal:** move notes from Obsidian or Notion.
- **Steps:** pick the matching guided importer (Obsidian, Notion, Evernote, Apple Notes, Google Docs and more) (D-56); imported notes become real files in a folder (D-13); front matter fields come in as fields (D-38). Imports land in a dated folder by default, and the import report lists what came in (D-247, D-248).
- **What good looks like:** the person's notes and links work after import and stay real files.

#### Workflow: Use a shared workspace with a team (Proposal)

- **Goal:** a team works on notes, tasks and agents together.
- **Steps:** an owner invites people with roles (D-22, D-27); custom roles can limit actions to folders and items (D-37); workspace agents get scopes (D-23, D-29). **Open:** default powers of each template (Q-50).
- **What good looks like:** everyone sees only what their role allows, and one person remains the owner.

#### Workflow: Edit your notes in another app (Proposal)

- **Goal:** use Obsidian or VS Code on the same notes.
- **Steps:** the cloud folder syncs to a computer (desktop app); edit the note in Obsidian; fields at the top (front matter) show the same values (D-38); Agent OS sees the change and views update (D-36).
- **What good looks like:** the same Markdown file opens in both apps and stays in step.
- **Example:** Maya edits `Launch plan.md` in Obsidian and then checks the task board in Agent OS.

#### Workflow: Recover when two changes touch the same file (Proposal)

- **Goal:** nothing is lost when two edits overlap.
- **Steps:** you edit `Launch plan.md` offline; an agent edits the same lines in the cloud; sync sees the overlap and stops (D-52); Agent OS shows both versions and asks a person to pick one.
- **What good looks like:** a clear screen shows both versions, and the person picks; work resumes.
- **Example (screen is Proposed):** a banner says "`Launch plan.md` changed in two places. Pick a version." **Open:** what the pick screen shows and whether non-overlapping changes merge on their own.

#### Workflow: Capture a link on the phone (Proposal)

- **Goal:** save a recipe link without opening the laptop.
- **Steps:** share the link from the phone to Agent OS; Agent OS saves `inbox/2026-12-21-recipe.md` with the link and `captured: 2026-12-21` in front matter (D-72, D-38); then open it on the laptop and move it into `recipes/` (D-62 links work).
- **What good looks like:** capture takes seconds, and the note is a real file ready to sort.
- **Example:** Maya shares a link to a recipe. `inbox/2026-12-21-recipe.md` appears on her laptop.

#### Workflow: Clip a web page (Proposal)

- **Goal:** save an article with its main text and tags.
- **Steps:** open the web clipper in the browser (D-72); choose the whole page or a selection; the clipper saves it as Markdown in `inbox/` with a source link and front matter fields (D-38); add or keep tags such as `tags: [research]` (D-63).
- **What good looks like:** the article reads cleanly in Markdown and keeps its source link.
- **Example:** Maya clips a pricing article. `inbox/2026-12-21-pricing-article.md` holds the text, the source link and `tags: [research]`.

#### Workflow: Voice note and scan (Proposal)

- **Goal:** capture a spoken idea and a paper receipt.
- **Steps:** record a voice note; Agent OS turns speech into text in a note in `inbox/` (D-72); scan a receipt with the camera; Agent OS saves the image file in the workspace (D-68) and a note with the text.
- **What good looks like:** the text is searchable and the original file stays attached (D-68).
- **Example:** Maya records a two-minute idea. `inbox/2026-12-21-idea.md` holds the transcript. A scanned receipt saves `attachments/receipt.png`.

### Guides

#### Guide: Finish first-run setup (Proposal)

1. Sign in (D-24).
2. Pick what you mostly do (D-47).
3. Connect an agent or model, or skip (D-47).
4. Open the welcome note and try the sample task; delete them when done (D-47).
5. Import or connect a folder if you brought work with you (D-19, D-56).

#### Guide: Connect an outside folder (Proposal)

1. Open workspace settings → Folders.
2. Choose a source: Google Drive, Dropbox, GitHub, or a folder on your computer (local folders need the desktop app or the helper app, D-42).
3. Sign in or choose the folder.
4. Agent OS syncs the folder and shows its notes, files and events next to the cloud folder (D-19, D-30).
5. Set sharing and agent scopes for that folder (D-30).

#### Guide: Open your cloud folder on a computer (Proposal)

1. Install the desktop app (D-42).
2. Sign in and let it sync your workspace folders.
3. Open the folder in any editor or IDE (D-13).
4. Changes sync back when you are online (D-19). Every app works offline, including agents where possible (D-59).

#### Guide: Set up quick capture (Proposal)

1. Open the quick capture box or press the global shortcut on desktop (D-72).
2. Type a note, paste a link or drop an image.
3. Pick the target folder, or keep the default `inbox/` (D-72).
4. Capture. The note is a Markdown file with a `captured` field (D-38).

## How agents work in it

### Agents belong to a person or a workspace
A workspace agent gets a role and a scope, often a folder. Personal agents act with their owner's access. (D-15, D-23)

### Agent connection is part of first run
Connecting an agent or model is part of first run and can be skipped (D-47). Common connectors and model providers are one click (D-41); plugins add more (D-44).

### Helpers work out of the box
Ready-made agent helpers work out of the box (D-49). Workspace agents need scopes and roles set by an owner, admin or a custom role (D-23, D-29).

### Cloud and local agents
Cloud agents work on cloud folders. Local agents work on local folders through the helper app. (D-35, D-42)

### Agents act inside their scope
Agents act inside their tools and scope, with approvals outside it. (D-23, D-45, D-46)

### Folder scopes and subfolders
Scopes and sharing can apply per folder, and cover subfolders unless a narrower rule says otherwise. Full rules belong to Permissions and sharing. (D-30, D-123)

### Agent and person conflicts
An agent change and a person change can conflict; D-52 stops and waits for a person.

### Agents read and sort the inbox
Agents can read and sort `inbox/` notes inside their scope (D-23, D-45), for example adding tags (D-63) or moving a file into a folder.

### New files can start agent runs
A new file in `inbox/` can start a workflow or an agent run (D-51). Agent changes to captured notes are recorded in the activity record (D-66).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Folder count, file size and storage limits follow plans and NFR targets (D-48, D-61, D-124).
- The conflict screen and wording.
- A "sync now" button and a per-folder status display.
- The quick capture box design and the default global shortcut.
- The web clipper's reader view and template choices.
- Voice transcription provider and language support; scan quality settings.
- The choices on the "what do you mostly do" screen: notes, writing, code, team.
- Sample content: one welcome note, one sample task, one short tour.
- Import sits on the workspace home and at the end of first run.

## What is research

The old workspace stub and the Files and Sync, Storage, Backups and Transfers, and History and Restore research files describe folders, repositories and routes in other tools. They are not choices. The old Capture feature research describes other tools. It is not a choice. Old Onboarding and Lessons and Import and Migration research describe other tools; they are not choices either.

## What is an idea

- Folder routes and recovery views from the old prototype.
- Backups and transfer tools.
- Workspace templates (for example "writing workspace", "company workspace") in the sharing library.
- Capture by email: send a message to a workspace address and get a note.
- Automatic filing of `inbox/` notes by an agent.
- Team onboarding with roles and a sample workspace.
- Interactive lessons and checklists in the app.

## Open questions

- Sync mechanics for local folders and Git repos: rate, conflicts across three copies, branches and pushes belong to Stage 2 (D-122); offline sync details on each app (D-59).
- Folder count, file size and storage limits belong to NFR-07 and are Open with Q-68 (D-61, D-124).
- Exact history retention defaults and storage numbers belong to NFR-07 and are Open with Q-68 (D-238, D-124); workspaces set retention themselves.
- Role default powers are **Open** (Q-50).
- Exact details of the capture clipper, voice and scan screens; which transcription models are supported.
- Where the global shortcut works on each system; how scans store their images and text (D-68).
- How many captures a plan allows (D-61).
- Exact onboarding steps and words; what the tour shows; which importers to support beyond the base list (D-47, D-56, D-253).
- Team setup and invitations during onboarding; where the plan prompt appears (free plan D-48; plan limits D-61).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Files and Sync feature research](../../research/files-and-sync/feature-research.md)
- [Capture feature research](../../research/capture/feature-research.md)
- [Onboarding and Lessons feature research](../../research/onboarding-and-lessons/feature-research.md)
- [Import and Migration feature research](../../research/import-and-migration/feature-research.md)
- [Old Workspace stub](https://github.com/FTr3d/agent-os/blob/3761893e6c5df5de5343b9f2370c3221b9cdae55/docs/Domains/Workspace/Workspace.md)
