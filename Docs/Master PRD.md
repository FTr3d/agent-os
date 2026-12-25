# Master PRD

**Stage 1 product plan.** Product areas and quality targets are settled. Version 0.1 scope, build order and release success criteria are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440). See [Question log](Question%20log.md) and the [review process](Process.md).

## Who this is for

People who work with agents often copy context between a chat, a note, a task board and a calendar. A solo user or a team should be able to work on the same files with an agent, see what it changes and control what it can do. Someone new to agents can connect one without a terminal. A developer can inspect plans, commands and diffs in the same workspace (D-01, D-02, D-23, D-60).

## Release scope

- **Version 0.1.** A person starts a run with a personal built-in cloud agent or a connected external agent. The middle chat view shows the plan, actions, diffs, command output and approvals. The agent asks before going beyond its scope. The activity record shows its actions (D-82). The rest of the first release and its build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).
- **Before public launch.** Ship the Core capabilities below, including live collaboration. Core means required for launch, not necessarily for Version 0.1 (D-79, D-81, D-96). See the [launch criteria](Process.md#after-stage-8-public-launch).
- **Later.** Publishing, analytics, company administration, backups and transfers, public API access and the developer kit sit outside the base product; their listed items stay Ideas until a new owner decision (D-81, D-447). Billing is parked (D-256).
- **Outside tools.** Agent OS connects to browsers, instances and support tools rather than building them (D-81).

## How to judge success

**Proposal (deferred with release scope).** A person writes a note, links it to another note and renames the target. The link still works outside Agent OS. An agent can edit the same note within its scope. If it asks to change a restricted file, the file stays untouched until approval. The person can inspect the result in history and the activity record.

See the [editor workflows](#write-a-note-and-link-it) and [non-functional requirements](#non-functional-requirements) for examples and checks.

## Product areas

The [decision log](Decisions.md) records confirmed choices. In the domain descriptions, unmarked behaviour reflects those choices. Proposals, ideas and historical research are not commitments (D-06, D-07). The [glossary](../GLOSSARY.md) defines shared terms.

| Area | Review |
|---|---|
| [Workspace and folders](#workspace-and-folders) | [Question log](Question%20log.md#workspace-and-folders) |
| [Editor](#editor) | [Question log](Question%20log.md#editor) |
| [Tasks](#tasks) | [Question log](Question%20log.md#tasks) |
| [Calendar](#calendar) | [Question log](Question%20log.md#calendar) |
| [Views and databases](#views-and-databases) | [Question log](Question%20log.md#views-and-databases) |
| [App shell](#app-shell) | [Question log](Question%20log.md#app-shell) |
| [Agents](#agents) | [Question log](Question%20log.md#agents) |
| [Connections and plugins](#connections-and-plugins) | [Question log](Question%20log.md#connections-and-plugins) |
| [Search](#search) | [Question log](Question%20log.md#search) |
| [Comments and notifications](#comments-and-notifications) | [Question log](Question%20log.md#comments-and-notifications) |
| [Permissions and sharing](#permissions-and-sharing) | [Question log](Question%20log.md#permissions-and-sharing) |
| [Approvals and audit](#approvals-and-audit) | [Question log](Question%20log.md#approvals-and-audit) |
| [Security, privacy and compliance](#security-privacy-and-compliance) | [Question log](Question%20log.md#security-privacy-and-compliance) |
| [History and Restore](#history-and-restore) | [Question log](Question%20log.md#history-and-restore) |
| [Import, export and migration](#import-export-and-migration) | [Question log](Question%20log.md#import-export-and-migration) |
| [Canvas](#canvas) | [Question log](Question%20log.md#canvas) |
| [Outside tools](#outside-tools) | [Question log](Question%20log.md#outside-tools) |

## Workspace and folders

_Includes Files and sync, Capture and Onboarding (D-222). Last mapped: 2026-12-25._

### What it is

#### A workspace holds people and folders
A workspace is a place where a person or a group keeps notes and files and works with agents. A workspace belongs to one or more people, and a person can be in several workspaces. Solo and shared workspaces use the same model. (D-14)

#### First run gives a ready workspace
When creating a workspace, choose Notes, Writing, Code or Team. That choice sets the initial layout, welcome note, sample task and suggested helper. Every tool stays available. Connect an agent or model now or skip it (D-47, D-49, D-292).

| Starting layout | What appears first (D-297) |
|---|---|
| Notes | Recent notes and quick capture |
| Writing | Drafts and writing tools |
| Code | Files and agent chats |
| Team | Shared views and tasks |

The personal tour is a checklist on workspace home. It covers finding files, capturing a note, completing a task and trying an agent. Show only actions the person can perform. They can skip and reopen the checklist. Delete the welcome note and sample task individually (D-298, D-299).

**Check:** Choose Code and verify files and agent chats appear first. Delete the sample task and reopen the tour. The welcome note remains, the task stays deleted and the layout stays editable.

At the end of setup, import existing content, connect a folder or skip both. Both actions remain available on workspace home (D-293). New hosted workspaces start on Free. Settings shows usage, and an upgrade offer appears near a limit. Self-hosting stays free (D-296).

Team creators see their workspace before the optional invitation step. They choose a role for each invitee (D-208, D-294). Accepting an invitation opens that workspace directly with a skippable personal tour. Joining never requires a personal workspace or adds samples to shared folders (D-295).

#### Last owner, archive and delete
A workspace always keeps at least one owner. Ownership transfer is a guided action. An owner can archive a workspace (read-only, can restore it) or delete it by typing the workspace name. Delete removes access at once and permanently removes the cloud folder, app data (views, chats, comments, roles, activity record), file history and backups within 30 days; there is no self-serve restore during that window because archive is the recoverable option. Local folders stay on their own drive; Agent OS only disconnects them. (D-121, D-442)

#### Cloud folder and local folders
Every workspace has one **Agent OS cloud folder**; the web app reads and writes real files there. A person can add **local folders**: outside cloud drives (for example Google Drive, Dropbox or GitHub) or own folders (a local folder on desktop, or a Git repo). Agent OS syncs them. Notes, files and events from all folders show together. (D-19, D-30) Sharing and agent scopes can apply per folder. (D-30)

#### Default folder for new notes and events
Each workspace has a **default folder** set in settings, and each person can pick their own default folder for new notes and events. It starts at the cloud folder root. **New note here** overrides the default for that action. Quick capture has its own default, `inbox/` (D-119, D-284). Tasks are app records, not files (D-132).

#### Folder shares and scopes cover subfolders
A share or agent scope on a folder covers that folder and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise. The full rules belong to Permissions and sharing. (D-37, D-123)

#### Files and app data
Agent OS keeps content in two layers: notes and files are real files in folders; things that are not files (views, agent chats, comments, sharing rules, accounts) live in Agent OS data. (D-13)

#### Folder sync
Folders sync automatically. Each folder shows its own status and offers **Sync now** (D-300).

**Check:** Disconnect one folder while another syncs. Identify the affected folder by its status, reconnect and select **Sync now**. An overlapping edit must still wait for a person.

#### Conflicts wait for a person
When the same file changes in two places and the changes overlap, **the conflict stops and waits**: nothing is overwritten automatically, and a person picks a version. Changes that touch different lines of the same text file merge on their own; a conflicting binary file stops and waits. (D-52, D-120)

#### Every app works offline
Every app works offline (desktop, mobile and web), including agents where possible; changes sync when online. (D-59)

#### Full file history
Full file history works like Git: every change has a named version with a message, and people can branch and merge. (D-58)

#### Export
Export covers everything as open files, with files-only and single-item choices. (D-57)

#### Attachments
Attachments and images are copied into the workspace folder and linked from notes with standard Markdown links; by default into an `attachments/` folder at the top of the folder that holds the note. (D-68, D-99)

#### Storage management
Hosted plans do not count captures separately. Storage, file size and applicable processing limits still apply, including storage for original recordings and scans (D-287, D-301, D-433, D-434).

#### Capture a note
Quick capture accepts text, links and images. Open it with a configurable system-wide desktop shortcut where supported, a shortcut inside the web app, a mobile share action, or a browser context menu. The browser extension adds a browser-wide shortcut (D-72, D-290).

Quick captures, web clips, voice notes and scans all use the same folder picker. Each dated note goes to `inbox/` unless the person chooses another writable folder before saving (D-284, D-288).

Show the workspace, destination and who can see it before saving. Update the audience when the person switches workspace or folder. Outside the app, ask for a workspace on first use and show the remembered choice next time (D-285).

If saving fails, keep an unsent draft on the device and explain why. Retry after an outage. If access is denied, wait for the person to choose a destination. Never silently send the draft elsewhere (D-286).

The web clipper saves the whole page by default, even when text is highlighted. The person can choose just the selection instead. Both modes save Markdown with a source link, templates and tags (D-72, D-289).

Keep the original recording or scan attached to its note. Transcribe speech and recognise text on the device when possible. Ask before sending an original to a configured provider. If processing is unavailable or the person declines, keep the original and let them retry later (D-287, D-291).

Captured notes are real files in the workspace folder, and fields live in front matter. Mobile adds quick capture. (D-13, D-38, D-54)

### What it is not

- Not one folder only. A workspace has a cloud folder plus optional local folders (D-30).
- Not an account. A person can be in several workspaces (D-14); accounts and sign-in live in Security, privacy and compliance (D-222).
- Not an empty workspace with no help (D-47).
- Not import-only. Import stays available (D-56).
- Not public by default. Everything is private unless someone chooses to share it (D-22).
- Not only a web store. Files stay real files (D-13).
- Not silent overwriting. Overlapping conflicts and binary conflicts wait for a person (D-52, D-120).
- Not a separate Storage domain. Storage management belongs to this domain (D-81, D-256).
- Not one input only. Quick capture, the web clipper, voice and scan are all included (D-72).
- Saved captures are real note files in the chosen folder (D-13, D-284).
- Not locked to one device. Quick capture works on desktop, mobile and the browser (D-72).

### How people work in it

#### Workflows

##### Workflow: Start a workspace for notes and code

- **Goal:** keep launch notes and a code repo in one place.
- **Steps:** (1) Create a workspace `Work`; its cloud folder is created (D-19). (2) Add a local GitHub folder `pricing-site` (D-19, D-30). (3) Write notes in `Work`. (4) Both folders show together. (5) Invite Sam as an editor if needed (D-22). (6) Share only `notes/launch` with a contractor (D-22, D-30).
- **What good looks like:** one workspace, the right folders, and access set per folder or item.
- **Example:** Maya's `Work` holds `Launch plan.md` in the cloud folder and the pricing site in a GitHub folder. A workspace agent is scoped to `pricing-site` and `notes/launch`, not the rest (D-23, D-30).

##### Workflow: Your first ten minutes

- **Goal:** a new person gets a useful workspace fast.
- **Steps:** sign in with Google, GitHub, Apple, Microsoft, email or another method (D-24); pick what you mostly do: notes, writing, code or team (D-47); connect an agent or model, or click Skip (D-47); land in `My workspace` with a welcome note, a sample task and a quick tour; delete the sample when ready (D-47); use a ready-made agent helper (D-49).
- **What good looks like:** the person writes or edits something real in the first few minutes and knows where agents live.
- **Example:** Maya picks Writing, skips agent setup and completes the writing task. She can still open the coding tools and connect a folder from home.

##### Workflow: Join a team

- **Steps:** Maya reviews the new workspace, removes the sample task and invites Sam as a viewer. Sam creates an account, accepts the invitation and skips the tour.
- **Check:** Sam lands on the team home with viewer access. No personal setup or plan picker interrupts them. The shared content is identical before and after Sam joins (D-208, D-294, D-295, D-296).

##### Workflow: Bring a whole workspace from another tool

- **Goal:** move notes from Obsidian or Notion.
- **Steps:** pick the matching guided importer (Obsidian, Notion, Evernote, Apple Notes, Google Docs and more) (D-56); imported notes become real files in a folder (D-13); front matter fields come in as fields (D-38). Imports land in a dated folder by default, and the import report lists what came in (D-247, D-248).
- **What good looks like:** the person's notes and links work after import and stay real files.

##### Workflow: Use a shared workspace with a team

- **Goal:** a team works on notes, tasks and agents together.
- **Steps:** an owner invites people with roles (D-22, D-27); custom roles can limit actions to folders and items (D-37); workspace agents get scopes (D-23, D-29); any role starts from a template and can be edited (D-211, D-282); roles can stack (D-283).
- **What good looks like:** everyone sees only what their role allows, and one person remains the owner.

##### Workflow: Edit your notes in another app

- **Goal:** use Obsidian or VS Code on the same notes.
- **Steps:** the cloud folder syncs to a computer (desktop app); edit the note in Obsidian; fields at the top (front matter) show the same values (D-38); Agent OS sees the change and views update (D-36).
- **What good looks like:** the same Markdown file opens in both apps and stays in step.
- **Example:** Maya edits `Launch plan.md` in Obsidian and then checks the task board in Agent OS.

##### Workflow: Recover when two changes touch the same file

- **Goal:** nothing is lost when two edits overlap.
- **Steps:** you edit `Launch plan.md` offline; an agent edits the same lines in the cloud; sync sees the overlap and stops (D-52); Agent OS shows both versions and asks a person to pick one.
- **What good looks like:** a clear screen shows both versions, and the person picks; work resumes.
- **What good looks like (example):** a banner says "`Launch plan.md` changed in two places. Pick a version." Non-overlapping text changes merge on their own; conflicts show both versions and wait for a person (D-52, D-120). The exact pick screen is Stage 4.

##### Workflow: Capture a link on the phone

- **Goal:** save a recipe link without opening the laptop.
- **Steps:** share the link from the phone to Agent OS; Agent OS saves `inbox/2026-12-21-recipe.md` with the link and `captured: 2026-12-21` in front matter (D-72, D-38); then open it on the laptop and move it into `recipes/` (D-62 links work).
- **What good looks like:** capture takes seconds, and the note is a real file ready to sort.
- **Example:** Maya shares a link to a recipe. `inbox/2026-12-21-recipe.md` appears on her laptop.

##### Workflow: Clip a web page

- **Goal:** save an article with its main text and tags.
- **Steps:** open the clipper with the extension shortcut. Keep the whole page or switch to selection only. Pick a folder, add tags and save (D-38, D-63, D-288, D-289, D-290).
- **What good looks like:** highlight one paragraph and clip the page twice. The default clip includes text outside that paragraph. The selection-only clip contains just that paragraph. Both retain the source link and tags.
- **Example:** Maya clips a pricing article. `inbox/2026-12-21-pricing-article.md` holds the text, the source link and `tags: [research]`.

##### Workflow: Voice note and scan

- **Goal:** capture a spoken idea and a paper receipt.
- **Steps:** record an idea and save it to `inbox/`. Scan a receipt directly into `expenses/`. If local processing is unavailable, decline provider processing and retry later (D-288, D-291).
- **Offline check:** both notes open with their originals before processing. Declining a provider sends it no data. Retrying adds text to the existing notes.
- **What good looks like:** search finds the transcript and receipt text. Opening each note lets Maya play the original recording or view the original scan, even after successful conversion (D-68, D-287).
- **Example:** Maya records a two-minute idea. `inbox/2026-12-21-idea.md` holds the transcript. A scanned receipt saves `attachments/receipt.png`.

#### Guides

##### Guide: Finish first-run setup

1. Sign in (D-24).
2. Pick what you mostly do (D-47).
3. Connect an agent or model, or skip (D-47).
4. Open the welcome note and try the sample task. Delete either one separately when ready (D-299).
5. Import or connect a folder, or skip both and return to them from home (D-293).
6. For a team, review the workspace, then invite people with their roles or skip this step (D-294).

##### Guide: Connect an outside folder

1. Open workspace settings → Folders.
2. Choose a source: Google Drive, Dropbox, GitHub, or a folder on your computer (local folders need the desktop app or the helper app, D-42).
3. Sign in or choose the folder.
4. Agent OS syncs the folder and shows its notes, files and events next to the cloud folder (D-19, D-30).
5. Set sharing and agent scopes for that folder (D-30).

##### Guide: Open your cloud folder on a computer

1. Install the desktop app (D-42).
2. Sign in and let it sync your workspace folders.
3. Open the folder in any editor or IDE (D-13).
4. Changes sync back when you are online (D-19). Every app works offline, including agents where possible (D-59).

##### Guide: Save a quick capture

1. Open the quick capture box or press the global shortcut on desktop (D-72).
2. Type a note, paste a link or drop an image.
3. Check the workspace and who can see the destination. Switch workspaces or choose another folder if needed (D-284, D-285).
4. Save the Markdown note with its `captured` field (D-38).

**Check:** Save a receipt directly to `expenses/` while offline. After reconnecting, verify it appears there once and never in `inbox/`. Repeat with write access revoked before reconnecting. The receipt must remain a local draft with an explanation (D-286).

### How agents work in it

#### Agents belong to a person or a workspace
A workspace agent gets a role and a scope, often a folder. Personal agents act with their owner's access. (D-15, D-23)

#### Agent connection is part of first run
Connecting an agent or model is part of first run and can be skipped (D-47). Common connectors and model providers are one click (D-41); plugins add more (D-44).

#### Helpers work out of the box
Ready-made agent helpers work out of the box (D-49). Workspace agents need scopes and roles set by an owner, admin or a custom role (D-23, D-29).

#### Cloud and local agents
Cloud agents work on cloud folders. Local agents work on local folders through the helper app. (D-35, D-42)

#### Agents act inside their scope
Agents act inside their tools and scope, with approvals outside it. (D-23, D-45, D-46)

#### Folder scopes and subfolders
Scopes and sharing can apply per folder, and cover subfolders unless a narrower rule says otherwise. Full rules belong to Permissions and sharing. (D-30, D-123)

#### Agent and person conflicts
An agent change and a person change can conflict; D-52 stops and waits for a person.

#### Agents read and sort the inbox
Agents can read and sort `inbox/` notes inside their scope (D-23, D-45), for example adding tags (D-63) or moving a file into a folder.

#### New files can start agent runs
A new file in `inbox/` can start a workflow or an agent run (D-51). Agent changes to captured notes are recorded in the activity record (D-66).

### Details for later stages

- Folder count, file size and storage limits follow the settled plan and capacity limits: no hard folder count; 100,000 files per workspace; plan storage caps; attachments up to 500 MB and text thresholds in D-434 (D-48, D-61, D-433, D-434, D-435).
- Stage 3 will evaluate transcription and text recognition models and languages (D-291).
- Stage 4 covers onboarding wording, the conflict screen, capture layouts, clipper and scan controls, and default shortcut keys (D-302).

### What is research

The [old workspace stub](https://github.com/FTr3d/agent-os/blob/3761893e6c5df5de5343b9f2370c3221b9cdae55/docs/Domains/Workspace/Workspace.md) and earlier research cover folders, sync, storage, backups, history, capture, onboarding and imports in other tools.

### What is an idea

- Folder routes and recovery views from the old prototype.
- Backups and transfer tools.
- Workspace templates (for example "writing workspace", "company workspace") in the sharing library.
- Capture by email: send a message to a workspace address and get a note.
- Automatic filing of `inbox/` notes by an agent.
- Interactive lessons and checklists in the app.

[Open questions for Workspace and folders](Question%20log.md#workspace-and-folders) · [Back to product areas](#product-areas)

## Editor

_Includes Images. Last mapped: 2026-12-25._

People write Markdown notes and edit text or code files together in real time. Notes stay real files (D-91, D-96, D-101). See [Editor questions](Question%20log.md#editor).

### What it is

#### Notes are Markdown files in your folders
A note is one Markdown file in a workspace folder. The name of a note is its file name without `.md`. Markdown is the standard note format. The cloud folder or a local folder holds the file. Fields sit at the top of the note as front matter. (D-13, D-19, D-30, D-91, D-92, D-101)

A workspace belongs to one or more people. It has one cloud folder plus optional extra local folders. Notes, files and events from all folders show together, and sharing and agent scopes can apply per folder. (D-14, D-30)

#### One editor for every text file
Opening a note gives a rich editor that formats text but keeps plain Markdown. A source toggle shows the raw text. Opening any other text or code file gives a source editor with colors by file type, line numbers and find, and no rich formatting. (D-64, D-91, D-109)

Each file kind opens in the view that fits it:

| Kind of file | Where it opens |
|---|---|
| Markdown note | Rich editor, with source toggle (D-64) |
| Other text or code file | Source editor: raw text, colors, line numbers, find (D-109) |
| Calendar event (`.ics`) | Calendar event form (D-26); raw file in the source editor (D-109) |
| Image | Image viewer (D-76) |
| CSV | Source editor as text; a table grid is an **Idea** (D-109) |
| Other non-text file, or an unreadable file | File card with download or preview (D-109) |
| View-only access | Read-only editor (D-109) |
| Very large text file | Text up to 1 MB edits and indexes normally; 1–10 MB opens read-only with a warning; above 10 MB shows a file card with download (D-109, D-434) |

The source editor base covers raw text, colors, line numbers, find, undo and redo. Code help goes through a plugin, not the Editor base. (D-109, D-80)

Other domains own the rest: Views and databases own saved views, boards and tables; Tasks owns tasks and checkbox lines (D-132); Calendar owns `.ics` events; Workspace and folders owns capture into `inbox/` (D-72); Search owns the index, filters and ranking; Comments owns comments; History and Restore owns versions and branches; Import, export and migration owns conversion. (D-91)

#### Changing the title renames the file
The title at the top of a note is its file name. Changing the title renames the file, and links follow it. A `# Heading` in the body is only a heading and does not rename the file. (D-92, D-94, D-110)

#### New notes start ready to name
A new note starts as `Untitled.md` in the current folder, with the title ready to type over. Agent OS adds `.md`. Names that a file system refuses, such as `/`, `\`, `:` or `?`, are refused with a prompt for another name. A name clash in the same folder asks the person to rename one. (D-113, D-94)

A person can also create a note directly in any folder they choose at that moment. Without a chosen folder, a new note goes to the person's default folder; the workspace default starts at the cloud folder root. (D-119)

#### Fields work like page properties
Front matter stays in the note file as the only home for a note's fields. In the rich editor, fields show as a properties panel at the top of the note, like Notion page properties: one row per field, a value control that fits the field (a text box, a date picker, a status pill), plus **Add a property**. Changes update the front matter in the file. Raw front matter stays editable in the source toggle. (D-38, D-64, D-111)

Tags are a front matter field, for example `tags: [launch, pricing]`. Views and agents read them. (D-63)

If front matter is not valid YAML, the note still opens and edits as text. Agent OS does not rewrite it. A small warning shows on the note, and tasks, views and agents ignore its fields until someone fixes them. (D-114)

#### Edits save themselves
Edits save to the file after a short pause and when leaving the note. Ctrl+S saves at once. There is no separate draft and no Save prompt. Online edits merge live. Offline edits save to the local copy and sync when online; if two offline changes overlap, Agent OS stops and a person picks a version. Versions belong to History and Restore. (D-112, D-105, D-59, D-52, D-58)

#### Links and backlinks work both ways
Standard Markdown links and wiki links both work, and Agent OS updates both when a note is renamed or moved. New links lean toward a standard Markdown link. Links use relative paths and resolve across all workspace folders, cloud and local. (D-62, D-93)

A wiki link always keeps a path in the background and shows the note name in the text and editor. Standard Markdown links use relative paths with their own link text. (D-102)

The backlinks panel lists every note in the workspace that links to it, from any folder. Links in every text and code file count too, not only links in notes. A plain link to something outside the workspace is not tracked or updated. (D-93, D-115)

Two notes with the same name can live in different folders, but not in the same folder. Links get fixed and follow renames. When a target is deleted, the link text stays and the link shows as broken; a restore brings it back. (D-94, D-103)

#### Attachments and images live in the workspace
Images and files attached to a note are copied into the workspace folder and linked with a standard Markdown link, so any editor shows them and moving the workspace keeps them. By default they go to one `attachments/` folder at the top of the folder that holds the note; a person can set a standard folder or choose to save beside the note. (D-68, D-99)

Images show in notes and in a viewer with zoom and full screen. On insert, people can resize, crop and compress an image. Agents and plugins can generate or edit images, with results saved as files in the workspace. (D-76)

#### Images in captures and fields
Quick capture can save an image as a note in `inbox/` or another chosen folder. A file field in a database can hold an image. (D-72, D-284, D-39)

#### Image viewer and editor
Notes display PNG, JPEG, WebP, GIF and SVG inline. Other formats appear as file cards (D-307). Open an image to zoom, fit to screen, view at actual size, pan, go full screen or move between images in the note. The viewer shows the file name, size, dimensions and folder and lets people copy the path (D-303).

Resize, crop, rotate or compress an image when inserting it or later in the viewer. Compression runs only on request. Adjust quality and preview the file size before saving (D-304, D-306).

**Save** creates a new version of the same workspace file. Every reference shows the change. **Save as copy** creates a separate file and updates only the current reference. Original scans must remain available (D-287, D-305).

If an edit would lose animation or vector detail, offer to save a still PNG copy instead. Keep the original GIF or SVG untouched. **Check:** crop an animated GIF, accept the PNG copy and verify that the original still animates wherever else it appears (D-316).

#### Image names and previews
Pasted images use the note name and the next available number. Generated images use the requested name or a short descriptive name, with a number added if needed. Show thumbnails in the file tree, views and cards (D-313, D-314, D-315).

**Check:** paste two screenshots into `Launch plan.md` in an empty workspace. Verify `launch-plan-1.png` and `launch-plan-2.png` have distinct thumbnails. Generate two banners named `launch-banner.png` and verify both files survive under distinct names.

If other items reference the image, show a notice beside both save options. Do not identify restricted items or ask for another confirmation (D-308).

Offer optional alt text on insertion and let people change it later. Ask an agent for a suggestion only when the person requests it (D-310).

Synced images follow the same offline and history rules as other files. **Check:** open a synced image offline on each app, edit it and reconnect. If another device changed the same binary file, wait for a person to resolve the conflict. Verify the prior version remains available under the workspace retention policy (D-59, D-120, D-238).

#### Templates and core features
Core note features are backlinks, outline, split panes, note templates and file tree. The Search bar covers jump by name and content search, and shows note names first. (D-65, D-117)

Templates are plain files. People can set a template folder, or select any file as a template when they want to use one, and use it again whenever they want. A person picks a template from a note menu or command; placeholders like `{{title}}`, `{{date}}` and `{{time}}` are filled when the note is made, and unknown placeholders stay as written. Daily notes are not a built-in feature; people create daily notes themselves with Agent OS features. (D-69, D-97)

#### Live collaboration
Live collaboration belongs to the core product (D-81, D-90, D-96). People edit together in real time, with presence, cursors, selections, live view updates, and live agent presence and diffs while an agent works. (D-96)

Every shared item with an editor updates live: notes and other text/code files, comments, chats, boards and views (lists, tables, boards, calendars), tasks and events. One live model for all. (D-104)

While people are online, their edits merge in real time. Offline and sync conflicts and branch merges still stop and wait for a person to pick a version. (D-105, D-52)

An agent's live edits show like a person's, inside its scope and approvals. People who can open the item see the edits live and can open a live diff; changes go in the activity record. (D-107, D-66)

Presence follows access. Only people who can open the item see who is there. Each person can hide their own presence for all items or per item. Agents show presence like people. (D-108)

Live collaboration is available on all plans, with concurrent live editors covered by fair use (D-430, D-436). Whether it ships in Version 0.1 is deferred with release scope (Q-72, Q-436–Q-440; D-116).

### What it is not

- **Not closed:** not a closed database — notes stay files that any editor opens (D-13); not only notes — saved views, task rules, `.ics` events, comments and versions belong to their own domains (D-91).
- **Not one format or link kind:** not Markdown only — the editor also opens and edits other text and code files (D-91); not wiki links or Markdown links only — both work (D-62).
- **Not hidden data:** not a block editor that hides the Markdown — the file stays plain Markdown (D-64); not a separate copy of fields — front matter in the file is the only home for a note's fields, and the properties panel edits those lines (D-111).
- **Not other features:** not a daily-notes app — daily notes are not a built-in feature, and people make their own (D-69); not inline hashtags as tags — tags live in front matter (D-63); not a separate quick open — the Search bar (D-74) jumps to notes and files by name and searches content (D-117).
- **Not a code IDE:** the source editor has colors, line numbers and find; code help goes through plugins (D-109).
- **Not a full image studio:** layers, filters and a built-in generator panel are not the chosen base (Q-65 option B; D-76).
- **Not a closed image library:** images stay real files in the workspace folder (D-13, D-68); agents and plugins can make and change images as files (D-76).

### How people work in it

#### Workflows

##### Write a note and link it

_Status: **Decided**. Domain: Editor. Last mapped: 2026-12-25._

- **Goal:** write a launch note and connect it to pricing.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Click New note. `Untitled.md` starts with the title selected (D-113).
  2. Type `Launch plan`. The file becomes `Launch plan.md` (D-110).
  3. Type `# Launch plan` and format with the rich editor (D-64).
  4. Add `tags: [launch]` in the properties panel or raw front matter (D-111, D-63).
  5. Type `[Pricing]` and pick `Pricing.md`. Agent OS writes a standard Markdown link (D-62).
  6. Rename `Pricing.md` to `Prices.md`. The link updates (D-62, D-94).
- **What good looks like:** the note opens in Agent OS and VS Code; the link works in both; the tag shows in views (D-36).
- **Example:** Maya writes `Launch plan.md`, links `Pricing.md`, then renames it to `Prices.md`. The link in `Launch plan.md` now points to `Prices.md`.
- **Decisions:** D-36, D-62, D-63, D-64, D-94, D-110, D-111, D-113.

##### Start a note from a template

_Status: **Decided**. Domain: Editor. Last mapped: 2026-12-25._

- **Goal:** start a meeting note with the same fields every time.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Set a template folder or pick `templates/meeting.md` as a template (D-69).
  2. Pick the template from a note menu or command (D-97).
  3. Agent OS copies it into the target folder and fills placeholders like `{{title}}` and `{{date}}` (D-69, D-97).
  4. Fill fields in front matter (D-38).
  5. Open a second note beside it in a split pane (D-65).
- **What good looks like:** templates are plain files that any editor can change, and picking one takes a moment.
- **Example:** Maya picks `meeting.md` and gets `meetings/2026-12-23-sync.md` with `date` and `tags: [meeting]` at the top. `{{title}}` becomes `Sync` and `{{date}}` becomes `2026-12-23` (D-97).
- **Decisions:** D-38, D-65, D-69, D-97.

##### Add a screenshot to a note

_Status: **Decided**. Domain: Editor. Last mapped: 2026-12-25._

- **Goal:** attach a screenshot to a note so it shows in any editor.
- **Who:** any workspace member with edit access.
- **Steps:**
  1. Paste the image into `Launch plan.md`. By default Agent OS saves `attachments/launch-plan-1.png` at the top of the folder that holds the note and writes `![Screenshot](attachments/launch-plan-1.png)` (D-68, D-99).
  2. Resize, crop or compress it on insert if needed (D-76).
  3. Open the folder in VS Code to see the same image (D-68).
- **What good looks like:** the file stays in the workspace folder and moves with it.
- **Example:** Maya pastes a dashboard screenshot. It shows in Agent OS and in any Markdown editor.
- **Decisions:** D-68, D-76, D-99.

##### Workflow: Make a launch banner with an agent

- **Goal:** get a banner image for the launch note.
- **Steps:** ask the design or notes helper: "Make a 1200×630 banner with the launch title and save it next to `Launch plan.md`"; the agent uses an image model or plugin tool (D-76); the result is saved as a file, for example `attachments/launch-banner.png`; the agent links it in the note with a standard Markdown link (D-68); the run and tool actions go in the activity record (D-66).
- **What good looks like:** the image is a real file in the workspace, linked from the note, and the person can view and edit it like any image (D-68, D-76).
- **Example:** Maya asks for three banner options. The agent saves three files and adds them to the note in a small table.

##### Workflow: Use one image in several notes

- **Goal:** reuse a logo in a note, a view and a database row.
- **Steps:** keep `attachments/logo.png` once (D-68); link it from notes with standard Markdown; add it to an image field in a full database (D-39); edit it once and every note shows the new file.
- **Check:** Edit the logo. Verify the notice appears without naming a restricted note. Save once. Both notes and the database row show the update, and history contains the previous version. Then crop it in one note and choose **Save as copy**. Only that reference changes (D-305, D-308).
- **Example:** Sam updates `attachments/logo.png`; the notes that link it show the new logo.

#### Guides

##### Guide: Find and connect notes

1. Press the search shortcut or click the search bar and type part of a note name (D-74, D-117).
2. Open the note and check the backlinks panel to see notes that link to it (D-65, D-93).
3. Add a link to another note: type `[` and pick a note. Agent OS leans toward a standard Markdown link (D-62).
4. Add a tag in the properties panel or front matter, for example `tags: [launch]` (D-111, D-63).
5. Toggle source to see the raw Markdown (D-64).

##### Guide: Open a code file or a calendar event

1. Pick `pricing-site/app.py` in the file tree. The source editor opens with colors and line numbers (D-109).
2. Edit the text (D-109).
3. Pick `events/Dentist.ics` from the calendar or the file tree. The Calendar event form opens (D-26, D-109).
4. To fix the raw file, open it in the source editor (D-109).

##### Guide: Work on one note with another person

1. Share the workspace with a role, or share the note with a person or public link (D-22, D-27, D-28).
2. Edit the note. Edits save to the file on their own (D-112). People online edit together in real time and their edits merge (D-96, D-105). Changes sync between people and apps (D-19, D-59). If an offline copy syncs back and changes overlap, Agent OS stops and a person picks a version (D-52, D-105).
3. Use comments and notifications to talk about the change (D-33, D-43).
4. Open the note's history to see named versions, branch or merge (D-58).
5. Check the activity record to see who or what changed an item (D-66).

##### Guide: View and edit an image in a note

1. Click the image in a note to open the viewer (D-76).
2. Zoom, fit to screen or go full screen (D-76).
3. Choose Edit to resize, crop or rotate (D-304).
4. For a smaller file, select Compress, adjust quality and check the size preview (D-306).
5. Choose **Save** to update all references or **Save as copy** to change just this one (D-305).
6. Check the file opens in any editor or file viewer (D-68).

##### Guide: Add an image from the clipboard or phone

1. Copy a screenshot and paste it into a note, or drag a file into the note.
2. Agent OS saves it in `attachments/` or beside the note and writes the Markdown link (D-68).
3. On a phone, share an image to Agent OS quick capture. Keep `inbox/` or choose another folder, then save the dated note (D-72, D-284).
4. Move or rename the image from the file tree; Agent OS updates the links (D-62).

### How agents work in it

#### Agents edit the same files as people
Agents read and edit notes and any other text or code file as files, inside their scope and tools. Agent and user parity is a hard requirement: anything a person can do in the app, an agent can do through tools, inside its scope. Agent OS's own agents and connected outside agents use one Agent OS MCP server; the exact tools and MCP design are Stage 5 (D-171, D-446). (D-23, D-45, D-98, D-109)

#### Agents read fields, tags and links
Agents read front matter fields and tags and follow links. (D-38, D-63, D-62, D-93)

#### Agents use templates
Agents have a dedicated template tool, as part of the whole MCP and tool design. (D-97)

#### Agents edit live inside scope
Agents show live presence and live diffs while they work, like people. People who can open the item see the edits, inside the agent's scope and approvals. (D-107, D-98)

#### Agents record their changes
Agent changes to notes go in the workspace activity record. (D-66)

#### Agents generate and edit images as files
Agents use built-in tools to resize, crop, rotate and compress images. Generation and advanced editing use connected models or plugins. People can enable or remove tools per agent. Each call checks scope and permissions and goes in the activity record (D-171, D-309).

Save results as workspace files or versioned edits. Agent OS records generation only in the activity record. It adds no AI label to file details and no generation metadata to the image (D-76, D-305, D-311).

**Check:** paste a screenshot and leave alt text blank. No agent runs. Request a suggestion from an image-capable agent and edit the result. Disconnect the image generator and verify an authorised agent can still crop the screenshot using built-in tools (D-309, D-310).

- **Idea:** an agent that turns a whiteboard photo into notes and tasks, or takes screenshots of a built app and adds them to docs.

Two items from this domain belong elsewhere: how a public link shows a note, its front matter and comments is settled in Permissions and sharing (D-95, D-209); how live edits fit Git-like history and branches is settled in History and Restore (D-106, D-239).

### Details for later stages

- **Editing look:** how the rich editor handles tables, code blocks and images (D-100); properties panel look: field icons, value controls, field order and the **Add a property** menu (D-111).
- **Source editor look:** line number style, word wrap, the find bar, the file card and the Read only banner (D-109).
- **Panels and layout:** how the backlinks panel looks and where it sits (D-100); split pane layouts and how they are saved (D-55, D-100).

### What is research

Old Notes feature research describes other tools. It is not choices. The screenshot in the Editor section shows the freebuff PC editor; it is research, not a choice. Related old research: Files and Sync, Agents and Images. They describe other tools and are not choices. The old Images feature research describes image tools in other products. It is not a choice.

### What is an idea

- Graph view, canvas and spaced repetition.
- Note plugins.
- A table grid for CSV files (D-109).
- Code help in the Editor: autocomplete, error marks and jump-to-definition, through plugins (D-109, D-80).
- A built-in layers and filters editor.
- Background removal, upscale and style transfer as built-in tools.
- A gallery view over images in a folder or database (D-36).
- Annotations: arrows, boxes and text on a screenshot.
- A shared image library with tags and owners.
- OCR text search inside images (see [Search](#search)).
- Image comparison views for generated options.
- Image templates in the sharing library (see [Connections and plugins](#connections-and-plugins)).

[Open questions for Editor](Question%20log.md#editor) · [Back to product areas](#product-areas)

## Tasks

_Last mapped: 2026-12-25._

### What it is

#### A task is an app record with fields
A task is an app record with fields such as status and due date, plus a body for details. Creating a plain Markdown checkbox in a note automatically creates a task. Importing a note does the same for each plain checkbox. A checked box creates a completed task. Click the linked text to open the task (D-132, D-317).

#### Checklist steps inside a task
In a task body, a checkbox is a local checklist step. Promote a step to a linked task when it needs independent tracking (D-318).

**Check:** Add three steps to a task. Promote one and give it a due date. Only that step appears as a separate task on the board and calendar.

#### The task is the source of truth
The checkbox line, board and calendar read status from the task record. Copying a linked line into another note keeps its task ID. Check it in either note and both lines and the board show the same completed task (D-25, D-132, D-320).

Deleting a line removes only that reference. Even after the last link is removed, the task remains on the board (D-322).

Editing a note does not grant permission to change linked tasks. If a person cannot change the task, show a read-only checkbox with a short explanation. Do not offer an access request button (D-323).

**Check:** Give Sam edit access to the meeting note but only view access to a linked task. Sam can edit the minutes but cannot tick the task. Changing the checkbox in an outside editor must not bypass task permissions. Removing the line leaves the task intact.

#### The quick line links to the task
The task text in a quick line is a standard Markdown link to an Agent OS task address, for example `- [ ] [Call Sam](agent-os://tasks/<id>)`. The link opens the task in Agent OS. Other editors show the link text and the link does not open. Ticking the box in an outside editor changes the Markdown line, and Agent OS reads the line and updates the task. (D-133, D-25)

#### Fields and default status
Tasks carry fields such as `status: todo` and `due: 2026-12-22`, and field types include the full set. (D-39, D-132)

The default statuses are `todo`, `doing` and `done`. Workspaces can change intermediate statuses such as `doing`. The two endpoints are reserved. Checking always sets `done`; unchecking always sets `todo` (D-128, D-319).

#### Task view, comments and history
Each task opens in its own view in the app, where its fields and body are edited like a note. Comments live in Agent OS data, linked to the task. (D-132, D-33)

Task history follows the task record. File history, branches and merges (D-58) cover files, not task records. (D-132, D-58)

#### Rename, delete and export round trips
Task links point to the task record ID. Deleting a task leaves the link text in the note and the link shows as broken; a restore brings it back. Deleting the parent note does not delete its tasks. (D-132, D-103, D-129)

Export writes tasks as open Markdown notes with fields in front matter and as CSV, with task links in exported notes rewritten to the exported task file path. Import maps them back to the task address. An export imported into a fresh workspace gives back the same tasks with the same fields, values, comments and links. (D-132, D-133)

### What it is not

- Not a file. A task is an app record, not a Markdown note (D-132; D-20 superseded).
- Not a checkbox line with its own hidden copy. The task record is the source (D-25).
- Not a view. Boards and calendars show tasks; views store only rules (D-36).
- Not owned by Editor or history files. Task views and fields belong to this domain (D-126); file versions belong to History and Restore (D-58).

### How people work in it

#### Workflows

##### Workflow: Capture a task in a meeting note

- **Goal:** remember a follow-up without leaving the note.
- **Steps:** type `- [ ] Call Sam` in the note; Agent OS makes the task and links the line to it with a standard Markdown link (D-132, D-133); click the line to open the task view; add `due: 2026-12-22` and details (D-132); the board shows it (D-36); tick the line when done, and the task status changes too (D-25, D-128).
- **What good looks like:** one quick line, a full task behind it, and no second source of truth.
- **Example:** in `Launch plan.md`, `- [ ] Call Sam` opens the task "Call Sam". The due date shows on a calendar layout; the card sits in the board's `todo` column.

##### Workflow: Plan the week

- **Goal:** see what is open and due soon.
- **Steps:** save a view over tasks: filter `status` not `done`, sort by `due`, layout list or board by status (D-36); add a calendar layout of due dates.
- **What good looks like:** the open work and the due dates are in one place.

#### Guides

##### Guide: Create and finish a task

1. In any note, type `- [ ]` and the task text.
2. Click the text to open the task view.
3. Add details in the body; set `status` and `due`.
4. Tick the checkbox in either place (D-25).

### How agents work in it

#### Agents handle tasks like people
Inside their scope, agents do everything a person can do with tasks: write a quick line, create and edit a task, and tick or untick the line or the task. This follows agent and user parity. (D-131, D-25, D-98, D-23)

#### Agents use task tools
Agents reach tasks through Agent OS tools inside their scope, not as files. The exact tools are part of the MCP and tool design (Stage 5; D-171). Comments on tasks live in Agent OS data. (D-132, D-45, D-33)

### What is research

No dedicated task research file. In the old map, tasks were tied to Views and Calendar deadlines. See Views research and Calendar research. Not choices.

### What is an idea

- Recurring tasks (D-130).
- Task reminders (D-130).
- Task templates.
- Assigning a task to a person or to an agent.

[Open questions for Tasks](Question%20log.md#tasks) · [Back to product areas](#product-areas)

## Calendar

_Includes Meetings. Last mapped: 2026-12-25._

### What it is

#### Events are `.ics` files
Calendar events are `.ics` files in the workspace folder, one file per event (for example `events/Dentist.ics`). Each file holds time, repeat rule and reminder. The calendar gathers event files, and notes can link to events. (D-21, D-26)

#### Reminders live in the event file
Reminders live in each event's `.ics` file. Each event can have one or more reminders. The event form shows a list of reminders, each a time before the event (presets such as 10 minutes, 1 hour or 1 day, plus a custom value), and a person can add or remove as many as wanted. A workspace sets a default reminder for new events in settings. When a reminder is due, Agent OS sends it through the person's notification channels. (D-43, D-75, D-135)

Snooze an event reminder for 5, 10 or 30 minutes or a custom delay. Only that person's reminder for that occurrence changes (D-337). Task reminders stay **Idea** (D-130).

**Check:** Sam snoozes a weekly meeting reminder for ten minutes. Maya's reminder still arrives on time. Next week both get their usual reminders.

#### Compare calendars
Overlay selected calendars, each with a name, colour and visibility toggle. Use the mini month picker to jump between dates (D-336).

**Check:** Show a personal and a team calendar together, then hide the personal calendar. The team events remain visible and no sharing permissions change.

#### Repeat rules and time zones
A repeating event stores its repeat rule in the `.ics` file. Editing a repeating event asks: this event, this and following events, or all events. The choice is stored so outside calendars read it the same way. The exact `.ics` mechanics belong to Stage 2. (D-26, D-136)

Each timed event stores its own named time zone in the `.ics` file (for example `Europe/Berlin`). Agent OS shows events in the person's current time zone, and the event form shows the zone the event was set in. All-day events have a date and no time zone. Outside calendars read the same zone from the file. (D-137)

#### Outside calendars connect two ways
Outside calendars connect two ways (D-53):
- **Live `.ics` links by web address.** Add an outside calendar's secret `.ics` address to Agent OS to see it (usually read-only), and add your Agent OS calendar link to an outside calendar.
- **Two-way account sync** with Google, Apple and Microsoft accounts. Edits flow both ways, invitations work, and this gives the better experience.

Two-way account sync connects either for one person (their own account, seen only by them) or for a workspace. A workspace connection is added by an owner, admin or a custom role with the connection permission, and members with calendar access see it. When the same event changes in Agent OS and an outside calendar between syncs, Agent OS stops that event and asks a person which version to keep; nothing is overwritten silently. (D-138, D-29, D-52)

#### Invitations
Invitations go through the connected Google, Apple or Microsoft account. Agent OS itself sends no email invitations. To invite a workspace member, share the event file or its note by the normal sharing rules. (D-140, D-22, D-28)

#### Meeting sources
Agent OS does not join calls. People can upload files manually or connect Zoom, Google Meet or Microsoft Teams to bring in available recordings and transcripts (D-77, D-326). Accept pasted text, TXT, Markdown, WebVTT, SRT, DOCX and PDF. Preserve speaker names and timestamps when present (D-325).

If only a recording is available, try local transcription first. Ask before sending the recording to a connected provider. If the person declines or transcription is unavailable, keep the recording and allow a later retry (D-327).

Save meeting notes in `meetings/`, transcripts in `meetings/transcripts/` and recordings in `meetings/recordings/` by default. Link the available sources from the note. Summarising never deletes them. They count toward storage until deleted, subject to history retention (D-238, D-328, D-329).

**Check:** Import the same short transcript in each supported format. Check that the speaker and timestamp for a sample quote survive. Repeat with a recording only and local transcription unavailable. Decline remote processing, verify the recording remains, then retry. Open both source links after summarisation.

#### Meeting notes and attendees
Name each note by date and title, for example `meetings/2026-12-21-weekly.md`. The template includes `date`, `attendees`, `source` and `tags: [meeting]` in front matter. The body contains a summary, decisions, linked tasks, open questions and related links (D-330).

Link an attendee to a workspace member only when their email matches exactly one member. Keep guests and ambiguous matches as plain text. People can correct the matches. Matching never sends invitations (D-331).

Meeting notes use ordinary notes, tasks and templates: notes are real Markdown files with fields in front matter (D-13, D-38); meeting notes can use a note template (D-69); tasks are app records with fields, and a quick checkbox line in a note links to a task (D-132, D-133, D-25); all agent runs and file changes go in the activity record (D-66).

#### Meetings use calendar events
Link the note to its matching `.ics` event. The event shows a backlink to people with access to the note. Neither direction grants access (D-332). The ready-made **Meetings** view lists accessible notes by date and supports the usual search and filters (D-145, D-335).

**Check:** Import a meeting with two people named Alex, only one of whom has a matching email. Verify only that member is linked and nobody receives an invitation. A teammate with access to the event but not the note sees neither the backlink nor the note in Meetings.

### What it is not

- Not an app-only calendar. Events are files (D-21).
- Not limited to Agent OS. Outside calendars connect (D-53).
- Not only meetings. A calendar shows any event saved as `.ics`.
- Not a view or an invite server. Calendar layouts belong to Views and databases; Agent OS does not send its own email invitations (D-139, D-140).
- Not a call recorder or a meeting bot. Agent OS does not join calls (D-77).
- Not a separate database of meeting records. Meeting notes are files in the workspace (D-13).
- Not only a transcript dump. The agent writes notes, tasks and decisions with a summary (D-77).

### How people work in it

#### Workflows

##### Workflow: Add a repeating event and link a note

- **Goal:** track a repeating appointment and its notes.
- **Steps:** add "Dentist, 3pm, repeats every 6 months"; Agent OS writes `events/Dentist.ics` with the repeat rule and any reminders (D-26, D-75); editing one occurrence asks this event, this and following, or all events (D-136); the calendar shows it; link `Dentist notes.md` to the event (D-26).
- **What good looks like:** the event is a real `.ics` file and the note links to it.
- **Example:** rescheduling one occurrence leaves the series intact.

##### Workflow: Bring your Google or Apple calendar in

- **Goal:** one calendar view for everything.
- **Steps:** open Settings → Calendars; choose two-way account sync and sign in to Google, Apple or Microsoft (D-53); events sync both ways; invitations work through the connected account (D-140). For a simple read-only feed, add an outside calendar's secret `.ics` address instead; to publish yours, add the Agent OS calendar link in the outside calendar (D-53). If the same event changes in both places, Agent OS stops that event and asks which version to keep (D-138).
- **What good looks like:** edits show on both sides; duplicates do not appear.
- **Example:** a meeting moved in Google Calendar moves in Agent OS.

##### Workflow: Turn a call transcript into notes and tasks

- **Goal:** after a weekly call, get notes, decisions and tasks without typing them.
- **Steps:** the call tool delivers the transcript, for example through a plugin or connection to `meetings/transcripts/` (D-77, D-51, D-73); an explicitly enabled trigger starts the meeting helper on the new file (D-333), or a person drops the file into `meetings/transcripts/` and asks the helper; the agent reads the transcript and writes `meetings/2026-12-21-weekly.md` with a summary, decisions and action items; each action item becomes a task with fields such as `status`, `due` and `owner` (D-132, D-25); the agent links people, projects and earlier meetings with standard Markdown links; if the agent needs anything outside its scope, it asks (D-23, D-46).
- **What good looks like:** the meeting note is readable in any Markdown editor, the tasks show on the task board, and the run is in the activity record (D-13, D-66).
- **Example:** Maya drops `weekly-transcript.txt` into `meetings/transcripts/`. The meeting helper writes `meetings/2026-12-21-weekly.md` with a summary, two decisions and three tasks, and links `Launch plan.md`.

##### Workflow: Capture a recording and get notes from it

- **Goal:** keep the recording of a call and work from it.
- **Steps:** upload a recording or import it through a connection. Transcribe it locally or approve a connected provider. The agent uses the transcript to write the meeting note and tasks (D-77, D-326, D-327).
- **What good looks like:** the recording and transcript sit in the workspace folder and the note links them.
- **Example:** Sam shares the recording of a client call. The helper writes `meetings/2026-12-20-client.md` and links `recordings/client-call.m4a`.

##### Workflow: Keep a searchable history of meetings

- **Goal:** find what was decided in any meeting about pricing.
- **Steps:** meeting notes carry `date`, `attendees` and `tags: [meeting]` in front matter (D-38, D-63); the saved Meetings view lists notes by date (D-335); search finds words in notes and transcripts (D-74); a person opens the meeting note and follows links to the decisions and tasks.
- **What good looks like:** past meetings show in one view and in search results.
- **Example:** Maya searches "pricing"; the `Pricing review` meeting note and the task "Update pricing page" both show (D-74).

#### Guides

##### Guide: Plan a week with events and task deadlines

1. Save a calendar view over your event files and tasks with `due` dates (D-36). Tasks show as due items, not timed events; clicking one opens the task (D-139).
2. Add events as needed; each becomes a `.ics` file (D-26).
3. Open the view on your workspace home (D-17, D-36).
4. Connect outside calendars for a full picture (D-53).

##### Guide: Go from call to notes

1. Connect the call tool (for example through a connection or plugin) or save the transcript file by hand (D-77).
2. Check `meetings/transcripts/` for transcripts and `meetings/recordings/` for recordings (D-328).
3. Start the meeting helper manually. Once triggers are available, an explicitly enabled transcript trigger can start it instead (D-333).
4. Check the summary, decisions and tasks in the new meeting note (D-77).
5. Review the tasks. Fill in missing owners or due dates if known (D-339).
6. Find the note in the Meetings view or follow the backlink from its event (D-332, D-335).

### How agents work in it

#### Agents edit events
Agents create and edit `.ics` events, including repeat rules and reminders, like a person and inside their scope. The exact tools stay part of the MCP and tool design (Stage 5; D-171). Every change goes in the activity record. (D-141, D-23, D-45, D-66)

#### Triggers and plugins reach calendars
Triggers can start agent runs on an outside event through a plugin (D-51). Official and community plugins add outside calendar tools (D-44, D-50).

#### Event reminders reach people
Reminders in each event file are sent through the person's notification channels (D-43, D-75); a workspace can set a default reminder for new events (D-75, D-135).

#### Agents turn transcripts into notes
The helper needs permission to read the source and write to the destination. Its folder access starts with meeting folders only. An authorised run creates linked tasks for action items without a separate confirmation. Out-of-scope actions still require approval. Record the run and its changes in the activity record (D-66, D-333, D-334).

**Check:** Add a transcript with two action items. With triggers off, no run starts until requested. Run the helper with task creation allowed and verify two tasks appear on the board and in the note. With an enabled trigger and no task creation permission, verify the run waits for approval before creating tasks (D-172).

Create each action item even if the owner or due date is unclear. Leave only the uncertain fields blank (D-339). Skip an unchanged transcript on rerun. For a revised transcript, preview the changes, preserve manual edits and reuse existing linked tasks (D-338).

**Check:** Process "Follow up with finance" with no owner or deadline. Verify one task with both fields blank. Assign it manually and rerun the same transcript. Nothing changes. Correct the transcript to include a deadline. Verify the preview shows the new date, the assignment survives and the note still links to the same task.

### Details for later stages

- The meeting note layout: summary at the top, decisions, action items, notes by topic, transcript link.

### What is research

Calendar, Tasks and Views research files from the old map. Not choices. The old Meetings feature research describes call recording and transcription in other tools. It is not a choice. It records tools that join calls; the owner chose not to join calls (D-77).

### What is an idea

- Scheduling links and availability.
- A prep brief before the next call, built from earlier meeting notes, open tasks and the calendar event (D-36, D-74).
- Speaker labels, chapters and a searchable audio player; agent-written follow-up comments on the project notes.
- A built-in recorder or a meeting bot that joins calls (not chosen, D-77).
- Live notes during a call.
- A meeting dashboard with action item status and follow-ups.
- A one-click "next meeting prep" note.
- Meeting summaries shared by email or chat through a connection (D-73).
- Calendars shared as public pages.

[Open questions for Calendar](Question%20log.md#calendar) · [Back to product areas](#product-areas)

## Views and databases

_Includes Forms. Last mapped: 2026-12-25._

### What it is

#### Databases hold items with fields
A **database** is a group of items with fields. Both database kinds exist: databases built from notes with fields (files) and databases that live only in Agent OS data (D-31). It comes in two modes (D-32):
- **Files-only database.** Built only from notes with fields. Every row is a Markdown note with fields in front matter (D-38). Any editor or IDE shows and edits it.
- **Full database.** Can hold anything: notes, app rows, integration data, and any other record a person wants to find or store. A row can be a note file or app data, and each row shows which kind it is (D-40).

A files-only database can become a full database, and existing note rows stay notes. A full database can become files-only only when every row is a note with fields; otherwise Agent OS refuses and says why. Database settings (which folder, which fields) live in Agent OS data per workspace, not in the note files. (D-143)

Views and databases export as open files, and every change to a note row has a named version in history (D-57, D-58).

#### Views are saved sets of rules
A **view** is a saved set of rules: it picks sources (folders, tags, a database, tasks), filters, sort and a layout (list, table, board or calendar). It stores only the rules (D-36). Field types include text, number, date and time, checkbox, single and multiple choice, person, link to another item and file, plus formulas, rollups, two-way links and custom types (D-39). Tags are a front matter field on a note (D-63).

Filters have conditions that match each field type (for example equals or not equals for choice fields, contains for text, before or after for dates, empty or not empty), and conditions join with AND or OR groups. A view can sort by more than one field. Grouping works by a single-choice field, a person field, a checkbox or a date bucket (for example by month). Exact wording and the filter screen are Stage 4 (D-144).

Views follow the permissions of the items they show: a view can be placed on the home, in a folder or as a database tab, and people see only the rows they can open. Sharing a view with someone uses the folder or workspace role that holds it. Public views stay an **Idea**. (D-145)

#### Formulas and rollups
Custom field types use the same name, value and display rules as built-in types. Formulas and rollups recalculate when a row is read or changed. People and agents can read the result but cannot overwrite it directly (D-151).

Use the visual builder or type the same formula in the text editor. Both offer autocomplete and a live preview. Spreadsheet-style formulas refer to fields by name in brackets. They support arithmetic, comparisons, logic, dates, text, lists and blank checks (D-340, D-341, D-342).

A rollup summarises linked records. Choose count, distinct count, sum, average, minimum, maximum, earliest date, latest date, percentage checked or unique values. For other calculations, write a custom aggregation formula (D-343).

Custom rollups use the same formula language. They can filter linked records and combine multiple fields. For example, filter out cancelled orders, then divide the sum of price times quantity by the total quantity (D-345).

Numeric rollups ignore blanks but include zeros. Averaging `10, blank, 20` gives 15. Replacing the blank with zero changes the average to 10 (D-349).

An inaccessible input is different from a blank. If a person or agent lacks access to any required input, show **Restricted** instead of a partial result. Do not disclose hidden names, values or counts (D-346).

Renaming a field updates formula references automatically. Before deleting a referenced field, list the affected formulas and ask for confirmation. After deletion, keep their definitions and offer to repair the broken references (D-347, D-348).

**Check:** In the visual builder, set the outstanding amount to zero for a paid invoice and its full amount otherwise. Switch to text and verify `IF([Paid], 0, [Amount])`. Link two unpaid invoices worth 80 and 120 to a project. The outstanding total should show 200. Mark the first paid and verify the total changes to 120.

**Access check:** Restrict the second invoice. A teammate and an agent without access should both see **Restricted**, while an authorised reader still sees 120.

**Field change check:** Rename `Amount` to `Invoice amount`. Verify the formula now uses `[Invoice amount]` and the total stays 120. Cancel deletion and check that nothing changes. Then confirm deletion, repair the reference using a replacement field and verify the total recalculates.

**Error check:** Divide by zero in one field. That field should explain the error and suggest checking the divisor. Unrelated cells should remain readable and editable (D-344).

#### Forms collect answers into rows
A **form** is made from a full database or view: pick the fields and share a form link (like a public link, D-28). Answers become rows: notes or app data (D-40, D-78). The form itself is a view over a database, not a new store.

A form is a clean page that anyone with the link can open, inside or outside the workspace, with no access to the rest of the workspace, and no sign-in. The builder lets a person pick fields in order, set labels and help text, mark required fields, pick choice options from the field, write the message after sending, and show the workspace name and a short description. A form can be closed by turning the link off or by a close date; an old link then shows "This form is closed", and answers already sent stay. (D-146)

A person needs edit rights on the database or view to build or change a form, and share rights on it to share or close the link. In a database made from a view with both note rows and app rows, the builder must pick at build time where answers land: a note in a folder, or an app row. (D-147)

File fields stay inside the workspace. The builder excludes them from forms, and submissions cannot include uploads (D-350). The storage rule in D-351 applies only if a later release adds uploads.

Builders can test the form as a visitor. Preview submissions run validation and show the confirmation message without saving answers or starting automations (D-352). Live forms apply rate limits and ask for verification only on suspicious submissions. After success, show the builder's message and optional public link without redirecting (D-353, D-354).

**Check:** Preview a form with a required field and a workflow trigger. Submit it empty, then with a valid answer. Verify the error and confirmation appear, the answer count stays unchanged and no workflow runs. Submit the live form once as a signed-out visitor. Verify one answer and one trigger, with no access to the database.

People outside the workspace cannot edit or delete their answer after sending; they add a new form entry if needed. Inside the workspace, the answer is a row, so editing and deleting follow the database's roles and permissions (D-37); an editor can also delete the row. (D-149)

A public link can allow view, comment or edit, the sharer picks the level, and the link can be turned off (D-28). Nothing is public unless someone chooses it (D-22). Custom roles can limit actions, folders and fields (D-37). Notifications reach people in four channels (D-43). A new form answer is a trigger that can start an agent run or workflow, inside the normal scope and approvals (D-51, D-148).

### What it is not

- Not a copy of the items. A view shows items; it does not own them (D-36).
- Not only for notes. A view can read both database modes (D-32, D-40).
- Not a file format. Views are app data (D-13).
- Not a separate place where answers live. Answers are rows in the database or view the form came from (D-78).
- Not outside tools only. Forms are part of Agent OS (D-78).
- Not a way into the workspace. A form link lets a person fill in the form, not browse other files (D-22, D-28, D-146).
- Not public by default. A form is shared only when someone shares the link, and the link can be turned off (D-22, D-28).

### How people work in it

#### Workflows

##### Workflow: Track projects in a files-only database

- **Goal:** see project notes as a table and a board.
- **Steps:** create a files-only database `Projects` (D-32); each row is a note in `projects/` with fields like `status` and `due` at the top (D-38, D-39); open the table view and a board view grouped by `status` (D-36). Editing the field on the board edits the note file.
- **What good looks like:** notes stay editable in any editor, and views stay in step.
- **Example:** `Launch.md` has `status: doing` and `due: 2026-12-22`. Moving its card to `done` changes the field in the file.

##### Workflow: Bring outside data into a full database

- **Goal:** see project notes and task tracker items in one board.
- **Steps:** create a full database; add note rows from `projects/`; add data rows from an integration; a note row opens its file and a data row opens the app record (D-40). Data rows from integrations arrive through connections and plugins (D-180; see [Connections and plugins](#connections-and-plugins)).
- **What good looks like:** notes stay files, and app data joins them as rows.
- **Example:** the `Projects` board shows notes from the folder and rows from a tracker integration.

##### Workflow: Collect requests from outside the workspace

- **Goal:** let people outside the team send requests into one place.
- **Steps:** create the `Requests` full database with fields `name`, `type`, `details` and `status` (D-32, D-39); open Form builder and pick fields `name`, `type` and `details` (D-78); mark `name` and `details` as required and write a short help line for `type` (D-146); share the form link (D-28); Sam opens the link, fills it in and sends; a new row appears in `Requests` (D-78); Maya gets a notification (D-43) and sees the row on the board by `status` (D-36).
- **What good looks like:** answers go straight into the database, the link can be turned off at any time, and the board shows the new row at once (D-28, D-36, D-78).
- **Example:** Maya makes a "Request" form from `Requests`. Sam fills it in; a new row appears in `Requests`.

##### Workflow: Collect answers as notes in a folder

- **Goal:** keep each answer as a Markdown file anyone can edit in any editor.
- **Steps:** make a full database `Feedback` whose rows are notes in `feedback/` with front matter fields `topic`, `rating` and `notes` (D-38, D-40); build a form from it, pick those fields and pick a note in `feedback/` as the answer row (D-78, D-147); share the link (D-28); an answer becomes `feedback/2026-12-22-<name>.md` with the field values at the top (D-13, D-38, D-40); agents can read and edit the note file like any note (D-150).
- **What good looks like:** the answer is a real file, and the database view lists it with the other rows (D-13, D-36, D-40).
- **Example:** a reader sends feedback on the launch; `feedback/2026-12-22-reader.md` appears with `topic: launch` and `rating: 5`.

##### Workflow: Close a form when enough answers arrive

- **Goal:** stop taking answers after the deadline.
- **Steps:** open the form settings; turn the link off or set a close date (D-146); a person who opens the old link sees a short "This form is closed" message (D-146); the rows already collected stay in the database (D-78).
- **What good looks like:** no new rows arrive after close, and old answers are kept.
- **Example:** Maya closes the launch feedback form on Friday; the 14 rows stay in `Feedback`.

#### Guides

##### Guide: Save a view and put it on the home page

1. Open the items you want: a folder, a database or tasks.
2. Set filters and sort, then pick a layout: list, table, board or calendar (D-36, D-144).
3. Save the view with a name (for example "Launch work").
4. Place it on the workspace home, in a folder, or as a tab in a database (D-36, D-17, D-145).

##### Guide: Build and share a form

1. Open the full database or view you want answers in (D-32, D-36).
2. Click New form (D-78).
3. Pick the fields to show, in order. Add labels and help text, and mark required fields (D-146).
4. Write a confirmation message and optionally include a public link (D-353).
5. Preview the form as a visitor and submit a test answer (D-352).
6. Share the form link at the level you choose, or copy the link (D-28, D-147).
7. Check the first answer in the database and on a view (D-36, D-78).

##### Guide: Fill in a form

1. Open the form link (D-28).
2. Fill in the fields. Required fields show a clear mark (D-146).
3. Send the form.
4. Read the confirmation and follow the optional link if useful (D-353).
5. If you have permission to view the answer row, find it in the database (D-145, D-149).

### How agents work in it

#### Agents read and edit rows
Agents use the same views, rows and fields as people through Agent OS tools, inside their scope. Custom roles and per-field rules apply to agents the same as to people (D-37, D-98). A person can put a view in an agent's context. The exact tools are Stage 5 in the MCP design (D-171, D-446). (D-150, D-23, D-45)

#### Agents and forms
An agent can draft a form from a database's fields: pick likely fields, write labels, help text and a thank-you message, and read, summarise and turn answers into tasks inside its scope. A person checks and shares the form. (D-150, D-78, D-132)

#### Agents stay in scope and leave a record
Agent runs and file changes go in the activity record (D-66); agent actions stay inside scope, with approvals outside it (D-23, D-46).

#### Agent ideas
- **Idea:** a form built from a chat description by an agent, ready for a person to share.
- **Idea:** an agent that answers simple questions from earlier form answers, inside permissions.

### Details for later stages

- Board columns group by a single-choice field; calendar layout uses date fields; default layouts are list and table.
- Rows from integrations arrive through [Connections and plugins](#connections-and-plugins).
- The exact filter wording and filter screen (D-144).
- The form builder screen and the form page layout.

### What is research

Old views, forms and databases research describes boards, tables and databases in other tools. It is not a choice.

### What is an idea

- Gallery, timeline and map layouts.
- Public views.
- View templates in the sharing library.
- Prefilled answers through link parameters.
- Conditional fields and multiple pages.
- Answer limits and a "form is full" message.
- Form templates in the sharing library (see [Connections and plugins](#connections-and-plugins)).
- Embedded forms in public pages (see [Permissions and sharing](#permissions-and-sharing); Publishing is a **Later** part, D-81).
- A public answers page or a shared results view.
- Payment fields stay parked with Billing (D-256, Q-68).
- Duplicate-answer checks and "send me a copy" by email.

[Open questions for Views and databases](Question%20log.md#views-and-databases) · [Back to product areas](#product-areas)

## App shell

_Includes Customisation. Last mapped: 2026-12-25._

### What it is

#### Workspace home is the first screen
Workspace home shows today's calendar, recent notes and files, saved views and open agent chats. The onboarding choice sets the initial layout. People can change their own layout, open any tool, import content or connect a folder from home (D-17, D-155, D-292, D-293).

#### Deep customisation is part of the base product
Themes, colours, fonts, icons, keyboard shortcuts, a layout editor and custom CSS (D-55). Custom CSS belongs to one person, changes how their own app looks, and does not run scripts or reach other people's data. Themes and layouts that people share are plugins and follow the plugin rules and review (D-44, D-50, D-80, D-159).

#### One account across workspaces and apps
A person can belong to several workspaces (D-14). Every app works offline (D-59). Desktop and mobile apps have full parity with the web app, plus platform extras (D-54).

#### Where settings live
Settings are Agent OS app data (D-155, D-13). Appearance (theme, colours, fonts, icons, custom CSS) and keyboard shortcuts belong to the person across all their workspaces. The home layout, saved layouts and open tabs belong to the person per workspace. Device-level choices (for example a local folder path) belong to the device. A workspace default theme stays an **Idea**.

#### Notifications and agent chats
Notifications reach people in four channels, including in the app (D-43). Agent chats come in three depths people choose (D-60); the built-in cloud agent uses the middle chat depth (D-82). An agent chat can sit in the right panel, a tab or its own screen, and stays open while a person moves between notes and views; on a phone it opens as a sheet or full screen. The shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests. (D-162)

#### Notes, views, search and shell pieces
Core note features include split panes and the file tree (D-65, D-117). Saved views sit in the shell (D-36). Search runs from one bar (D-74). Plugins can add panels, tabs, views, commands, status items, context menu actions and toolbar buttons. They cannot change the core layout or other plugins. Before installation, a person approves the declared interface locations and permissions (D-80, D-160, D-369).

#### The app shell frame
The app shell is the frame every screen sits in (D-154). It holds:
- A **top bar** with the workspace switcher, the search bar (D-74), quick capture and the notification inbox (D-43, D-203).
- A **left sidebar** with the main tools (home, notes and files, tasks, calendar, views, chats, settings) and the file tree (D-65).
- **Tabs** for open notes, views, chats and settings, plus **split panes** so two things sit side by side (D-65, D-156).
- A **right panel** for an agent chat, comments, details or history.
- **Menus, dialogs and a command bar** for actions from the keyboard (D-157).
- A **status strip** that shows sync state, offline state and running agent runs (D-158).
- A **phone layout** with bottom tabs and full-screen sheets (D-156).

On web and desktop, tabs stay open after reload. People can split the screen into as many panes as fit at a usable minimum size. Drag a tab to reorder it, move it between panes or create a split at an edge. Each action also has a keyboard command (D-156, D-355, D-356).

Switching named layouts restores pane positions, sizes and panels while keeping the current tabs open. People can reset to the default layout. If a window becomes too small, combine panes into tabs temporarily and restore the arrangement when space returns. Phones show one screen at a time, with bottom tabs and sheets instead of split panes (D-156, D-357, D-358).

**Check:** Save a two-pane layout with a note and a chat. Close the note and open a different one. Switch layouts and back. The new note and chat stay open and the old note stays closed. Narrow the window until both items share one pane, then widen it. Verify the split returns. Repeat the tab moves with the keyboard alone.

One command bar, opened from the keyboard, holds app actions (for example new note, new event, switch layout, toggle theme, start agent chat) and commands from plugins. Opening items by name and content search stay in the search bar. Each action shows its keyboard shortcut. (D-157, D-74, D-117)

Empty, loading, error, offline and no-permission states exist for each screen. Panel sizes, tab behaviour details, animations and screen structure stay builder freedom inside these limits. (D-154)

#### Offline, sync and accessibility
The shell stays fully usable offline from the local copy (home, notes, views, chats where possible). The status strip shows offline state, sync in progress, and pending changes. Conflicted items show a clear marker, and the conflict screen opens from the status strip or the item. Nothing is lost or overwritten while offline. (D-158, D-59, D-52)

Base quality for every screen: full keyboard reach, a clear focus order, screen reader labels, readable contrast, and respect for the system "reduce motion" setting. A fully keyboard-driven mode and compact density modes stay **Idea**. Exact details (for example key bindings) are Stage 4 (D-163).

### What it is not

- Not one fixed layout. The layout editor and custom CSS are part of it (D-55, D-154).
- Not only the home page. The home page sits inside the shell (D-17).
- Not a domain of stored content. The shell shows notes, views, chats and app data; it does not own them (D-13).
- Not desktop only. Web, desktop and mobile share the same shell with platform extras (D-54, D-59).
- Not a screen agents control. Agents act on content, not on a person's screen, layout, theme or shortcuts (D-161).

### How people work in it

#### Workflows

##### Workflow: Start the day from the workspace home

- **Goal:** see what matters today and get into work in one click.
- **Steps:** open Agent OS and land on the workspace home (D-17); look at today's calendar, recent notes and files, saved views and open agent chats; click a recent note or a saved board; or press the search shortcut and type a name (D-74).
- **What good looks like:** the home shows live content, opens every tool, and a person can change what it shows (D-17).
- **Example:** Maya opens her browser, sees the "Launch" board, a note from yesterday and her open chat with the notes helper, and clicks the chat to continue.

##### Workflow: Keep working across panes and tabs

- **Goal:** see a note and its task board at the same time.
- **Steps:** open `Launch plan.md`; split the pane and open the "Launch work" board on the other side (D-65, D-156); keep an agent chat in the right panel (D-60, D-82, D-162); switch tabs between projects; the layout stays as you left it (D-55, D-156).
- **What good looks like:** no lost place when moving between notes, views and chats.
- **Example:** Maya edits the launch note on the left, sees the task card change on the right, and asks the agent in the side panel to update the pricing section.

##### Workflow: Catch up on a phone

- **Goal:** do a quick check and a small edit from a phone.
- **Steps:** open the mobile app with the same account and workspace (D-14, D-54); the shell shows bottom tabs and opens one screen at a time, with right-panel content in a sheet (D-156); read a note, approve an agent request or leave a comment; capture a quick note that lands in `inbox/` (D-72).
- **What good looks like:** the phone shows the same workspace and data, with a layout that fits a small screen (D-54).
- **Example:** Sam gets a push notice for an approval, opens the app, reads the diff and approves it.

##### Workflow: Make Agent OS feel like yours

- **Goal:** a workspace that looks and works the way a person likes.
- **Steps:** open Settings → Appearance; pick a theme, colours, fonts and icons (D-55, D-159); change keyboard shortcuts (D-55); open the layout editor and arrange panels and the home page with views, notes and chats (D-17, D-36, D-55); add custom CSS if wanted (D-55, D-159). Appearance and shortcuts follow the person across workspaces; the home layout and tabs belong to each workspace (D-155).
- **What good looks like:** changes apply at once and stay after reload.
- **Example:** Maya picks a dark theme, sets a shortcut for quick capture and puts her "Launch work" board on the home page of `Work`. Her `Personal` home keeps its own layout.

#### Guides

##### Guide: Find your way around Agent OS

1. Pick the workspace from the workspace switcher at the top (D-14).
2. Use the left sidebar to open home, notes and files, tasks, calendar, views or chats.
3. Open anything from the home page (D-17) or with the search bar (D-74, D-117).
4. Search from the top bar or press the search shortcut; press the command bar shortcut for app actions (D-74, D-157).
5. Open an agent chat in a side panel or a tab (D-60, D-82, D-162).
6. Change the theme, layout or shortcuts in the layout editor (D-55).

##### Guide: Change the look and layout of the frame

1. Open Settings → Appearance (D-55).
2. Pick a theme, colours, fonts and icons.
3. Choose what the workspace home shows: today's calendar, recent notes and files, saved views, open agent chats (D-17).
4. Drag items into place with the layout editor and save the layout (D-17, D-36, D-55).
5. Set keyboard shortcuts (D-55).
6. Add custom CSS if wanted (D-55, D-159).
7. Change the order or remove an item at any time.

### How agents work in it

#### Agent chat sits in the shell
An agent chat can sit in the right panel, a tab or its own screen, and stays open while a person moves between notes and views; on a phone it opens as a sheet or full screen. (D-162, D-60, D-82)

#### Agent runs show in the shell
The shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests (D-160, D-60, D-82). Approvals can also arrive in the notification inbox, by email, by push and on the desktop (D-43).

#### Agent runs are recorded and plugins add shell pieces
Every agent run and tool action is recorded in the workspace activity record (D-66). Plugins can add code and UI pieces to the app (D-80, D-160), so the shell can gain new panels, views and commands from plugins.

#### Agents and the shell
Agents do not control a person's screen, layout, theme or shortcuts. Agents act on content through their tools (D-45, D-98). A chat answer can include links or an "Open" button a person clicks. Opening items, switching views and changing layouts stay with the person. (D-161)

#### Agent shell ideas
- **Idea:** agents that can drive the shell through tools, for example open a note, switch a view or start a run from a chat.

### Details for later stages

- Minimum usable pane dimensions for each screen size (D-355).
- Exact accessibility details, for example key bindings (D-163).
- The phone layout screen structure and compact home page details.

### What is research

No research notes for this domain. Related old research: Customisation and Views. They describe other tools and are not choices.

### What is an idea

- Detachable panels and multiple windows.
- Pinned tabs and a "recently closed" list.
- A side-by-side workspace view.
- A fully keyboard-driven mode and compact density modes (D-163).
- An agent panel that can be resized, docked or shown full screen.
- A theme gallery and sharing themes (D-159).
- Per-workspace default themes for teams.
- Themes and layouts in the sharing library.

[Open questions for App shell](Question%20log.md#app-shell) · [Back to product areas](#product-areas)

## Agents

_Last mapped: 2026-12-25._

### What it is

#### What an agent is
An agent is a helper that uses a language model to do work for a person or a workspace.

#### Two ways to use agents
Agent OS uses agents in two ways (D-34):
- **Outside agent tools.** The base product targets built-in connectors for Claude Code, Codex CLI, Gemini CLI, Cursor Agent, OpenCode, Hermes and Freebuff. Each outside agent keeps its own models and login (D-34, D-359).
- **Agent OS's own agent.** A person brings a model (API key, local model or provider login) and picks an agent helper with instructions, tools and skills. It uses only the tools a person allows.

#### Model connections and selection
For the built-in agent, choose OpenAI, Anthropic, Google, OpenRouter, Ollama, LM Studio or a custom OpenAI-compatible endpoint. Test the connection during setup or in Settings without sending workspace content (D-360, D-363).

Set a default model for each built-in agent. Between runs, choose a different model for one chat without affecting the default or other chats. If the selected model is unavailable or out of quota, pause and offer **Retry**, **Switch model** or **Stop**. Never switch automatically (D-361, D-362).

**Check:** Open two chats with the same agent. Override the model in one and simulate quota exhaustion. Verify the run pauses without contacting a different model. Switch explicitly and confirm the other chat and agent default are unchanged. Test a connection from setup and Settings and verify neither request contains workspace content.

#### Personal and workspace agents
Agents can belong to one person (**personal agent**) or to a workspace (**workspace agent**) (D-15). Agents run in Agent OS's cloud against cloud folders, or on a person's computer through the helper app against local folders (D-35, D-42).

#### Outside agents run in an Agent OS chat tab
The helper app starts the outside agent tool on the person's computer against chosen local folders. Agent OS shows its session (messages, actions, diffs, command output and approvals) in an Agent OS chat tab. The tool keeps its own model, login and own tools. When it uses Agent OS tools, they follow the agent's scope and approvals. It runs while the helper app is on, from web or desktop. (D-167)

#### Helpers and the agent setup
The built-in agent helpers are notes, research, coding and writing. Each agent is Agent OS app data with a name, instructions, model, tools, skills and context. A skill is an optional pack of extra instructions and adds no access by itself. People can edit helpers or make new agents, and can reset a helper to its default. (D-49, D-169)

#### Shared helpers are templates
Sharing an agent helper through the sharing library copies its setup as a template a person can add. The template holds no models, keys or logins. The receiver's copy uses the receiver's own model and login. (D-169)

#### Who uses a workspace agent and who sees chats
Any workspace member can chat with a workspace agent. The agent still acts only with its own role and scope. Approvals outside its scope go to people who can manage agents: owners, admins and custom roles with that permission. Workspace agent chats belong to the workspace and are visible to members who can see the activity record (D-70). Personal agent chats are private to their owner. People can delete their own chats. Deleting an agent keeps its activity record. (D-168)

#### Three chat depths
Agent chats come in three depths and people choose: a simple chat with approvals; an ADE-level chat with plan, tool actions, diffs, command output and approvals; or a full IDE with code editor, terminal, file tree and Git tools (D-60).

#### The agent setup
The built-in cloud agent uses the middle chat depth (plan, tool actions, file diffs, command output and approvals), plus outside agent connections, for example Claude Code running on a person's desktop. A run can start from a person, a schedule or a trigger (D-82, D-51, D-172).

### What it is not

- Not the model. The model is what the agent thinks with; the agent is the helper that does the work.
- Not a workspace member. A workspace agent acts with a role and a scope (D-23).
- Not only a coding tool (D-01, D-02).
- Not hidden memory. Lasting memory is ordinary workspace files the agent reads and writes inside its scope (D-170).
- Not a person's login session. Agents never sign in as a person (D-175).

### How people work in it

#### Workflows

##### Workflow: Ask a coding agent to change a file

- **Goal:** change the pricing page with a coding agent the person already uses.
- **Steps:** (1) Connect Claude Code in Settings → Agents (D-41). (2) Choose the folder `pricing-site` and pick the agent for the chat (D-35). (3) Ask: "Update the pricing page and run the checks." (4) The session shows in an Agent OS chat tab (D-167). (5) The agent works inside its scope. (6) It asks approval for anything outside its scope; each approval is one time or a lasting allow for that step (D-23, D-46). (7) The person reviews the result.
- **What good looks like:** the work happens in the real folder; the person sees what the agent did and approves every step outside the scope.
- **Example:** Maya uses Claude Code on a local GitHub folder `pricing-site`. The agent asks to read `finance/`; Maya approves once. Later she changes its scope to include that folder (D-46).

##### Workflow: Run a helper every Monday morning

- **Goal:** a weekly plan note written before the week starts.
- **Steps:** (1) Start from the built-in helper "notes" and change its instructions (D-49, D-169). (2) Choose a model (D-34). (3) Add a schedule: every Monday at 8 (D-51, D-172). (4) The run happens in the cloud. (5) The helper writes the plan note and tells the person if something needs approval (D-43, D-172).
- **What good looks like:** the run stays inside its scope, and the result is waiting on Monday.
- **Example:** the helper reads open tasks and this week's `.ics` events, then writes `Weekly plan.md`.

#### Guides

##### Guide: Connect an agent and run it on a folder

1. Open Settings → Agents.
2. Pick a built-in connector (for example Claude Code) or add a model (for example an OpenAI key or a local model). Plugins add more tools (D-41, D-44).
3. Choose a folder. Local folders need the desktop app or the helper app (D-35, D-42).
4. Pick the agent helper or custom agent (D-49, D-169).
5. Check the tools it may use. Tools can be added or removed for each agent (D-45, D-171).
6. Check the connections it uses; remove any you do not want it to use (D-175).
7. Send the first message, or add a schedule or trigger (D-51, D-172).

### How agents work in it

#### Runs
A run starts from a person, a schedule or a trigger such as a new comment, a new file in a folder, a new mail, a new form answer, or an outside event through a plugin. Workflows can also start an agent run. Each run follows the agent's scope and approvals. (D-51, D-148, D-67)

#### Schedules and run controls
A schedule or trigger belongs to the agent. A personal agent's owner sets them. A workspace agent's schedules and triggers are set and changed by owners, admins and custom roles with the manage agents permission (D-29), and follow its scope and approvals. An unattended run that needs approval pauses and asks through the notification channels (D-43), then waits. People with permission can pause or turn off a schedule or trigger and stop a waiting or running run. Each run goes in the activity record. Cloud agent time follows the plan (D-61); exact limits stay Open (Q-68, D-256). (D-172)

#### Tools and MCP
One Agent OS MCP server gives agents the same actions people have (D-98), grouped by area: files, search, tasks, events, views and rows, comments, templates, notifications and sharing. Agent OS's own agents and connected outside agents use it. Every call checks permissions, field rules and scope, and goes in the activity record. Plugins add tools. People add and remove tools for each agent. The exact tool names and parameters are Stage 5 (D-171, D-45, D-446).

#### Memory and context
There is no hidden long-term memory. Each new chat starts with the agent's instructions and the context a person gives it (chosen folders, notes, views in context D-150, templates). Within a chat the agent remembers the thread. Lasting memory across chats is ordinary workspace files the agent reads and writes inside its scope, so people can see, edit and export it. (D-170)

#### Access
Workspace agents get a role and a scope. Inside it they act; outside it they ask. Approvals can be one time or a lasting allow; scope can be updated. Owners, admins and custom roles with the right permission add workspace agents and set scopes. A personal agent never has more access than its owner. (D-23, D-46, D-29)

#### Keys, sign-in and connections
Agents never sign in as a person and never get a person's login session. Each agent uses model connections and tool connections owned by the person or the workspace. Keys are stored as secrets and never show in chats, files, exports or the activity record. A person can see which connections an agent uses and remove them in Settings → Agents. Removing a connection stops that agent's access at once. Workspace connections are managed by owners, admins and custom roles with the connection permission (D-138). (D-175)

#### Templates
Agents can use note templates through a dedicated template tool. (D-97)

#### Comments and the activity record
Agents read comments, reply in threads and resolve them inside scope, like people (D-33, D-98). An agent's reply shows it came from an agent. Agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope. Every reply and resolve goes in the activity record. (D-173)

#### Offline and local agents
A local agent through the helper app works offline against local folders when its model runs on the computer (for example Ollama or LM Studio). With a cloud model it needs a connection and waits. Cloud agents need the internet. Offline runs and edits sync later under D-59, D-52 and D-120. (D-174)

#### Attention
Approvals and other needs reach people in the app, by email, by push and on the desktop. (D-43)

#### Plugins and directory
Plugins use an open community directory, plus reviewed "official plugins". Plugins can add tools for agents, and a plugin lists what it needs before install (D-178). The plugin directory lives in Connections and plugins. Agents can search the sharing library and prepare an install or publish draft; a person confirms (D-182). (D-44, D-50, D-171)

#### Record, apps and limits
Every agent run and tool action goes in the workspace activity record. Desktop and mobile apps have parity with the web app, so chats and approvals work on every app. Every app works offline, including local agents where possible. Cloud agent time is limited by plan for runs on Agent OS-hosted model capacity; agents using a person's or workspace's own model API connection have no cloud agent time cap and there is no separate cap on the number of agents. Fair use still applies, and public API access stays Later. (D-66, D-54, D-59, D-61, D-174, D-185, D-433, D-436)

### Details for later stages

- Details inside the three chat depths (for example how diffs and plans look) are Stage 4 (D-60).
- The exact tool names and parameters of the Agent OS MCP server are Stage 5 (D-171, D-446).

### What is research

The old runtime landscape, chat UI patterns and agent feature research. They describe other products; they are not choices. Protocol names (MCP, ACP and others) and provider details are research until chosen.

### What is an idea

- Subagents and agent teams.
- A public gallery of agent helpers in the sharing library (Connections and plugins).
- A browser tool for agents.

[Open questions for Agents](Question%20log.md#agents) · [Back to product areas](#product-areas)

## Connections and plugins

_Includes the sharing library (the old Marketplace) and developer access. Last mapped: 2026-12-25._

### What it is

#### Outside tools connect through open standards
Outside tools connect through open standards (for example MCP for agent tools and data, and open APIs), with plugins for tools that need extra setup. Connected content shows in Agent OS, and people and agents use the same connection inside permissions. (D-73)

#### Connection setup
A connection is set up once in Settings → Connections, from the built-in list, an open standard or a plugin. A person signs in, picks what the connection can do (show content, write, or both) and tests it. An MCP server is added by its address. A person approves what the server can reach, and approves again if an update changes that. (D-41, D-73, D-177)

#### Personal and workspace connections
A connection belongs to one person or to a workspace. A personal connection is seen and used only by its owner. A workspace connection is added by owners, admins and custom roles with the connection permission, and members use it inside their own permissions. A personal connection is not shared with a workspace agent; a team connects a workspace account instead. (D-138, D-177, D-175)

#### Plugins and built-in connectors
The [agent connectors](#two-ways-to-use-agents) and [model connections](#model-connections-and-selection) define the base product targets (D-359, D-360). Verify each integration in Stage 3. Open standards and plugins extend the list. A new mail or an outside event through a plugin can start an agent run (D-41, D-50, D-44, D-51).

#### Plugins are the one kind of add-on
Plugins are the one kind of add-on (D-80). A plugin can connect Agent OS to outside tools, agents and models that need extra setup or do not follow an open standard, add tools for agents, or add code and UI pieces to the app (D-44, D-73, D-80, D-45). The built-in list covers common agents and model providers; more tools join through open standards and plugins (D-41).

#### Plugins live in an open directory
Plugins live in an open community directory. Anyone can publish a plugin and list it. People install by link or from the directory. Safety notes are shown, and plugins are not reviewed before listing (D-44). A plugin can be submitted for review to become an "Official" plugin. The Agent OS team reviews official plugins against one public checklist: safety, limited permissions, clear data use, no secrets, works as shown. A pass shows the "Official" badge and lists the plugin first; updates to official plugins are reviewed before release. Other plugins show a "Community" label and a safety note. (D-50, D-181)

Official submissions and updates pass automated checks before human review. Authors can see their review status and, once enough review history exists, an estimated wait. There is no guaranteed deadline. If rejected, the author sees the reasons and can resubmit (D-365, D-366).

**Check:** Submit a Community plugin for official review. Verify a failed automated check gives the author a reason and a way to resubmit. Passing automated checks alone must not grant the Official badge.

#### Plugin permissions and setup
Before installation, explain in plain language what the plugin reads, changes and sends outside the workspace. Show the full permission list underneath. For example, distinguish a plugin that reads mail from one that can also send it (D-364).

Every plugin lists its permissions, tools, triggers, shell slots and data use before install. The install page shows the label, the safety note and that list. A person approves the permissions before turning the plugin on, and the plugin gets only what the person approved. It uses connections owned by the person or the workspace and never gets raw keys. An update that adds a permission asks again. (D-160, D-175, D-178)

#### Plugin install, update, remove and crash
If an update requests additional permissions, pause the plugin until an authorised person accepts or rejects the update. **Check:** When a mail plugin requests permission to send messages, verify it cannot run while the request is pending. Reject the update and verify the previously approved version can read mail but cannot send it (D-178, D-370).

People install a plugin from the directory or by link, and turn its tools, triggers and UI pieces on or off in Settings → Plugins. Updates install after a notice; community updates show what changed, and official updates are reviewed first. Removing a plugin stops its tools, triggers and UI at once and keeps the workspace content it made. If a plugin crashes or is removed during a run, the run stops, shows as failed in the activity record, and a person can retry. (D-44, D-50, D-179)

#### What a plugin can change
A plugin can change only what Agent OS exposes: tools for agents, triggers, connections and UI in the shell slots. It cannot change the core shell layout, other plugins or a person's settings. It runs isolated, so one plugin cannot read another plugin's data or any key. (D-80, D-160, D-180)

#### Where plugin and connection data lives
Connection settings, plugin settings and plugin data are Agent OS app data, with secrets stored separately. Secrets never show in chats, files, exports or the activity record. Plugin data can show as data rows in a full database, and export includes plugin data as readable files without secrets. (D-40, D-57, D-175, D-180)

Plugin rows link to their source and start read-only. Write-back requires both plugin support and permission to edit the source (D-368).

After removal, keep the last synced rows in existing views, mark them **Disconnected** and make them read-only. Stop sync and write-back. Continue checking workspace permissions before showing a row (D-371).

**Check:** Connect an issue tracker and change an issue title at the source. Verify the linked row reflects it. A reader cannot edit the title. With write-back enabled, an authorised editor can change the title and see the update in the tracker.

#### Where plugins help
Plugins help in five places: they can define tools for agents (D-45), start agent runs through triggers such as a new mail or an outside event (D-51), connect outside tools and accounts (D-73), let workflows call outside tools (D-71), and add code or UI pieces to the app (D-80).

#### Code help goes through a plugin
Code help for the Editor (autocomplete, error marks and jump-to-definition) goes through a plugin, not the Editor base (D-109).

#### The sharing library
The sharing library (the old Marketplace) belongs to the agreed base product (D-81, D-79). It holds view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates, forms, plus the plugin directory. Each item has a page with a title, description, pictures, the author, a version, what it needs and an Add button. (D-81, D-183)

Where an item can be a real file, adding it copies real files into the workspace (D-13, D-69). App data items are added as app data. Nothing carries keys, logins or personal data (D-169). A shared starter template bundles folders, notes, views, workflows, helpers and templates. The whole package, including attachments, must fit within 10 MB. There is no separate item count limit. This cap does not apply to ordinary workspaces (D-183, D-372). All non-plugin items are labelled **Community**. Only plugins can apply for official review (D-367).

#### Sharing library updates, removal and reports
Installed copies update only when a person chooses. Changed local files are never overwritten silently (D-52). A person can remove an item in one click and keeps the files already copied. Every item has a report button. Workspace owners and admins can block an item or plugin for their workspace. All items are free in the base product; paid items stay **Idea** with Q-68 (D-184, D-256).

#### Developer access
- Workflows can call outside tools through plugins and webhooks (D-71).
- Owners, admins and roles with the permission set outgoing webhooks: they choose the events and a web address. Incoming webhooks give a web address and secret that start a workflow or an agent run (D-51, D-71). A failed delivery shows in the activity record (D-66). (D-186)
- The command-line helper for local folders and agents is the command-line tool in the base product (D-42, D-187).
- Public API, access keys, a separate command-line tool for the API and the plugin developer kit stay outside the base product for now (**Later**, D-81, D-185, D-187). When built, an access key belongs to a person or a workspace, never has more access than its maker (D-23, D-37), can be limited in scope and time, and can be turned off. Every call goes in the activity record (D-66). A key can start a workspace agent run only if its maker can, and the run keeps the agent's scope and approvals. (D-185)
- The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48).
- Each workspace keeps an activity record of agent runs, tool actions, approvals, file changes and sharing changes (D-66).

### What it is not

- Not native connectors only. Open standards are the base, with plugins for the rest (D-73).
- Not a separate copy for agents. People and agents use the same connection inside permissions (D-73).
- Not a shared personal account. A personal connection stays with its owner; workspace use needs a workspace connection (D-177).
- Not only code. Plugins make setup easy without writing code (D-44).
- Not a separate "Extensions" kind. Code and UI add-ons are plugins (D-80).
- Not a closed or pre-reviewed catalog. Anyone can publish, and review only adds the "Official" label (D-44, D-50).
- Not needed for tools that follow an open standard. Open standards lead, and plugins cover the rest (D-73).
- Not a way around permissions. Connected content and agent actions stay inside permissions, roles and scopes (D-23, D-73).
- Not only add-ons. Plugins are small add-ons with a directory and review labels; this domain also covers the doors developers use to build on Agent OS: public API, access keys, webhooks, command-line tools and the developer kit.
- Not a closed platform. The app is open source and self-hostable (D-16, D-48).
- Not in the base product yet: public API, access keys, a separate API command-line tool and the plugin developer kit are **Later** (D-81, D-185, D-187).
- The sharing library is not a closed store. Publishing is open to the community, with labels and safety notes (D-44, D-50).
- The sharing library is not required to use Agent OS. Every base feature works without it (D-79, D-81).
- Not a paid store in the base product. All items are free; paid items are **Idea** (D-184).
- Not a new kind of add-on. Plugins stay the one add-on kind (D-80); other items are views, workflows, helpers, roles, templates, themes and starter workspaces (D-183).

### How people work in it

#### Workflows

##### Workflow: Connect Gmail and start an agent from new mail

- **Goal:** let an agent handle messages about a project.
- **Steps:** install the Gmail plugin from the directory (D-44); connect Maya's account in Settings → Connections (D-177); connected mail shows in Agent OS inside permissions (D-73); set a trigger "a new mail" for a workspace agent (D-51); the agent reads the mail inside its scope (D-23).
- **What good looks like:** Maya sees which connection an agent uses, and other people cannot use her connection.
- **Example:** a new mail from a customer starts the notes helper; the helper adds a note in `inbox/` (D-72) inside its scope.

##### Workflow: Share a workspace connection

- **Goal:** a team uses one connected tool account.
- **Steps:** an owner, admin or custom role with the connection permission adds a workspace connection through a plugin or open standard (D-138, D-73, D-177); a workspace agent gets a role and scope that includes the connection (D-23); members see connected content inside their permissions (D-73).
- **What good looks like:** the connection is set up once, and permissions still decide who sees what.
- **Example:** the team connects a shared GitHub account. The coding agent works on connected files inside its scope.

##### Workflow: Install a plugin and add its tool to an agent

- **Goal:** let an agent use a tool that is not in the built-in list, for example a mail plugin.
- **Steps:** open the plugin directory from Settings → Plugins; read the label ("Official" or "Community"), the safety note and the permissions list (D-44, D-50, D-178); approve the permissions and install the plugin; connect the outside account (D-73, D-177); choose which tool the agent gets, because a person can add and remove tools for each agent (D-45).
- **What good looks like:** the label, safety note and permissions show before install, and the agent gets only the tools a person allowed.
- **Example:** Maya installs a mail plugin from the directory. She adds its "read mail" tool to the notes helper. The agent can read her mail only inside its scope, and her teammate cannot use her connection (D-23, D-73).

##### Workflow: Publish a plugin and ask for official review

- **Goal:** share a plugin with other people and earn the "Official" label.
- **Steps:** publish the plugin and list it in the directory; people install it by link or from the directory, with a safety note (D-44); the author submits the plugin for review; the Agent OS team checks it against the public checklist; with a pass, the plugin gets the "Official" badge and is listed first; updates are reviewed before release (D-50, D-181).
- **What good looks like:** anyone can publish without waiting for review, and people can see which plugins passed review.
- **Example:** an email plugin is listed as "Community". After review it shows "Official" and appears first in search.

##### Workflow: Send a workflow result to another tool

- **Goal:** a workflow calls an outside tool when something happens.
- **Steps:** build a workflow in the builder (D-67); pick a trigger (D-51); add a step that calls the outside tool through a plugin or a webhook (D-71); the run and its actions appear in the activity record (D-66). If the call fails, the run shows it as failed (D-186).
- **What good looks like:** the person sees each run and can tell when an outside call fails.
- **Example:** every Monday at 8, the weekly plan workflow calls an outside project tool through a webhook with the plan link.

##### Workflow: Act from a script with an access key (Idea — Later)

- **Goal:** a script creates a note or starts a task in a workspace.
- **Steps:** a person or workspace makes an access key (**Later**, D-185); the script calls the public API (**Later**); the key has a chosen scope and time limit and never has more access than its maker (D-23, D-37); the action is recorded in the activity record (D-66); a person can turn the key off.
- **What good looks like:** a key can do only what its maker allows, every action is traceable, and a key can be turned off.
- **Example:** a script adds a note in `inbox/`. The activity record shows which key did it.

##### Workflow: Start a new project from a starter workspace

**Size check:** Accept a 9 MB starter with 30 sample notes. Reject an 11 MB starter even if it contains only one note and one attachment (D-372).

- **Goal:** get a project space with notes, folders, a task board, a workflow and a helper in one click.
- **Steps:** open the sharing library and pick the "Client project" starter (D-183); the page shows what it holds: folders, a project note template (D-69), a board view over `status` (D-36), a weekly planning workflow (D-67) and an agent helper (D-49); click Add to a new workspace, or to the current workspace; the files land in the workspace folder as real files (D-13); a person deletes or changes anything (D-13).
- **What good looks like:** the starter is useful in minutes, and everything in it is normal workspace content.
- **Example:** Maya starts "Client project" for a new client. She gets `clients/acme/` with a project note, a board and a "weekly update" workflow.

##### Workflow: Share an agent helper or workflow

- **Goal:** let other people use a helper or workflow that works well.
- **Steps:** open the helper or workflow and pick Share. Add a title, description, tags and an example. Publish it as a versioned Community item (D-367). Another person installs it by link or from the library. Record the install in the workspace activity record. Notify the person of new versions and let them choose when to update (D-66, D-184).
- **What good looks like:** sharing takes a few clicks, and people see what they install before they add it.
- **Example:** Sam publishes the "Weekly planning" workflow. Maya installs it, picks her agent and folder, and turns it on.

##### Workflow: Install a theme or view template

- **Goal:** change the look and add a board view in a minute.
- **Steps:** find a theme or view template in the sharing library; preview it; click Add; the theme appears in Settings → Appearance and can be changed or reset (D-55); the view template asks which folder, tag or database to point at, then saves as a view (D-36); the view stores only rules (D-36).
- **What good looks like:** a person previews before adding, and can undo by removing what was added.
- **Example:** Maya adds a "Launch board" view template to `Launch` and changes its columns.

#### Guides

##### Guide: Add a connection

1. Open Settings → Connections.
2. Pick a tool from the built-in list, an open standard or a plugin (D-41, D-44, D-73).
3. Sign in to the outside account and choose what to share.
4. Pick what it can do: show content, write, or both. Permissions decide who can use it (D-73, D-177).
5. Test the connection.

##### Guide: Install a community plugin with care

1. Open Settings → Plugins, or open a plugin link someone sent you (D-44).
2. Check the label: "Official" or "Community", and read the safety note (D-50).
3. Read the permissions, tools, triggers, slots and data use the plugin lists (D-178).
4. Approve the permissions and install the plugin.
5. Pick which tools each agent gets (D-45).
6. Remove the plugin or its tools when you no longer need them (D-179).

##### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-73, D-177).
3. To call it from a workflow, use a plugin or webhook step (D-71).
4. On a server, install the command-line helper for local folders and agents (D-42).
5. Check the activity record to see what ran (D-66).

##### Guide: Publish your first template or workflow

1. Pick the item you want to share: a view, workflow, helper, role, starter workspace, theme, canvas or template (D-183).
2. Open Share.
3. Write a title, a short description, what it needs and an example.
4. Check the content: remove private notes, keys and personal data (D-183).
5. Publish. Community items go live; plugin items follow the plugin rules (D-44, D-50).
6. Share the link. Update the item by publishing a new version; other people get a notice and choose when to update (D-184).

### How agents work in it

#### Agents use connections inside scope
Agents use connections inside their scope and approvals. Each agent uses model connections and tool connections owned by the person or the workspace. Keys are stored as secrets and never show in chats, files, exports or the activity record. A person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once. (D-23, D-73, D-175, D-177)

#### Connections can start agent runs
A connection can start an agent run through a trigger. (D-51)

#### Agent actions go in the activity record
Agent actions through a connection are recorded in the activity record. (D-66)

#### Plugins define agent tools
Plugins and models define the tools an agent can have, and people add and remove tools for each agent (D-45). A plugin can supply a trigger that starts an agent run, such as a new mail or an outside event (D-51). A plugin gets only the permissions a person approved and never raw keys (D-178).

#### Agents follow scope and approvals
Agents act with a plugin inside their scope and approvals (D-23, D-46).

#### Agent runs are recorded
Every agent run, tool action and approval is written to the workspace activity record (D-66).

#### Agents and people share the same tools
Agents and people share the same tools and pages (D-02); plugins can add agent tools and UI pieces (D-45, D-80).

#### Agents and the sharing library
Agents can search the sharing library, explain an item and what it needs, and prepare an install or a publish draft inside scope. A person confirms every install and every publish. Agents use the sharing tools through the Agent OS MCP server (D-171), and every install, publish and change goes in the activity record (D-66). (D-182)

An agent can adapt an installed template to a workspace: point a view at the right folder, fill in a starter note, or set a workflow's scope and approvals (D-23, D-51).

#### Ideas and open items
- **Idea:** a shared team library inside a workspace, for helpers and workflows the team uses (D-14).
- **Idea:** an agent that reviews a sharing library item for safety before a person installs it.
- **Later:** the contents of the plugin developer kit (D-187, D-447).

### Details for later stages

- The Connections settings screen and connection details page.
- Safety note wording for community plugins, and a plugin page that shows the label, safety note, permissions, tools, triggers and slots before install.
- A plugin settings screen to connect accounts, turn tools, triggers and UI pieces on or off, and remove the plugin.
- The wording of the official review checklist (D-181, D-365).
- Finding library items by search, tags and kind; featured and popular lists; a report button; an item page layout.
- The plugin developer kit: a starter template, a manifest and permission guide, a local test tool and a test harness (D-187).
- Exact abuse limits and usage rules follow plan limits and Stage 2 security limits (NFR-04, D-187, D-231, D-433).
- Outgoing and incoming webhooks: the event list, retry rules and signing (Stage 2, D-186).

### What is research

Old Connections, Extensions, Marketplace, Agents and Workflows feature research describes other tools. It is not a choice. Related topics: Connections, Extensions (now part of Plugins, D-80), Marketplace, Agents and Workflows.

### What is an idea

- Paid items and paid plugins, with a revenue share for authors (**Idea**, Q-68, D-184).
- Ratings, reviews and comments on item pages.
- Curated collections for use cases, for example "Students" or "Agency".
- A private library for a team or company workspace (D-14).
- A "remix" button that makes an editable copy of an item.
- A "made with Agent OS" gallery of public workspaces (Publishing is a **Later** part of [Permissions and sharing](#permissions-and-sharing), D-81).
- Author profiles with all their items.
- Local network tools connected through the helper app (D-42).
- A developer settings page and API docs.
- Public API for notes, tasks, events, views, comments and agent runs, and access keys with scope and time limits (**Later**, D-81, D-185).
- A separate command-line tool for the public API and a plugin developer kit (**Later**, D-81, D-185, D-187).

[Open questions for Connections and plugins](Question%20log.md#connections-and-plugins) · [Back to product areas](#product-areas)

## Search

_Last mapped: 2026-12-25._

### What it is

#### One search bar covers everything
One search bar covers everything: notes, files, tasks, events, database rows, comments, chats and the activity record. (D-74) Search also covers full database app rows (D-40) and plugin data rows shown as data rows (D-80, D-180), inside their connection and plugin permissions. (D-194) Form answers count as items and are searchable when the person can open them. Notifications are not in the base search (**Idea**). Views are rules, not content: you search the items a view lists, not the view. (D-194)

#### Search owns the search bar and the index
Search owns the search bar in the shell (D-74, D-117), what search covers, the local index and when it updates, filters, ranking, result groups, folder scoping, and the search tool agents use. It does not own the items it searches (their domains), the shell layout (App shell), permissions (Permissions and sharing), the activity record (Approvals and audit), or saved views (Views and databases). (D-189)

#### The index works offline
A local index keeps results fast and works offline. (D-59, D-74) Each app keeps its own local index, built from the workspace copy on that device. It updates soon after a change, rebuilds by itself if lost, and is never synced between devices, shared or included in exports. Offline, it indexes the local copy and offline edits, then catches up with the copy after sync. People do not manage it. (D-191)

#### Search covers connected local folders
Search covers the cloud folder and connected, synced local folders (D-19, D-30). A local folder is searchable only on devices where it is connected, for example the desktop app or the helper app, not from the hosted web app alone. Results there follow the same permissions and scopes. Files that cannot be read as text, for example images or PDFs, are skipped in the base. (D-192)

#### Results follow permissions
Results respect permissions: a person sees only what they can open. (D-74) Every result, preview and snippet is checked against the person's current permissions when they search, and access changes apply at once. This covers custom roles, folder scopes, per-field rules (D-37), private chats (owner only), workspace agent chats (members who can see the activity record, D-168) and agents (inside their scope; a personal agent never sees more than its owner, D-23). A public link gives that item only, not search. (D-193)

#### Filters, ranking and grouping
Filters cover folder, tag, kind and date, shown as chips or a short row. Results show as you type, grouped by kind. Names come first (D-117), then title matches, then content matches; for equal matches the newer item comes first. "Search in this folder" starts from the file tree. (D-74, D-190)

#### Base search is word and name search
Base search finds exact words, prefixes and quoted phrases. Combine visual chips or type filters such as `tag:launch`, `folder:projects`, `kind:task` and `after:2026-12-01` (D-190, D-196, D-373).

Use the field and value picker to filter notes by properties the searcher can read (D-374). **Check:** filter for `status` equal to `doing`. A note that mentions "doing" only in its body must not match. Hide the field from a user and verify the picker and results no longer expose it.

Text files above the 1 MB indexing limit remain searchable by name and path. Label them **Content not indexed** (D-375, D-434). **Check:** find an oversized file by name and by path, then search for a word unique to its contents. The word alone must not return that file.

#### Search replaces quick open
The search bar jumps to notes and files by name, with names first; there is no separate quick open. (D-74, D-117)

#### Search reads fields, tags, comments and chats
Tags and fields live in front matter, so search can read them. (D-38, D-63) Comments and chats live in app data, and agents can read comments through Agent OS. (D-33, D-13)

#### Search bar and results
Open search from the top bar or use the keyboard shortcut from any app screen. Results appear as you type, grouped by kind. Each result shows its title, kind, folder or source and a short preview with the match highlighted. Arrow keys move through results and Enter opens one (D-193, D-376).

**Check:** Compare `tag:launch kind:task` with the equivalent chips. Verify both return the same permitted tasks. Open the second result using only the keyboard.

### What it is not

- Not files only. App data — comments, chats, database app rows, plugin data rows and the activity record — is in the same search (D-74, D-194).
- Not a way around permissions. Private items never show in results to people who cannot open them (D-74, D-193).
- Not only online. The local index works offline (D-59, D-74, D-191).
- Not shared. The index stays on each device and is not exported (D-191).
- Not meaning search in the base. Semantic search and AI answers are **Ideas** (D-196).
- Not the same as a saved view. A view shows a live list of items by rules (D-36); search finds items by words. A saved search can become a view as an **Idea**.

### How people work in it

#### Workflows

##### Workflow: Find a pricing decision and who said it

- **Goal:** find everything about "pricing" in one search.
- **Steps:** type `pricing` in the search bar (D-74); see results in groups: note `Pricing.md`, task "Update pricing page", Sam's comment on `Pricing`, the event "Pricing review"; use the filter chips by kind or folder (D-74, D-190); open a result and jump to the match.
- **What good looks like:** all kinds show in one list, names show first, and a person sees only items they can open (D-74, D-117, D-193).
- **Example:** Sam's private chat about pricing does not appear for Maya because she cannot open it (D-193).

##### Workflow: Search offline

- **Goal:** find a note on a plane with no network.
- **Steps:** open the desktop or web app offline (D-59); type part of the note text; the local index returns results at once (D-191); open the note and edit it; the change syncs when online, and the index catches up (D-191).
- **What good looks like:** results stay fast and complete without a network (D-59, D-74).
- **Example:** Maya finds `Launch plan.md` offline, edits it, and the change syncs when online.

##### Workflow: Find a note in a connected local folder

- **Goal:** find a client note kept in a local folder.
- **Steps:** Maya connects `clients/` on her Mac (D-19, D-30); she types part of the text in search; the local index on her Mac returns the note (D-192); on her phone the same search finds the cloud folder only (D-192).
- **What good looks like:** local folders are easy to search where they are connected, and results follow permissions.
- **Example:** the note `clients/acme/kickoff.md` shows on the Mac desktop app and not on the phone.

##### Workflow: Find a past agent chat or run

- **Goal:** find the chat where an agent changed the pricing page.
- **Steps:** search for "pricing page"; filter kind "chats" to see matching agent chats (D-74); open the chat to see the plan, tool actions and diffs (D-60); filter kind "activity" to see the runs and file changes (D-66).
- **What good looks like:** chat text and the activity record are both searchable inside permissions (D-74, D-193).
- **Example:** Maya finds a run from last week and checks what the agent changed.

#### Guides

##### Guide: Search and narrow results

1. Press the search shortcut or click the search bar (D-74).
2. Type a word or a name. Note and file names show first (D-74, D-117).
3. Use the filter chips: folder, tag, kind and date (D-74, D-190).
4. Pick a result with the arrow keys and press Enter to open it.
5. To jump to a note or file by name only, type its name; names show first (D-74, D-117).
6. From the file tree, use "search in this folder" to narrow the scope (D-190).
7. To see only tasks or events, type `kind:task` or `kind:event` (D-373).

### How agents work in it

#### Agents search only inside their scope
Agents see search results only for items inside their scope and permissions; a personal agent never has more access than its owner. (D-23, D-74, D-193)

#### Agents read comments
Agents can read comments through Agent OS. (D-33)

#### Search is one tool for agents
Agents get one search tool through the Agent OS MCP server (D-171). It returns links to items inside the agent's scope and permissions. (D-195)

#### Agents search the activity record
An agent can search the activity record when the person starting it can see the record, inside scope. (D-66, D-173, D-195)

#### Agents suggest results
**Idea.** An agent can suggest results or answer questions with links to the files and items it found. Results still follow the person's permissions (D-196).

#### Plugins and the index
Plugins do not read the workspace index in the base product. A plugin's own search tool uses its own data. Later, a plugin may use search through the public API (**Later**, D-81, D-185, D-195).

#### Agents save or watch a search
**Idea:** agents that can save a search as a view (D-36), or watch a search and report new matches.

#### Agent search tool details
**Stage 5:** the exact agent search tool names and parameters (D-45, D-171, D-195, D-446).

Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440; D-196).

### Details for later stages

- A date range picker for the date filter.
- "Search in this folder" from the file tree.
- Search inside open views, boards and databases (D-36).
- The exact ranking rules (D-190).
- How the local index is built, stored and updated, and how fast results show (Stage 2, D-191).
- Exact agent search tool names and parameters (D-195).

### What is research

The old Search feature research describes search in other tools. It is not a choice.

### What is an idea

- Saved searches that become views (D-36).
- Search inside notifications (D-194).
- Semantic search with word meaning, not only exact words.
- Search inside images and PDFs (for example text in screenshots).
- An AI answer on top of results, with links to sources.
- Search across all of a person's workspaces at once (D-14).
- Search operators for fields and people, for example `assignee:sam` or `status:doing` (D-38, D-39).
- Search inside file history versions (D-58).

[Open questions for Search](Question%20log.md#search) · [Back to product areas](#product-areas)

## Comments and notifications

_Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Comments and notifications owns comments, threads, replies, resolve, mentions, comment rules and moderation, the four notification channels and each person's settings, which events notify, and the in-app inbox. It does not own the items comments attach to (their domains), who can open items and links (Permissions and sharing), approval actions themselves (Approvals and audit), the activity record (Approvals and audit), the shell layout (App shell), or agent behaviour (Agents). (D-197)

#### Comments live in Agent OS data
People comment on items: notes, tasks, events, folders, database rows and canvas cards. Comments, threads and resolved state live in Agent OS data and link to the item; they do not change the file. Agents can read them, reply in threads and resolve them inside scope, like people (D-33, D-173). A public link can allow commenting. (D-33, D-28)

#### Threads, edits and resolve
Threads can be nested: a person can reply to a reply, shown indented. People edit and delete their own comments. An edited comment shows "edited". A deleted comment with replies leaves "comment deleted". Anyone who can comment on the item can resolve or reopen a thread. Resolved threads stay, collapsed. (D-198)

#### Mentions and followers
Typing `@name` mentions a workspace member who can open the item. A mention always notifies that person on the channels they turned on. Other comment notices go only to people in the thread and to people who follow it. People can follow or unfollow a thread. The author is not notified of their own comment. (D-199)

#### Who can comment and who can moderate
By default any workspace member who can open an item can comment on it. A custom role can be given or denied comment power through the permission list (D-274). A public link set to "can comment" (D-28, D-33) lets a visitor comment only with a free Agent OS account; the comment shows under their account name, not as "Guest" (D-234). Owners, admins and a role with moderation power can hide or delete any comment. Agents follow the same rules inside scope. (D-200)

#### Four notification channels
Agent OS tells people when something needs them in four channels: in the app, by email, by push and on the desktop. (D-43) Each person switches each channel on or off and chooses which kinds of events use each channel. Defaults: in the app on; email on for approvals, mentions and invitations; push and desktop off until turned on. Desktop notices show only while the desktop app is open. A person's choices belong to them and work in every workspace; owners and admins cannot change another person's choices. Every notice has an off switch for that kind. (D-201)

#### What notifies at once and what waits
Agent OS notifies at once for: approvals and requests (D-23, D-46), mentions (D-199), workspace invitations, a run or workflow that fails or needs help, and a request to open a shared link. Comments on followed threads follow the person's choice. Other changes such as file changes, task changes and other comments do not interrupt; they wait in the in-app inbox, with a daily summary email for people who turn it on. Weekly summaries and quiet hours are **Ideas**. (D-202)

#### Daily summary email
Turn on the daily summary in Settings → Notifications. It arrives at 08:00 in the recipient's time zone unless they choose another time. Send one email with a section for each workspace that has updates (D-377, D-379).

Include unread comments, task updates and file changes since the last summary, plus outstanding approvals and failed runs that still need attention. Check current access and preview settings before sending. If nothing remains across all workspaces, skip the email (D-205, D-378, D-380).

**Check:** Set delivery to 09:00. Leave an approval pending in one workspace and an unread comment in another. Verify the approval notification arrives immediately and one email arrives at 09:00 with both sections. Resolve the approval and read the comment. With no further activity, no email arrives the next day.

#### The in-app inbox
A bell in the top bar (D-43, App shell) opens the in-app inbox. It groups waiting items: comments and mentions, approvals, invitations, failed runs and workflow failures. Each row has an action (Open, Approve, Reply) so a person can clear items without leaving the inbox. A badge counts unread items. Read state belongs to the person and syncs across their devices. An inbox item links to the item and does not replace the activity record (D-66). (D-203)

#### Notices from agents, workflows and plugins
Agents and workflows can send a notice to a workspace member, for example "run finished" or "needs help". A notice goes only through that person's chosen channels and names the sender (agent, workflow or plugin). These notices go in the activity record (D-66). Plugins can send notices through the same four channels inside their approved permissions (D-178). Nobody can send email to addresses outside the workspace; invitations are handled by Permissions and sharing (D-208). (D-204, D-222)

#### Privacy and safety of notices
A notice never shows content from an item the receiver cannot open; it shows the item title, the sender and the kind of event only. On lock screens and in email previews, details stay hidden by default and the person can turn previews on. Email and push notices link back to the app and need sign-in. A mention in a private item reaches only people who can open it. Rate limits and abuse controls on public comment links are Stage 2 (NFR-04). (D-205)

### What it is not

- Not text written into the note file (D-33).
- Not in-app only. Email, push and desktop notices exist, each switchable per person (D-43, D-201).
- Not flat. Threads can be nested (D-198).
- Not a way around permissions. Mentions, notices and link comments follow who can open the item (D-199, D-200, D-205, D-234).
- Not the activity record. The inbox links to the record and does not replace it (D-203).
- Not a way to email outside addresses (D-204).

### How people work in it

#### Workflows

##### Workflow: Review comments on a shared note

- **Goal:** agree on a change in `Pricing` before editing.
- **Steps:** Sam opens `Pricing` and leaves a comment; Maya replies in the thread (D-198); Maya mentions a colleague with `@name` (D-199); resolve the thread when done (D-198); Sam is notified in the channels they left on (D-201).
- **What good looks like:** the discussion sits next to the item, threads stay readable, and the file stays clean (D-33).
- **Example:** a contractor with a comment link signs in with a free account, writes "Change the second price"; Maya replies and resolves (D-200, D-234).

##### Workflow: Comment from a public link

- **Goal:** let a client leave feedback on a shared price note without joining the workspace.
- **Steps:** Maya shares a link with "can comment" (D-28, D-33); the client opens it, creates a free account or signs in (D-234), and comments under their account name; Maya replies and resolves (D-200).
- **What good looks like:** feedback arrives from named accounts without spam or open access, and Maya can hide or delete any comment (D-200).
- **Example:** a client signs in and comments "Update the launch date".

##### Workflow: Approve an agent request from your phone

- **Goal:** unblock an agent while away from the desk.
- **Steps:** the agent asks for something outside its scope (D-23); the request reaches the person at once in the app and by email, push or desktop notice (D-202); the inbox row has an Approve action (D-203); the person approves once or chooses "always allow this step" (D-46); the run continues.
- **What good looks like:** approvals are quick to see, the notice shows the item title and kind only, and it clearly says what the agent asks to do (D-205).

##### Workflow: Clear your inbox

- **Goal:** start the day with a clean inbox.
- **Steps:** open the bell in the top bar (D-203); see grouped items: mentions, approvals, invitations, failed runs; use Reply, Approve or Open on each row; the badge clears; read state syncs to the desktop app.
- **What good looks like:** everything that needs a person is in one list, and nothing important is hidden in email.
- **Example:** Maya approves two requests, replies to a mention and opens one failed run.

#### Guides

##### Guide: Comment on a note and get notified

1. Open a note, task, event, folder, database row or canvas card.
2. Write a comment; reply in the thread or to a reply; resolve it when done (D-198).
3. Type `@name` to mention a member who can open the item (D-199).
4. Turn channels on or off and choose events per channel in Settings → Notifications (D-201).
5. On a shared link, choose "can comment" (D-28); link commenters need a free account (D-234).

### How agents work in it

#### Agents read, reply and resolve comments
Agents read comments, reply in threads and resolve them inside scope, like people (D-33, D-98). An agent's reply shows it came from an agent. Every reply and resolve goes in the activity record. (D-173)

#### Agents follow comment rules
Agents comment under the same rules as people: inside scope, on items they can open, with moderation rules applied. Commenting through a public link needs a free account, and agents do not bypass that rule (D-200, D-234).

#### Agents and workflows send notices
Agents and workflows can send a notice to a workspace member through that person's chosen channels. The notice names the sender and goes in the activity record. (D-66, D-204)

#### Comments can start agent runs
A new comment can trigger an agent run; each run follows the agent's scope and approvals (D-51). **Idea:** a comments helper drafts a reply when a comment is added to a chosen note.

### Details for later stages

- Settings → Notifications layout, the mention picker and the comment look.
- Inbox layout and row actions.
- What an `@name` that is not a workspace member does: plain text.
- Exact agent and workflow notice tool names and parameters (D-195).
- **Idea:** a comments helper that drafts a reply to a new comment on a chosen note.

### What is research

Old Notifications research and old comments ideas. Not choices.

### What is an idea

- Comment reactions.
- Weekly summary emails.
- Quiet hours.
- Per-comment links that jump straight to a thread.
- Read receipts for comments.

[Open questions for Comments and notifications](Question%20log.md#comments-and-notifications) · [Back to product areas](#product-areas)

## Permissions and sharing

_Includes Publishing (Later). Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Permissions and sharing owns workspace membership, role templates and custom roles (actions, folder scopes, per-item and per-field rules), invitations, shares on items and folders, public links (view, comment, edit, off switch), what a public link shows, how rules combine, and Publishing (Later). It does not own the items themselves (their domains), comment and notice rules (Comments and notifications), agent scope and approvals (Agents), the activity record (Approvals and audit), workspace ownership and deletion (Workspace and folders), accounts and sign-in (Security, privacy and compliance), or security controls (Security, privacy and compliance). The permission list, the four template defaults, role stacking and agent roles are settled (D-274 to D-283). (D-206, D-222)

#### Sharing works at two levels
Sharing works at two levels: invite people to a workspace with a role, and share a note or folder with a person or by public link. Everything is private by default; nothing is public unless someone chooses it (D-22). A workspace belongs to one or more people, and a person can belong to several workspaces (D-14).

#### Roles are custom, with templates
**Roles** are custom, with templates. Every workspace starts with four templates: owner, admin, editor and viewer. Workspaces can make custom roles from custom permissions (D-27). Every role, including the four preset templates, is configurable in what is and is not allowed; the templates are examples that work well, not fixed roles (D-211). A custom role can cover actions (view, comment, edit, share, invite people, manage agents, manage settings), chosen folders, and per-item or per-field rules (for example "can see the budget field but not edit it") (D-37).

#### The permission list
One fixed named permission list exists, and any role can toggle each one: view, comment, edit content, share items and folders, invite and manage members, manage roles, manage workspace settings, manage agents, manage connections, manage plugins, use connections, manage and turn on workflows, import, export whole workspace, view the activity record, moderate comments. Folder scopes and per-item or per-field rules narrow where a permission applies (D-37). Ownership actions (making owners, transferring ownership, deleting the workspace) stay with owners and are never a toggle. (D-274)

#### The four templates
The four templates are starting points. Any workspace can edit them and can reset a template to its starting defaults; changes apply at once to members with that role; removing all permissions from a role is allowed, except an owner keeps the ownership powers. (D-211, D-282)

- **Owner:** starts with every permission; only an owner can make another person an owner; every workspace keeps at least one owner; owner powers can be edited like any role except making owners, transferring ownership and deleting the workspace; the workspace owner handles plan and payment when billing exists (parked, D-256). (D-275)
- **Admin:** starts with every permission except making owners, transferring ownership, deleting the workspace and changing the owner role; manages members, roles (except owner), settings, agents, connections, plugins, workflows, imports, whole-workspace export, the record and comment moderation. (D-276)
- **Editor:** starts with view, comment, edit content, share items and folders, use connections, use and chat with workspace agents, draft and test workflows, import into folders they can edit, and export items or folders they can view; no inviting, no managing roles, settings, agents, connections, plugins, live workflows, whole-workspace export or the record. (D-277)
- **Viewer:** starts with view and comment only; can comment, follow threads and resolve threads on items they can comment on; no editing, sharing, inviting, importing, exporting or seeing the activity record. (D-278)

#### Custom roles, stacking and agent roles
A custom role can be given any subset of the fixed permission list, plus folder scopes and per-item or per-field rules; a role with no view permission sees nothing; permissions apply only inside the folders, items and fields the role covers. (D-279)

A member can have one or more roles; roles stack (add together) with explicit shares, folder shares and per-item or per-field rules, and a deny still beats a grant (D-210). A role change applies at once. (D-283)

A workspace agent uses a role from the same list (a template or a custom role), and its scope narrows what the role allows; an agent role can carry any permission except ownership actions and deleting the workspace; workspace agents cannot be owners; a personal agent uses its owner's access with limits (D-23). (D-280)

#### Public link visitors are not roles
Visitors through a public link are not workspace members and have no workspace role; the link's level (view, comment or edit) sets what a visitor can do, and commenting or editing needs a free account (D-28, D-234); a link is never wider than the sharer's own access (D-207). (D-281)

#### How rules combine
A role and a share add to each other: a person gets the most access any of them gives, unless a deny rule applies. A deny always beats a grant. A narrower rule beats a wider one: a per-item rule, a field rule or a folder scope beats a folder share or a role. (D-210)

**Examples:** Sam's role lets him edit `notes/`. A folder share of `notes/launch/` with view only does not lower his edit power, but a per-item rule "view only" on `notes/launch/Pricing.md` stops him editing that note. A field rule hides the `budget` field from external editors even though a folder share allows edit. A custom role with edit power limited to `notes/` does not reach `clients/`.

#### Folder shares and scopes cover subfolders
A share or agent scope on a folder covers that folder and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise. (D-37, D-123, D-210)

#### Who can invite and who can share
Owners and admins can invite people and change roles. A custom role with the invite permission can invite people (D-37). Anyone with share permission on an item or folder can share that item or folder. Nobody can give more access than they have themselves. Public links can be made only by people with share permission. Only owners can make another person an owner or delete the workspace (Workspace and folders, D-121). (D-207)

#### Invitations
A person with permission to invite members chooses a role and sends an email invitation or creates an invite link. Pending invitations appear in the members list and can be cancelled. Recipients see the workspace name, inviter, assigned role and a plain-language summary of permissions before choosing **Accept** or **Decline** (D-208, D-384).

Email invitations require an account with the invited address verified. A new recipient can create an account and verify that address before accepting (D-383).

Invite links default to seven days and one acceptance. The inviter can choose one day, 30 days or no expiry and set a higher acceptance limit for a group. A link stops working on expiry, revocation or reaching its limit, whichever comes first (D-381, D-382).

**Check:** Create a no-expiry viewer link with two uses. After two people join as viewers, a third cannot use it. Revoke a fresh link before anyone joins and verify it stops working immediately. Forward an email invitation to an account without the verified address and verify it cannot join.

#### Public links and comments
A **public link** can allow view, comment or edit; the sharer chooses the level for each link and can turn it off (D-28). Comments on items live in Agent OS data (D-33).

A link covers the chosen note or folder, including subfolders. View reads it and stays open to anyone with the link. Comment reads and adds a comment, and edit lets a visitor change the content; to comment or edit through a link, a visitor needs a free Agent OS account, and their comments and changes show under their account name (D-234). A public link shows the title, body and embedded files. Front matter fields are hidden unless the sharer turns them on. Comments are hidden from visitors unless the sharer turns them on. History, backlinks and other notes stay hidden. The sharer sees the level and can change it or turn the link off at any time; turning it off stops access at once. (D-209, D-234)

The sharer can hide the download button for embedded images. **Check:** open the public link with the button hidden. The image still displays and unrelated files stay private. Hiding the button cannot prevent copying a visible image (D-209, D-312).

#### Shares with people, roles and groups
A share on a note or folder goes to a person, a role or the whole workspace. There are no ad-hoc groups in the base product; teams and companies stay **Later** in Security, privacy and compliance. A visitor through a public link never becomes a member. An outside collaborator joins as a member with a role. Outside guest accounts are not in the base. (D-212)

#### Publishing (Later)
Publishing is a **Later** scope row (D-81, D-165) and sits outside the base product. No product choice is made here. Public pages and sites made from workspace content stay **Ideas**: a person could pick notes, folders or a view and turn them into pages anyone with the link can read. A public link to a note stays a separate feature. (D-213)

### What it is not

- Not public by default (D-22).
- Not fixed roles. The four templates are editable examples, and every role can change in what it allows (D-211, D-282).
- Not one role only. A member can have one or more roles, and roles add together (D-283).
- Not a role for link visitors. Visitors through a public link are not members and have no role (D-281).
- Not only whole-workspace access. Single notes and folders can be shared (D-22), and nobody can give more access than they have (D-207).
- Not a way to see hidden parts through a link. Front matter, comments, history, backlinks and other notes stay hidden unless the sharer turns them on (D-209).
- Not open for anonymous comments or edits. A visitor needs a free account to comment or edit through a link (D-234).
- Not ad-hoc groups in the base product (D-212).
- Publishing is not part of the core product (D-81, D-213); it is a **Later** part of this domain (D-165).
- Publishing is not the same as sharing a single note by public link (D-28, D-209).

### How people work in it

#### Workflows

##### Workflow: Invite a teammate

- **Goal:** Sam helps edit a shared workspace.
- **Steps:** an owner invites Sam with a role; Sam signs in with their own account (D-24); Sam sees only that workspace; a custom role can limit actions and folders (D-27, D-37); any template used as a base can be changed to fit the team (D-211).
- **What good looks like:** Sam sees the right work and nothing else.

##### Workflow: Share one note with a contractor without joining the workspace

- **Goal:** a contractor reads `Pricing` and comments, without joining the workspace.
- **Steps:** share `Pricing` by public link; choose "can comment" (D-28); send the link; the contractor opens it, creates a free account or signs in (D-234), and comments under their account name; comments live in Agent OS data (D-33); turn the link off when the work ends, and access stops at once (D-209).
- **What good looks like:** the contractor sees only that note, comments come from a named account, the front matter fields stay hidden, and the link can be stopped at any time.
- **Example:** the contractor cannot open the rest of `Work`.

##### Workflow: Keep budget fields private in a shared folder

- **Goal:** outside editors work in `clients/acme/` but never see the `budget` field.
- **Steps:** share the folder with a role or person (D-22); add a field rule that hides `budget` from external editors (D-37, D-210); the deny rule beats the folder share; the folder and its subfolders are covered (D-123, D-210).
- **What good looks like:** the team edits notes normally, and the field never shows to the outside editors.

##### Workflow: Publish a page from a note (Idea — Later)

- **Goal:** share a note as a public page without sharing the whole workspace.
- **Steps:** pick a note or folder in a workspace; choose to publish it as a page; pick a layout and what to show; get a public link; edits to the note update the page; turn publishing off to take the page down. **Later Idea:** all of this; Publishing stays **Later** (D-213, D-447).
- **What good looks like:** the page is easy to read, the link can be turned off, and the rest of the workspace stays private (D-22).
- **Example:** Maya publishes `Launch plan.md` as a launch page and sends the link to testers.

#### Guides

##### Guide: Make a custom role and use it on a folder

1. Open workspace settings → Roles.
2. Start from a template (any of the four can be edited) or build a custom role: pick actions, folders and any per-item or per-field rules (D-211, D-37).
3. Preview what the role can see and do before using it (D-211).
4. Invite a person with that role, or share a note or folder with it (D-22, D-207).
5. Remember the rule order: a deny beats a grant, and a narrower rule beats a wider one (D-210).

### How agents work in it

#### Workspace agents get a role and a scope
Inside the scope they act, outside it they ask. An approval can be one time or a lasting allow for that step; scope can be updated (D-23, D-46). Owners, admins and custom roles with the right permission add workspace agents and set scopes (D-29).

#### Personal agents act with their owner's access
The owner can set limits; a personal agent never has more access than the owner (D-23). An agent also cannot share or give more access than the person it acts for (D-171, D-207).

#### People choose each agent's tools
A person adds and removes tools for each agent (D-45).

#### Public links at comment level
A visitor who comments or edits through a public link needs a free account and shows under their account name (D-234). Owners and admins can hide or delete any comment (D-200). Public link contents follow D-209.

#### Agent actions are recorded
Agent runs and access changes go in the workspace activity record (D-66).

#### Agents can draft public pages (Idea)
An agent drafts or updates a public page from workspace notes, and a person approves publishing. Agent tools for publishing stay with Publishing, which is Later (D-45, D-447). Agent changes are recorded in the activity record (D-66). Publishing stays **Later** (D-213).

### Details for later stages

- Approval and access-change screens show clearly who gets what.
- A preview of what a role can see and do before it is saved (D-211).
- A plain summary of what each role can do (D-211).
- Last owner, ownership transfer, archive and delete rules belong to Workspace and folders (D-121).

### What is research

Permissions feature research from the old map, plus old rules about agents earning access. Old rules are not decisions; the owner's model is D-23 and D-46.

### What is an idea

- Domain-based invites for companies (the **Later** company admin part of [Security, privacy and compliance](#security-privacy-and-compliance), D-81).
- Share expiry dates and passwords on public links.
- A view that lists who can see an item.
- Public pages from notes, folders or views (Publishing, Later).
- A small site with navigation and a home page.
- Custom domains and page themes.
- Embedding forms, views or images in a page.
- Publishing on a workflow or agent action.

[Open questions for Permissions and sharing](Question%20log.md#permissions-and-sharing) · [Back to product areas](#product-areas)

## Approvals and audit

_Includes Analytics (Later). Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Approvals and audit owns the approval flow and screen (requests, one-time and lasting allows, who may approve, undoing a lasting allow), the activity record (what is recorded, who can see it, retention, export, item-level activity view), and Analytics (Later). It does not own agent scopes and tool choice (Agents), who can access items and rules (Permissions and sharing), who gets notified (Comments and notifications), workspace item content (their domains), plan usage meters (Open with Q-68, D-256), or security controls (Security, privacy and compliance). (D-214)

#### Agents ask outside their scope
Agents act inside their scope without asking; outside it they must ask. Each approval can be for one time or a lasting allow for that step, and an agent's scope can be updated. A person can set limits on their own personal agent. (D-23, D-46)

#### Who sets workspace agents
Owners, admins and custom roles with the right permission can add workspace agents and choose their roles and scopes. (D-29)

#### Approvals are only for agent actions
In the base product, approvals are for agent actions outside scope. Requiring one or two people to approve a human action, for example a large folder delete, stays an **Idea**. (D-220)

#### The approval screen and who may approve
When an agent asks for something outside its scope, the request shows the exact action (tool), the item or folder, a reason if the agent gave one, and who asked. It waits until a person decides. A one-time approval covers that one action only. "Always allow this step" covers that step for that agent and can be undone later in agent settings or from the record. For a workspace agent, people who can manage agents and the person who started the run can approve (D-168); for a personal agent, its owner. Nobody can approve what they cannot do themselves: a person who cannot edit `Pricing.md` cannot approve an edit there. (D-215)

Show an inline preview when available, such as a file diff or the outgoing message. Present **Allow once** and **Deny** as the primary actions. Choosing **Always allow this step** separately shows the exact rule before confirmation (D-385, D-386).

**Check:** Preview a change to `Pricing.md` and allow it once. A second request for the same edit must still ask. Open the lasting option, inspect the rule and cancel. Verify no rule was saved.

#### Lasting allows and the rules behind them
A lasting allow is saved as an explicit rule attached to the agent, visible and undoable by anyone who can manage agents. Per-item and per-field rules (D-37) do not block a valid approval, and an approval never gives more access than the approver has. A deny rule (D-210) always blocks it, so an approval cannot override a deny. Rules that require two people to approve a sensitive action and timed approval expiry stay **Ideas**. (D-216)

#### The activity record
Each workspace keeps a full activity record: every agent run, tool action, approval, file change and sharing change is recorded with who or what did it, with filters per item. Who can see the record and how long it is kept are custom set per workspace. (D-66, D-70)

Combine text search with filters for date range, person or agent, action, item and outcome (D-387). **Check:** Filter for one agent's failed edits to `Pricing.md` this week. Exclude successful edits, other agents and entries outside the date range.

#### The record is append-only and keeps history
The record is append-only: each entry shows who or what did it, the item, the action and the time. Nobody edits or deletes an entry, not even owners. Offline changes by people and local agents queue their entries and sync together with the change, ordered by time. Deleting an item does not erase its entries (D-168 keeps agent history). A failed run or failed sync still leaves its entry. (D-217)

#### Who sees the record, and for how long
At workspace creation, owners and admins see the record; members see item-level activity for items they can open. A custom role can get the record permission. Owners can widen it to all members or narrow it. Retention is chosen in workspace settings: keep forever (default), 30 days, 90 days, 1 year or a custom number of days; a change applies to entries older than the chosen period. Agents read and search the record when the person or role they act for can see it (D-173). Personal agents acting on workspace items also go in the record. (D-70, D-218, D-438)

Before a shorter retention period removes entries, show how many entries would be removed and the date range they cover. Offer an export and wait for confirmation. Cancelling leaves the policy and entries unchanged (D-388).

#### Exporting the record
Workspace settings → Activity exports the record as readable files (CSV or JSON plus a plain-text summary) for a chosen date range and filters. An item's Activity view exports that item's entries. The full workspace export includes the record (D-57). An export contains only what the exporter can see. (D-219)

#### Analytics (Later)
Analytics is a **Later** scope row (D-81, D-165), outside the base product. No product choice is made here. Usage stats, dashboards and page views stay **Ideas**: people could see how a workspace, page, view or workflow is used. (D-221)

### What it is not

- Not a free hand for agents. Work outside the scope waits for a person (D-23).
- Not only one-time prompts. An approval can last for a step and can be undone (D-46, D-215).
- Not an override for deny rules or the approver's own access (D-216).
- Not a hidden log. The activity record is shown to people (D-66).
- Not editable. Nobody edits or deletes an entry, not even owners (D-217).
- Not for people's actions in the base product (D-220).
- Not the activity record. The activity record shows what agents and workflows did (D-66); Analytics would count and summarise use (Later, D-221).
- Not plan usage meters. Plan limits are settled (D-433); Billing and usage is not a domain for now and prices, metering screens and invoices stay parked (D-256).
- Analytics is not part of the core product (D-81, D-221); it is a **Later** part of this domain (D-165).

### How people work in it

#### Workflows

##### Workflow: Approve one step and make it last

- **Goal:** let an agent edit a file outside its folder without asking every time.
- **Steps:** the agent asks to edit `Pricing.md`; the request shows the exact action, the item and who asked (D-215); it arrives in the inbox and chosen channels (D-202, D-203); Maya approves once, or chooses "always allow this step" (D-46); the agent continues; Maya can update the agent's scope at any time (D-46), or undo the lasting allow in agent settings or from the record (D-215).
- **What good looks like:** the approval shows the exact action, only someone who could do it approves, and the lasting allow is easy to find and undo (D-215).
- **Example:** a workspace agent scoped to `notes/launch` asks to edit `Pricing.md`. Maya approves once. The activity record shows the approval and the change (D-66).

##### Workflow: Check what happened to a note

- **Goal:** see who changed `Pricing.md` and why.
- **Steps:** open `Pricing.md` → Activity; see each agent run, tool action, approval, file change and sharing change with who or what did it (D-66, D-217); filter by agent or person; export the item's entries if needed (D-219).
- **What good looks like:** a person can trace a change in a few clicks, and entries cannot be edited away (D-217).
- **Example:** the record shows "Claude Code changed the price line (approved by Maya, 10:12)" and "Sam turned off the public link".

##### Workflow: Set who sees the record

- **Goal:** keep the record private to owners and admins, kept for 90 days.
- **Steps:** An owner opens workspace settings → Activity, limits full record access to owners and admins and selects 90 days. Review the affected count and dates, optionally export, then confirm. Verify only entries older than 90 days are removed. Members still see retained activity for items they can open (D-218, D-388).
- **What good looks like:** the setting says clearly who sees the record and how long entries stay.

##### Workflow: See how a workspace is used (Idea — Later)

- **Goal:** a workspace owner sees which notes, views and workflows people use most.
- **Steps:** open a dashboard; pick a time range and filters; see views, edits and workflow runs; open a row to see the items behind a number. **Later Idea:** all of this; Analytics stays **Later** (D-221, D-447).
- **What good looks like:** numbers are easy to read, match what people did, and do not leak private items.
- **Example:** Maya checks which launch notes and boards the team opened this week.

#### Guides

##### Guide: Review the workspace activity record

1. Open workspace settings → Activity (D-66).
2. Filter by item, agent or person, or search the record if you can see it (D-173, D-195).
3. Open an approval to see the scope it covered (D-23, D-46).
4. Export the record as CSV, JSON or a plain-text summary for a date range (D-219).
5. Set who can see the record and its retention in the same settings screen (D-218).

### How agents work in it

#### Approvals and scope
Agents ask outside their scope; approvals cover one time or a lasting allow. A deny rule or the approver's own access limits what an approval can give. (D-23, D-46, D-216)

#### Activity record
Every agent run, tool action and approval is written to the activity record. The record is append-only and keeps entries after an item is deleted. (D-66, D-217)

#### Comments and the activity record
Agents read comments, reply in threads and resolve them inside scope (D-33, D-173). Agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope. (D-173)

#### Reading stats (Idea)
An agent reads stats and writes a short summary or flags unusual use, inside permissions. **Idea — Later.** (D-23, D-45, D-447)

### Details for later stages

- The approval screen: layout and how the reason is shown when the agent gives one.
- The activity record screen layout and item history presentation.
- Export layout for the record: files, columns and plain-text summary.

### What is research

Old Approvals and Audit feature research describes other tools. It is not choices.

### What is an idea

- Rules that require two people to approve a sensitive action.
- Timed approval expiry.
- Requiring approval for some human actions, for example a large folder delete.
- Page view counts for notes and public pages.
- Workspace usage stats for people, views, tasks and workflows.
- Dashboards with charts and filters.
- Exporting an analytics report.
- An agent that explains a usage trend.

[Open questions for Approvals and audit](Question%20log.md#approvals-and-audit) · [Back to product areas](#product-areas)

## Security, privacy and compliance

_Includes Admin and Security (Later), and Account and profile (D-222). Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Security, privacy and compliance owns accounts and sign-in rules (sign-in methods, two-factor, device sessions, recovery), profile details, account deletion and data download, encryption and safe key storage, abuse and spam controls, the privacy promise and data handling, policy and legal pages, compliance and data regions, and the **Later** company admin layer (SSO, provisioning, domain claims, data controls). It does not own workspace roles, sharing and links (Permissions and sharing), who sees the activity record and its retention (Approvals and audit), notification channels (Comments and notifications), first run and onboarding (Workspace and folders), or prices and limits (Open with Q-68, D-256). (D-223)

#### Everything is private by default
Nothing is public unless someone chooses it. (D-22)

#### Roles, links and agent scope
Roles can limit actions, folders and single items or fields. (D-27, D-37) Public links allow view, comment or edit, and can be turned off. (D-28) Agents act inside their scope; outside it they must ask. Approvals can be one time or a lasting allow for that step. (D-23, D-46) A personal agent never has more access than its owner. (D-23) The rules live in [Permissions and sharing](#permissions-and-sharing).

#### The activity record
Each workspace keeps an activity record with who or what did each action. Who can see it and how long it is kept are set per workspace. (D-66, D-70, D-218) The record is append-only and keeps entries after an item is deleted. (D-217)

#### An account for sign-in, workspaces and personal agents
A person has an account so they can sign in, belong to workspaces, and keep their own personal agents. A workspace belongs to one or more people, and a person can belong to several workspaces. (D-14, D-15)

#### Sign-in methods
Sign-in must be smooth and easy. Base sign-in includes email and password, Google, GitHub, Apple, Microsoft, magic link by email and passkeys. A person can add more than one method in Settings → Account and sign in with any of them. Teams can add single sign-on (SSO) later. (D-24, D-226)

#### Two-factor sign-in
Two-factor sign-in is part of the base product, optional for each person on email and password accounts: an authenticator app code or a passkey as the second step. Recovery codes are shown once to save. Turning it on asks for a code again when a new device signs in. (D-227)

#### Devices and sessions
At sign-in, **Remember this device** starts unchecked on the web and checked in desktop and mobile apps. People can change it before signing in. Remembered sessions require a fresh sign-in after 30 days (D-389, D-390).

Settings → Account lists signed-in devices and sessions (browser or app, last active, rough location if known). A person can end any session or sign out everywhere. Ending a session stops access immediately, even on a remembered device. Workspace owners and admins cannot see or end another person's sessions; they remove the member instead. A sign-in history page stays an **Idea** (D-228).

#### Recovery when someone cannot sign in
Recovery is self-service: reset the password by an email link; with two-factor on, use the saved recovery codes. Agent OS support never unlocks an account or bypasses two-factor. A workspace should keep more than one owner. (D-229)

#### Profile
A profile holds display name, an avatar (from the sign-in provider or uploaded), time zone, and an optional short bio or role title. People who share a workspace see it. There is no public profile page in the base (a public profile stays an **Idea**). A person's email is shown to workspace owners and admins for administration and to nobody else. (D-224)

#### Deleting the account and downloading data
A person can delete their account in Settings → Account. Deletion removes their profile, personal settings, personal agents, personal chats and sessions. In workspaces, their comments and activity record entries stay with the name "Deleted member" (D-217 keeps the record append-only). A person must transfer or give up workspace ownership first, and the last owner must transfer it or delete the workspace (Workspace and folders, D-121). Personal data is permanently removed within 30 days (D-442). A person can download their account data (profile, personal settings and personal agent chat history) as a file from Settings → Account; workspace content stays with the workspace export (D-57). (D-225)

#### Encryption and key storage
Model and connection keys are stored as secrets, encrypted at rest and never shown after saving, and never appear in files, chats, logs, exports or the activity record (D-175). Traffic between apps, devices and servers is encrypted in transit. Workspace content is encrypted at rest on the hosted service. End-to-end encryption for notes stays an **Idea**. Exact standards and key management are Stage 2. (D-230)

#### Notifications
Agent OS tells people about comments, approvals and invites in four channels, and each person can switch each channel on or off. (D-43, D-201) Notices never show content from an item the receiver cannot open. (D-205)

#### Abuse and spam controls
Rate limits apply to public links, comment links, invites, sign-in and hosted endpoints. The report button on library items and workspace blocks stay (D-184). Public comment links get extra limits and repeated posts can be hidden. Self-hosters can adjust limits. Exact limits are Stage 2 and NFR-04. (D-231) A visitor who comments or edits through a public link must have a free account (D-234).

#### Open source, export and offline
The whole app is open source under AGPL 3.0, and self-hosting is free. (D-16, D-48) People can export everything as open files. (D-57) Every app works offline with a full copy. (D-59)

#### Privacy promise and legal pages
Agent OS never trains models on people's content and never sells data. A self-hosted install sends nothing to the hosted service. (D-89) The hosted service provides a privacy policy, terms of service and a data-processing agreement for teams, in plain language, linked from the sign-in screen and in the app. Which laws apply is decided before public launch (D-232).

The hosted service keeps optional usage and error reports for 90 days, then deletes them. This is separate from workspace activity history (D-218, D-396). In Settings → Privacy, show a sample usage report and a local preview of the next error report before sharing it (D-397).

**Check:** With both reporting switches off, trigger a feature and an error and verify no report leaves the device. Turn error reporting on and open the preview; it must contain only the allowed fields from D-393 before anything is sent. Confirm reports older than 90 days are deleted without affecting workspace activity entries.

#### Hosted region and launch security
Use one storage region for hosted workspace data and backups at launch. Disclose the region and select it during architecture review (D-394). Before public launch, complete an independent security assessment, resolve all critical and high-risk findings and publish a security overview. A formal third-party compliance report is not required for launch; applicable legal and contractual obligations are assessed separately (D-232, D-395).

**Check:** Before launch, verify the published overview matches the assessment scope, all critical and high-risk findings are closed and workspace data and backups remain in the disclosed region.

#### Scope of this domain
**Deferred details.** Security standards and key management (Stage 2, D-230), exact abuse limits (Stage 2, D-231), and which laws apply and any future compliance reports or audits beyond the launch assessment are deferred to later stages or outside the base product (D-447). The privacy promise (D-89), encryption at rest and in transit (D-230), legal pages (D-232), one disclosed hosted region (D-394), the launch security assessment (D-395) and diagnostic retention and inspection (D-396, D-397) are settled.

#### Company admin layer (Later: Idea)
Admin and Security is a **Later** row (D-81, D-165): it is not part of the core product. It is the admin layer above permissions for companies and teams: single sign-on, user provisioning, domain claims and data controls. No product choice has been made on scope or how it works. (D-233)

### What it is not

- Not a copy of Permissions and sharing. Roles, sharing and public links live there; this domain covers account safety, data protection, legal pages and abuse.
- Not company controls in the base product. Company controls such as SSO, user provisioning and domain claims are the **Later** part of this domain (D-81, D-233).
- Not workspace permissions and sharing. Roles, sharing notes and folders, public links, agent scopes and approvals live in [Permissions and sharing](#permissions-and-sharing) (D-22, D-27, D-28, D-37).
- Not settled on which laws apply, future compliance reports or audits, or exact security standards. A separate compliance report is not required for launch (D-395).
- Not a separate Account and profile domain. Account, profile, sign-in and personal agents live here (D-222, D-223).
- Not open comment links. A visitor needs a free account to comment or edit through a public link; view links stay open to anyone (D-234).
- Not a support back door. Agent OS support never unlocks an account or bypasses two-factor (D-229).

### How people work in it

#### Workflows

##### Workflow: Sign in for the first time

- **Goal:** get into Agent OS with as little friction as possible.
- **Steps:** sign in with Google, GitHub, Apple, Microsoft, email and password, a magic link or a passkey (D-24, D-226). Accepting an invitation opens the invited workspace directly (D-295). New workspace creators follow [first-run setup](#workspace-and-folders) and can skip connecting an agent (D-47).
- **What good looks like:** one or two clicks from sign-in to a useful workspace.
- **Example:** Maya clicks "Continue with Google" and lands in first-run setup.

##### Workflow: Protect an account with a second step

- **Goal:** a stolen password alone does not open the account.
- **Steps:** turn on two-factor sign-in in Settings → Account (D-227); choose an authenticator app code or a passkey as the second step; save the recovery codes shown once (D-227); open Settings → Account to see devices and sessions; end a session on a lost device (D-228).
- **What good looks like:** a person sees every device that is signed in and can end any session; a new device asks for a second step.
- **Example:** Maya loses her laptop. She opens Settings → Account on her phone, sees the laptop session and ends it.

##### Workflow: Recover a lost sign-in

- **Goal:** get back in when the password is forgotten.
- **Steps:** reset the password by the email link (D-229); if two-factor is on, enter a saved recovery code (D-229); if every method is lost, a workspace owner removes the member and invites them again (D-229); Agent OS support cannot unlock the account.
- **What good looks like:** recovery works without support, and a lost phone does not lock a workspace out because another owner exists.

##### Workflow: Comment on a public link

- **Goal:** let a client comment on a shared note without joining the workspace.
- **Steps:** the sharer sends a link with "can comment" (D-28); the client opens it and creates a free account or signs in (D-234); the client comments, and the comment shows under their account name; comments live in Agent OS data (D-33); owners and admins can hide or delete any comment (D-200); the sharer turns the link off when done, and access stops at once (D-209).
- **What good looks like:** comments arrive from named accounts, spam is rare, and the link can be stopped at any time.
- **Example:** a contractor creates a free account, comments "Change the second price" on `Pricing`, and Maya replies and resolves the thread.

##### Workflow: Keep a client's work private

- **Goal:** a contractor sees one note, and nothing else in the workspace.
- **Steps:** create the workspace; it is private by default (D-22); invite only the people who need it with a role limited to chosen folders or fields (D-27, D-37); share one note by public link with view or comment only, and turn the link off when the work ends (D-28, D-209); give agents only the scope and tools they need (D-23, D-45).
- **What good looks like:** a person can see who can open an item and stop access; no item is public unless chosen.
- **Example:** a contractor opens the link to `Pricing` and comments under their account name. They cannot open the rest of `Work`. The link is turned off after the review.

##### Workflow: Enforce company sign-in and manage accounts (Idea — Later)

- **Goal:** a company controls who can join and how they sign in.
- **Steps:** a company admin connects its sign-in provider (single sign-on); it claims the company domain; new people get accounts and roles automatically; the admin sets data controls and can remove access. **Later Idea:** all of this; the company admin layer stays **Later** (D-233, D-447).
- **What good looks like:** people sign in with the company account, access follows roles, and one owner stays in control.
- **Example:** Sam's company requires single sign-on for its `Work` workspace and removes a contractor's access when the contract ends.

#### Guides

##### Guide: Sign in with email and password

1. Choose email.
2. Enter your email and password, or create the account.
3. Confirm your email if asked.
4. Add a second sign-in method in Settings → Account (D-226).

##### Guide: Check who can open a note

1. Open the note.
2. Open Share.
3. See who in the workspace has a role that can open it (D-27, D-37).
4. See any person shares and public links, with the level (view, comment or edit) and an off switch (D-28).
5. See which agents have a scope that includes the note (D-23).
6. Check the activity record for sharing changes (D-66, D-70).

##### Guide: Delete your account

1. Transfer or give up any workspace you own first; the last owner must transfer the workspace or delete it (D-121, D-225).
2. Open Settings → Account and choose Delete account.
3. Choose whether to download your account data first (D-225).
4. Confirm; your profile, personal settings, personal agents, personal chats and sessions are removed (D-225).
5. Your comments and activity entries stay as "Deleted member" (D-217, D-225).

### How agents work in it

#### Agents act with their owner's access
Personal agents belong to the account and act with their owner's access, never more, and the owner can set limits. (D-15, D-23)

#### Agents never sign in as a person
Agents never sign in as a person and never get a person's login session. Keys are stored as secrets and never shown. A person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once. (D-175)

#### Workspace agents ask outside their scope
Workspace agents get a role and scope; outside it they ask. Approvals can last for a step. (D-23, D-46)

#### Every agent action is recorded
Every agent run, tool action, approval and sharing change is written to the activity record. (D-66) Who can read it and how long it is kept are set per workspace. (D-70) Agents can search and read the record when the person or role they act for can see it, inside scope. (D-173)

#### Company controls on agents (Idea)
Company admins could limit what agents may do across the workspace. **Idea — Later.** (D-23, D-447)

#### Agent security rules
Plugin access is shown before install and limited to the permissions a person approved; one plugin cannot read another plugin's data or any key (D-178, D-180). Keys for models and connections are stored as secrets and never shown (D-175); agents can read the activity record when the person or role they act for can see it (D-173). Personal agents never have more access than their owner (D-23).

### Details for later stages

- Exact security standards and key management (Stage 2, D-230).
- Exact rate limits and spam detection details (Stage 2, D-231).
- The sign-in screen, the Settings → Account layout, the two-factor setup flow, the device list and recovery codes screens.
- Exact legal page wording and where they are linked (D-232).
- A safety settings page for the workspace: who sees the activity record, how long it is kept, and public link controls.
- Which extra sign-in methods need more setup than others.

### What is research

No research notes for this domain. Related old research: Admin and Security, Account and Profile and Permissions. They are not choices.

### What is an idea

- A public profile page with a web address (D-224).
- A sign-in history page (D-228).
- End-to-end encryption for notes (D-230).
- Company data controls and retention rules (Later).
- An admin console for a company's workspaces (Later).
- Encryption choices, such as encryption at rest and end-to-end encryption for notes.
- Additional hosted data regions beyond the one disclosed launch region (D-394).
- Future compliance reports or audits beyond the required launch security assessment (D-395).
- Abuse rate limits and spam detection beyond the base controls.

[Open questions for Security, privacy and compliance](Question%20log.md#security-privacy-and-compliance) · [Back to product areas](#product-areas)

## History and Restore

_Last mapped: 2026-12-25._

### What it is

#### What this domain owns
History and restore owns versions (every change as a named version with a message, who and when), the History panel (timeline, diff, compare, restore), branches and merges, deleted file recovery, what history covers, retention and space, who can see and restore history, and how live edits become versions. It does not own the conflict stop-and-pick rule and offline sync (Workspace and folders), the activity record (Approvals and audit), export files (Import, export and migration), backups (Later in Import, export and migration), live collaboration itself (Editor), or file formats (their domains). (D-235)

#### Every change has a named version
Full file history works like Git: every change has a named version with a message, and people can branch and merge (D-58). Notes and files are real files in folders (D-13).

#### What history covers
History covers workspace cloud folders and synced local folders. For a local Git repo, its commits are the versions and its branches are the branches, and pushing, pulling and merges follow Git (D-243). Other local folders (Google Drive, Dropbox, plain folders) get Agent OS versions, stored in Agent OS history storage separate from the user folder (D-236, D-402). Binary files keep versions too, shown as "binary file" with size instead of a text diff. History for app data such as views, comments and chats stays an **Idea** (the activity record covers actions, D-66).

#### Branches: scope and switching
A branch is a named line of work for the whole workspace. The main line is called `main` and cannot be deleted. A person can create, switch, merge and delete branches from the History view. The branch a person views is their own choice. Merging needs edit access on the changed files. Agent scopes stay by folder and do not change per branch. (D-237)

When deleting a branch with changes not merged into `main`, show those changes and offer merge or export. Delete the branch only after explicit confirmation (D-401).

#### Overlapping changes stop for a person
When two changes to the same file overlap, sync stops and a person picks a version; nothing is overwritten automatically (D-52). Changes that do not overlap merge on their own (D-120). While people edit online, their edits merge in real time (D-105); D-52 governs offline and sync conflicts and branch merges (D-105).

#### How live edits become versions
While people edit together online, live changes merge in real time (D-105). A version is saved at natural points: when a person pauses editing, closes the note, makes a named save, on a sync, or when an agent finishes a change. It is not one version per keystroke. Every version names who or what made the change, and a named save makes a version at once. (D-239)

#### History offline and on sync
Offline changes make versions on the local copy and sync together with the change. When two copies sync, changes that do not overlap merge on their own (D-120) and overlapping ones stop for a person (D-52). Each merge makes a version with a message. History works offline from the local copy (D-59). (D-242)

#### Who can see and restore history
A person can see history for items they can open, checked when they open it. In diffs, fields they cannot see stay hidden per field rules (D-37). Restoring a file needs edit power on that file; restoring a whole folder needs edit power on that folder; merging a branch needs edit power on the changed files. A person cannot see versions of items outside their role scope (D-37). Agents follow the same checks inside scope (D-23, D-171). (D-240)

#### Deleted files and the link to the activity record
A deleted file appears in the History view of its folder with who deleted it and when, and can be restored (D-58). Versions show the activity record entry that caused them when there is one, for agent and workflow changes (D-66). An item's History view links to its Activity view and back. (D-241)

#### Retention and space
History keeps all versions by default. A workspace can set history retention in workspace settings: keep forever (default), 30 days, 90 days, 1 year or a custom number of days, always keeping the latest version. History storage counts toward plan storage (D-61, D-433, D-438). Deleting a file keeps its history until retention removes it, so it can be restored. (D-238, D-442)

For non-Git local folders, keep versions in Agent OS history storage separate from the user folder. Follow workspace sync and retention rules and show space used in Settings → Storage. Exact storage format and location are Stage 2 (D-402).

Before a shorter retention period removes versions, show how many versions and which date range each affected folder loses. Offer a history export and require confirmation. Always keep the latest version (D-238, D-404).

#### Local Git repositories
In a local Git repo, commits are the versions, branches are the repo's own branches, and switching, pulling, pushing and merging are Git operations. Agent OS never rewrites history or force-pushes. When a Git merge conflicts, Agent OS shows the same pick view as for other conflicts (D-52) where it can, and otherwise the person resolves it in Git. (D-243)

#### Agents change workspace files
Agents in the cloud and local agents through the helper app change workspace files (D-35, D-42). Agents stay in scope and every change is in the activity record (D-66, D-23, D-46).

#### Export covers everything as open files
Export covers everything as open files (D-57). A full workspace export includes the version history of workspace folders as a Git bundle alongside the readable files, so people keep their history when they leave; content-only and single-item exports leave history out; for a local Git repo, history stays in the repo. (D-245)

#### History panel, versions and comparison
History is part of every workspace. Each save or sync creates a version of a file with a message: a person can write one, or Agent OS writes one such as "Edit `Pricing.md`" or "Agent: update pricing page" when an agent changes the file (D-58, D-239, D-400).

A History panel shows versions of a note, a folder or the workspace as a timeline, with who or what made the change, when, the message and a diff. Filter by person, agent or workflow, date range, branch and file or folder. Search within version messages (D-405). Open any version, compare any two versions through changed files and line diffs, and restore one. Text files also offer a side-by-side comparison (D-398).

Restoring a file creates a new version with the restored content and a message naming the source version. Older and newer versions stay (D-399). To restore a folder, preview the files to restore, bring back or remove. On confirmation, make the folder match that version, record new versions for each change and keep removed files recoverable in history (D-403). People with edit access can use **Save version** in the file menu or History panel and add an optional message; automatic versions continue at the points in D-239 (D-400). They can later edit that message without changing file content; the version shows **edited** (D-406).

Create a named branch to try a big change, switch between branches and merge one back. When branches change the same lines, the person picks which change to keep, as in D-52.

**Check:** Compare two non-adjacent versions of a folder and verify only changed files appear. Restore the older version. Verify a new version names the source, and both earlier and later versions remain. Preview a folder restore that removes a later file and brings back a deleted one; cancel and verify nothing changes, then confirm and recover the removed file from history. Save a named version before an agent edit and verify both it and the automatic versions appear. Edit its message and verify the content does not change and "edited" appears. Filter to one agent on a branch, then delete a branch with unmerged changes; verify merge and export are offered and nothing is deleted without confirmation.

### What it is not

- Not a simple undo stack. Versions are named, kept with a message, and can be branched and merged (D-58).
- Not silent overwriting. Conflicts and overlapping merges wait for a person (D-52).
- Not a separate backup product. Backups and Transfers is a **Later** part of [Import, export and migration](#import-export-and-migration) (D-81, D-165).
- Not only for people. Agent and workflow changes are versions too (D-66, D-58).
- Not one version per keystroke (D-239).
- Not a rewrite of Git history. Agent OS never force-pushes (D-243).
- Not history for app data in the base product. Views, comments and chats history is an **Idea**; the activity record covers actions (D-236, D-66).

### How people work in it

#### Workflows

##### Workflow: Undo a bad agent edit

- **Goal:** put `Pricing.md` back the way it was before an agent changed it.
- **Steps:** the agent edits `Pricing.md`; the change shows as a new version with who or what did it, the message and a diff (D-58, D-66); Maya opens History on the note and reads the diff; she picks the version before the change and clicks Restore; Agent OS writes the old content as a new version on top with a message naming the source version (D-399); the file on disk is back, and the agent's version stays in history (D-58).
- **What good looks like:** the old content is back, nothing is lost, and the restore is recorded (D-58, D-66).
- **Example:** Maya restores `Pricing.md` after an agent rewrites a price by mistake.

##### Workflow: Try a big rewrite on a branch

- **Goal:** rework the launch notes without touching the main files until ready.
- **Steps:** open History and click New branch, name it `pricing-rewrite` (D-58, D-237); the branch covers the whole workspace (D-237); edit notes or let a helper work on the branch; compare the branch with `main` using version comparison (D-398); when happy, merge the branch (D-58); if not, leave or delete the branch and the main files are unchanged. Before deleting unmerged work, review the changes and choose merge or export (D-401).
- **What good looks like:** the main folder stays safe while the new work is on its own line (D-58).
- **Example:** Maya tries a new pricing page on a branch, runs checks with an agent, then merges it.

##### Workflow: Merge a teammate's branch

- **Goal:** bring Sam's branch into the shared folder.
- **Steps:** Sam works on `feedback-form` and asks Maya to merge (D-58); Maya opens the merge view and sees the changes; where both branches changed the same lines, Agent OS stops and asks which to keep (D-52); Maya picks, finishes the merge, and a merge version is recorded (D-58); the folder now has both sets of changes.
- **What good looks like:** changes that do not overlap merge on their own, and overlapping lines wait for a person (D-52, D-58, D-120).
- **Example:** Sam adds a section to `Launch plan.md`; Maya edits another part. Both changes merge; a conflicting price line waits for Maya to pick.

##### Workflow: Find what an agent changed last week

- **Goal:** see every file an agent touched on Tuesday.
- **Steps:** open History for the workspace or folder; filter by person, agent or workflow, date range, branch and file or folder (D-405); click a version to see the diff (D-58); follow the link to the matching activity record entry (D-66, D-241); restore any file from there (D-58).
- **What good looks like:** people can see and undo what agents did, inside a person's permissions (D-66, D-74, D-240).
- **Example:** Maya filters History by "agent: notes helper" and Tuesday; she sees three files and keeps two changes.

##### Workflow: Recover a deleted file

- **Goal:** bring back a note someone deleted by mistake.
- **Steps:** open History for the folder; the deleted file shows with who deleted it and when (D-241); open it and click Restore (D-58); it comes back as the latest version.
- **What good looks like:** deleted files are easy to find and restore until retention removes them (D-238, D-241).

#### Guides

##### Guide: Restore a note to an earlier version

1. Open the note and click History (D-58).
2. Read the version list: date, who or what, message (D-58).
3. Click a version to see it, then compare it with another version or the current file (D-398).
4. Click Restore (D-58).
5. Confirm. Agent OS creates a new version with the restored content and a message naming the source version (D-399).
6. Check the note. The restore is a new version; older and newer versions stay (D-399).

##### Guide: Set history retention

1. Open workspace settings → History (D-238).
2. Choose keep forever (default) or drop versions older than a chosen period; the latest version is always kept (D-238).
3. Review the affected version count and date range for each folder. Optionally export history (D-404).
4. Confirm; removed versions cannot be restored after that.

### How agents work in it

#### Agents record changes and save versions
Every agent file change is recorded in the activity record (D-66). Agent changes create a named version in history with a clear message (D-58, D-244). An agent can save a named version before a large edit inside its edit scope without asking; outside scope it needs approval (D-407).

#### Agents read history and restore inside scope
Agents can read history and explain changes inside their scope. An agent can restore a file inside its scope without asking and needs approval outside it (D-23, D-46, D-215). (D-244)

#### Agents branch, compare and merge
An agent can create a branch, work on it and propose a merge (D-58, D-237). Merging changes into files outside its scope needs approval (D-244). Merges that overlap need a person (D-52). Agents never force-push or rewrite history (D-243, D-244).

#### Agent history ideas
- **Idea:** one-click "undo this agent run" that restores every file the run changed (D-58, D-66).
- **Idea:** an agent that writes release notes from the versions since the last named version.

#### Agent version tool details
**Stage 5:** the exact agent history tool names and parameters (D-45, D-171, D-244, D-446).

### Details for later stages

No product choices remain for this domain.

**Deferred details:** Stage 4 settles exact branch menus, labels, retention preview wording and how removed versions are shown (D-237, D-238, D-404). Stage 5 settles exact agent history tool names and parameters (D-244).

### What is research

The old History and Restore feature research describes version history in other tools. It is not a choice. Related old research: Files and Sync.

### What is an idea

- Named milestones or releases across a workspace.
- History for app data too, such as views, forms and chats.
- A branch per task or per agent run.
- Linking a branch to a task, so the task shows the work in progress.
- One-click "undo this agent run".
- An agent that writes release notes from versions.

[Open questions for History and Restore](Question%20log.md#history-and-restore) · [Back to product areas](#product-areas)

## Import, export and migration

_Scope: Core (D-81, D-79). Includes Import and Migration, Export, and Backups and transfers (Later). Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Import, export and migration owns importers (tools, steps and field mappings), where imports land, the import preview and report, export (scopes, formats, zip layout, download), migration help (open files and field mapping), and Backups and transfers (Later). It does not own connecting or syncing local folders (Workspace and folders), file formats and their content (their domains), versions and branches (History and restore), who can open items (Permissions and sharing), the activity record (Approvals and audit), the first-run screen itself (Workspace and folders runs the first run; this domain provides the import step), plan limits (Open with Q-68, D-256), or outside tools that connect through plugins (Connections and plugins). (D-246)

#### Guided importers cover every major tool
Guided importers cover every major tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs and more. People can also connect outside cloud drives and folders instead of importing. First run includes an import step. Import brings content in; export sends content out. (D-56, D-19, D-30, D-47, D-57)

Base guided importers cover Obsidian, Notion, Evernote, Apple Notes and Google Docs, plus CSV, JSON and Markdown folders. More tools such as Trello, Asana, Jira, Keep, Bear and Craft stay **Ideas**. Plugins can add importers using the same preview, report and permission checks (D-80, D-178, D-180, D-253, D-416).

#### Imported notes stay real files
Imported notes become real files in a folder. Fields come in as front matter at the top of each note. Tags live in front matter. Links work two ways — standard Markdown links and wiki links — and Agent OS updates both when a note is renamed or moved. Attachments and images are copied into the workspace folder and linked with standard Markdown links. (D-13, D-38, D-63, D-62, D-68)

When a link target is not imported, keep the link text as plain text and list the missing target in the import report (D-408).

#### Who can import and where imports land
A member can import into any folder they can edit. A custom role can be given or denied import power (D-274). An agent can import only inside its scope. An import creates new files and never overwrites existing notes unless the person asks. Importing the same tool again defaults to a new dated folder. (D-247)

#### Importing note checklists
Convert plain checkboxes in imported notes to linked tasks, preserving completion and indentation. Each nested checkbox creates an independent task. Indentation does not create parent-child relationships (D-317, D-321). Reconnect links to exported tasks instead of creating a task for each reference. Preserve local checklist steps in task bodies (D-133, D-318, D-320).

Before confirmation, show the number of new tasks, how many are complete and sample tasks (D-324). For example, a note with one unchecked checkbox and two checked boxes nested beneath it previews three new tasks, two complete. After import the note retains its outline and all three tasks are independent.

**Check:** Import two notes with one checked and one unchecked plain checkbox between them, plus two links to the same exported task. Expect three task records. Export and reimport into a fresh workspace. Verify the count, links and completion states match.

#### How an import runs
A person picks the tool, connects it or uploads an export file, reads a preview of what comes in (notes, folders, attachments, tags, links, databases, fields), picks a target folder (default `imports/<tool>-<date>/`, or root if they choose), and starts. The import runs in the background with progress, can resume after a network loss, and ends with a report listing imported items, skipped items, broken links and unmatched fields. Past imports are listed with what came in. (D-248)

Delete uploaded files and temporary extracted data when the import finishes, is cancelled or is abandoned. Keep only the report and import settings. The exact abandoned-import timeout is Stage 2 (D-412). **Check:** Start an upload import, cancel it and verify the upload and temporary data are gone while the report remains. Finish another import and verify the same cleanup.

Every import run appears in the activity record with its source tool, target folder, counts and report. Agents with import permission can start imports inside their scope; outside scope they need approval (D-23, D-45, D-66, D-414). **Check:** Run an import and verify the activity entry matches its source, destination, counts and report. Verify an agent can start one inside its scope and must ask outside it.

#### How databases import
In the preview, each database becomes a full Agent OS database view. Its entries import as note rows (Markdown files with fields in front matter) by default, and the person can choose app-data rows instead. Select options are kept. Matched relations become link fields pointing to imported rows; unmatched targets appear in the report (D-254, D-409).

**Check:** Import linked notes with one missing target and a database with matched and unmatched relations. Verify missing link text stays plain text, the matched relation opens its imported row, and the report lists both missing targets.

#### Export covers everything as open files
Export covers everything as open files: folders and databases as Markdown, CSV, `.ics` and zip; app data (chats, views, comments, roles) as readable files; and a one-click workspace download. People can also choose to export content files only, or single items. (D-57)

Notes and files are real files in folders, and app data such as views, chats, comments, sharing rules and accounts live in Agent OS data. Calendar events are `.ics` files. Fields live in front matter at the top of notes. Comments live in app data. Every workspace keeps an activity record. (D-13, D-21, D-38, D-33, D-66)

The whole app is open source under AGPL 3.0, and self-hosting is free. Roles are custom, with templates, and agent chats come in three depths people choose; an export writes both as readable app data. (D-16, D-48, D-27, D-60, D-56, D-57)

#### What an "everything" export includes
A full export includes all workspace cloud folder files, attachments, events, databases, app data (chats, views, comments, roles and the activity record as readable files) and the history as a Git bundle (D-245). It leaves out files in connected local folders that live on other drives (they stay there), deleted items no longer in history (D-238), and anything the exporter cannot see. (D-238, D-249)

#### Who can export and agent exports
A whole-workspace export needs export permission: owners and admins by default, and a custom role can get it. Exporting a folder or item needs view access to it. An agent can prepare an export for a person only inside that person's permissions and never more (D-171, D-207), and agent export runs go in the activity record (D-66). A personal agent never exports more than its owner. (D-250)

#### How app data is written in an export
The person chooses the format for each kind of data where more than one way is possible. Defaults: Markdown for chats, comments and notes; JSON or CSV for structured data such as views, roles, settings and the activity record. Comments and chats on items outside the exporter's access are left out. Each export zip has a `README.md` that explains the layout. (D-251)

Exporting a saved database view as CSV defaults to the view's visible columns, filters and sort. The person can choose to export the full database instead (D-411). **Check:** Filter and sort a board, export CSV and verify it matches the visible rows, columns and order. Choose full database and verify all rows appear.

#### Export mechanics and source changes
An export takes a point-in-time snapshot when it starts, so edits made during a long export do not break the zip and agents are not paused. A single note or folder export keeps relative links working after unpacking (D-62, D-68). A download link lasts a short time. Large exports run in the background. (D-252)

Every export scope is available on phones. Large exports run in the background and notify the person when ready (D-410).

Import is available at the end of setup, on workspace home and in Settings → Import. Imported files can be edited, moved and deleted like other files (D-293, D-413).

Export lives in Settings → Export and in the menu of a note, folder, view or database. A workspace export is one zip file with a clear folder layout and a README file explaining what is inside. A progress screen shows what is packed (D-251, D-252, D-413).

#### Backups and transfers (Later)
Backups and Transfers is a **Later** row (D-81, D-165) and sits outside the base product. No product choice is made here. Scheduled backups, restore points, moving a workspace and backups to cloud drives stay **Ideas**. (D-255)

### What it is not

- Not a one-way lock-in. Imported notes are plain files that export again as open files (D-13, D-57).
- Not the same as connecting a folder. A local folder stays in its own drive and syncs (D-19, D-30); an import makes a copy in a workspace folder.
- Not the same as export. Export sends content out (D-57); import brings content in (D-56).
- Not only for new users. A person can import into a workspace at any time (D-56).
- Not a backup service in the base product. Backups and Transfers is a **Later** part of this domain (D-81, D-255); export is a download a person starts (D-57).
- Not History and Restore. History works like Git with named versions, branches and merges (D-58); see [History and Restore](#history-and-restore).
- Not a database dump only. Files come out as open formats: Markdown, CSV, `.ics` and zip (D-57).
- Not a locked format. Any editor can open the notes; spreadsheets open the CSV; calendars open the `.ics` files (D-13, D-21, D-57).
- Not one format only. The person chooses the format for each kind of data where more than one way is possible (D-251).
- Not only the whole workspace. Single items and content files only are part of export (D-57).
- Not public by default. Nothing is public unless someone chooses it (D-22).
- Not overwriting by default. An import creates new files unless the person asks (D-247).

### How people work in it

#### Workflows

##### Workflow: Bring an Obsidian vault in

- **Goal:** move a vault of notes, links and images into Agent OS.
- **Steps:** open Settings → Import and pick Obsidian (D-56, D-253); upload the vault zip or connect the vault folder (D-19); preview shows notes, attachments and tags; pick target folder `Obsidian/`; run the import; notes become Markdown files with front matter fields kept (D-13, D-38); wiki links stay working as wiki links (D-62); attachments copy into `attachments/` and links point to them (D-68); the report lists any links it could not match (D-248).
- **What good looks like:** notes open in Agent OS and VS Code, links work, and the vault folder is unchanged.
- **Example:** Maya imports `second-brain/`. The 320 notes, 40 images and tags arrive, and the report shows two links to missing notes.

##### Workflow: Move a Notion workspace

- **Goal:** bring pages, databases and relations from Notion into one workspace.
- **Steps:** pick Notion in Settings → Import (D-56, D-253) and connect or upload the export; preview lists pages and databases; pages become Markdown notes in `Notion/`; each database becomes a full database view (D-254); entries import as note rows with fields in front matter by default, or as app-data rows if the person chooses (D-254); choices for select fields keep their options (D-39); matched relations become link fields and unmatched targets are listed in the report (D-409); the report lists anything that needs a hand (D-248).
- **What good looks like:** pages read as normal notes and databases show as tables and boards (D-36).
- **Example:** Sam imports a project tracker. The `Projects` database arrives with `status`, `due` and `owner` fields, and the board groups by `status`.

##### Workflow: Import Google Docs and Apple Notes

- **Goal:** bring writing and quick notes into folders.
- **Steps:** pick Google Docs or Apple Notes (D-56, D-253); connect the account or upload the export (D-73); each document becomes a Markdown note with images copied to the workspace (D-68); pick a target folder; run the import in the background and read the report (D-248).
- **What good looks like:** formatting stays close to the original, and images show in any editor (D-64, D-68).
- **Example:** Maya imports 12 Google Docs into `Docs/`. Headings, lists, tables and images come in; one embedded spreadsheet lands as a file in `Docs/files/`.

##### Workflow: Connect instead of copy

- **Goal:** keep a Google Drive or GitHub folder where it is.
- **Steps:** connect the drive or repo as a folder (D-19, D-30); notes and files from all folders show together (D-30); people who want a copy in the cloud folder use Import instead (D-56).
- **What good looks like:** a person picks between keeping the folder connected or importing a copy, and knows the difference.
- **Example:** Maya connects her GitHub repo `pricing-site` as a folder; she imports her old Notion notes as a copy.

##### Workflow: Download a whole workspace

- **Goal:** keep a full copy of everything in one download.
- **Steps:** open Settings → Export and pick "Everything" (D-57); click Download workspace (D-57); the export takes a snapshot at the start (D-252); the zip packs the workspace files (notes, attachments, events, files), app data (chats, views, comments, roles, activity record) as readable files and the history as a Git bundle (D-245, D-249); choose the format for each kind of data where more than one way is possible (D-251); open the zip and read `README.md` first (D-251); check `notes/`, `attachments/`, `events/`, `databases/` and `app/`.
- **What good looks like:** the zip opens on any computer, notes open in any Markdown editor, and app data is readable without Agent OS (D-13, D-57).
- **Example:** Maya downloads `work-workspace-2026-12-22.zip`. It holds `Launch plan.md`, `attachments/launch-banner.png`, `events/Dentist.ics`, `databases/Projects.csv`, `app/chats/` with her agent chats as Markdown files, and the history bundle.

##### Workflow: Export one note or folder to share

- **Goal:** send a note and its images to someone outside Agent OS.
- **Steps:** open the note or folder menu and pick Export (D-57); choose Markdown with attachments; Agent OS packs a small zip and keeps links between the files working (D-252); send the zip; the other person opens it in any editor (D-13, D-68).
- **What good looks like:** the note opens with its images, and no other workspace content is in the zip (D-57).
- **Example:** Maya exports `Launch plan.md` with its `attachments/` to send to a contractor.

##### Workflow: Move from Agent OS to another tool

- **Goal:** leave with all content in open formats.
- **Steps:** export everything as files (D-57, D-249); choose the format for each kind of data (D-251); open the notes folder in Obsidian or VS Code (D-13); open `databases/*.csv` in a spreadsheet (D-57); open `events/*.ics` in Apple Calendar, Google Calendar or Outlook (D-21); read `app/` files as text for chats, views, comments and roles (D-57).
- **What good looks like:** no format needs Agent OS to open.
- **Example:** Sam moves a research project to Obsidian using the files-only export (D-57).

##### Workflow: Export a database or view

- **Goal:** get a table of tasks or rows for a report.
- **Steps:** open the database or saved view (D-36); pick Export and choose CSV (D-57, D-251); the CSV has one row per item and a column per field; note rows keep their fields in front matter too (D-38); open the CSV in a spreadsheet.
- **What good looks like:** the CSV matches what the view shows, including filters and sort, with an option for the full database (D-411).
- **Example:** Maya exports the "Launch work" board as CSV and sends it to her accountant.

##### Workflow: Restore from a backup (Idea — Later)

- **Goal:** get a workspace or folder back after a bad change or loss.
- **Steps:** pick a backup or time; choose a workspace, folder or item to restore; restore it to a new folder or over the old one; conflicts or overlaps wait for a person (D-52). **Later Idea:** all of this; Backups and transfers stays **Later** (D-255, D-447).
- **What good looks like:** nothing is overwritten silently, and a person sees the changes before restore.
- **Example:** Maya restores `Launch plan.md` from yesterday's backup after an agent removes a section.

#### Guides

##### Guide: Import your notes step by step

1. Pick Import on workspace home, at the end of first run, or in Settings → Import (D-293, D-413).
2. Pick the tool: Obsidian, Notion, Evernote, Apple Notes, Google Docs, or CSV, JSON or Markdown folders (D-253); plugins can add more (D-80).
3. Connect the account or upload the export file (D-19, D-73).
4. Read the preview: what comes in, and what does not.
5. Pick the target folder and start the import; it runs in the background (D-248).
6. Watch progress, then read the report. Open two or three imported notes to check them.
7. Fix or remove anything the report lists (D-62).
8. Agent OS deletes the uploaded file and temporary extracted data when the import finishes, is cancelled or is abandoned; only the report and settings remain (D-412).

##### Guide: Export your workspace

1. Open Settings → Export (D-57).
2. Pick what to export: everything, content files only, or chosen folders and items (D-57).
3. Pick formats for each kind of data where more than one way is possible; defaults are Markdown, CSV, JSON, `.ics` and zip (D-57, D-251).
4. Click Export; it takes a snapshot at the start and runs in the background (D-248, D-252).
5. Download the zip when it is ready; on a phone, wait for the completion notice if it runs in the background (D-252, D-410).
6. Open the zip and check the README, a note, an image and one app data file (D-57).

### How agents work in it

#### Imported notes are normal files
Imported notes are normal files, so agents read and edit them inside their tools and scope. Changes go in the activity record. (D-13, D-23, D-45, D-66) An agent can import only inside its scope. (D-247)

#### Agents help after an import
The import report offers optional agent actions: fix broken links, suggest tags and folders, add front matter, propose a view or database, and write a change summary. Nothing runs automatically; every action follows the agent's tools, scope and approvals (D-23, D-45, D-46, D-415). **Check:** Choose fix broken links from a report and verify the agent acts only inside scope and asks outside it. Before choosing an action, verify no files changed.

An agent can turn loose imported notes into a view or database by proposing fields; the person chooses whether to create it (D-36, D-38, D-415).

#### Plugins can add importers
People and agents can add importers through plugins. Plugin importers use the same preview, report and permission checks and receive only approved permissions and connections (D-80, D-178, D-180, D-253, D-416).

#### Agent chats export as readable files
Export covers agent chats as readable files along with other app data. (D-57, D-251)

#### Agents can prepare an export
An agent can prepare an export for a person only inside that person's permissions and never more (D-57, D-171, D-207, D-250). Export runs by an agent go in the activity record (D-66). A personal agent never exports more than its owner (D-23).

#### Agents can add an export summary
When an agent prepares an export, it can add an optional, clearly named summary file describing what was included and the formats used. It must not name or describe inaccessible items; it may only note that permissions excluded some content (D-250, D-251, D-417). **Check:** Have an agent prepare an export containing restricted items. Verify the summary names only included content and formats, does not describe restricted items, and the standard README remains.

#### Agents and backups (Idea — Later)
**Idea — Later:** an agent could run a backup or restore through tools, with a person's approval (D-45, D-46, D-255, D-447). Agent runs and changes are recorded in the activity record. (D-66)

#### Ideas and open items
- **Idea:** an agent that maps fields from an old tool to the workspace's own fields and views before import.
- **Idea:** scheduled sync from another tool as a "live import" (see [Connections and plugins](#connections-and-plugins)).
- **Idea:** an agent that packs a project folder into a zip, or writes a report from a database export.

### Details for later stages

- The exact import screen layout and per-tool options such as keeping folder structure or converting link styles (D-62, D-68; Stage 4).
- The exact export screen layout, format picker and zip folder names (D-251; Stage 4).
- File names and long-file handling, and the download link time limit (Stage 2 and NFR-07).
- Exact mappings for each importer and how broken links are fixed (D-62, D-68; Stage 3 migration research).

### What is research

The old Import and Migration and Export feature research describes importers and export in other tools. It is not a choice. Related old research: Files and Sync and Onboarding and Lessons.

### What is an idea

- Live two-way sync with other note tools (see [Connections and plugins](#connections-and-plugins)).
- An AI clean-up pass: merge duplicates, fix names, add tags.
- Import file history and versions from Git or other tools (D-58).
- Import from other workspace tools: Trello, Asana, Jira, Google Keep, Bear, Craft and more.
- A printable list of what came in and what needs a fix.
- Undo a whole import in one step.
- Scheduled and automatic exports to a local folder (D-19).
- Export to a Git repository.
- Encrypted export with a password.
- PDF or HTML export of notes and views.
- Export a single public page (Publishing is a **Later** part of [Permissions and sharing](#permissions-and-sharing), D-81, D-165).
- A machine-readable full export with a schema file for people who move to another app.
- Scheduled backups and restore points.
- Restore for one note, folder or whole workspace.
- Backups to outside cloud drives.
- Moving or transferring a workspace to another owner or workspace.
- Encrypted backups and a restore preview.

[Open questions for Import, export and migration](Question%20log.md#import-export-and-migration) · [Back to product areas](#product-areas)

## Canvas

_Includes Workflows (D-188). Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Canvas owns whiteboards (canvas files, cards, frames, connections, present mode), the workflow builder and workflow rules (triggers, steps, actions, run controls, run history), canvas and workflow templates, permissions and public links for canvases, and the canvas file and where canvases live. It does not own agents themselves (Agents), webhooks and plugins that start workflows or add cards (Connections and plugins), versions and branches (History and restore), the tasks, views, events or notes that cards show (their domains), or the shell layout (App shell). (D-257)

#### Canvas is in the core product
Canvas is a Core row: part of the agreed base product. (D-81, D-79)

#### A blank surface that holds anything and links it
A canvas is a blank surface that can hold anything in different view formats. Cards and nodes cover notes, files, images, links, tasks, views and boards, calendar events, database rows and text cards. A note, file or image card shows live content and opens the real item; a task card ticks the real task; a view or database row card shows live rows, and editing a card edits the real item. Web pages appear as link cards, not embedded pages. Everything works offline like the rest of the app (D-59) and syncs (D-52). (D-259)

Cards and nodes can be connected with lines and arrows the way workflow nodes connect, and this linking is a general canvas feature, not only for workflows. A canvas can group items in frames. A card or group can switch between card, list, table and board views; the chosen format saves with the canvas while the underlying item stays live (D-259, D-418). A canvas can zoom from a small map to a single note, open in a tab or split pane, and present full screen (D-259, D-266).

#### A canvas is a file on a whiteboard
A canvas is an infinite whiteboard stored as a real file in a workspace folder, for example `canvases/launch.canvas`. It uses the open JSON Canvas format so other tools can read it. Because it is a real file, it syncs, has history and exports like other files (D-13, D-57, D-58, D-258). Exact schema mapping is Stage 2.

#### Canvas files and where canvases live
A whiteboard canvas is a real `.canvas` file in a workspace folder, in the open JSON Canvas format that other tools can read. New canvases go in `canvases/` by default or in the folder the person picks. Workflows built on the same canvas-like surface are saved as workspace app data, not files, because they hold triggers, approvals and run rules that are not board content. (D-258)

#### Live co-editing on a canvas
Live co-editing on a canvas is part of the base product (D-96): people on the same canvas see each other's presence and cursors, and their edits merge live like notes (D-105). An agent working on a canvas shows live presence and diffs after approval. Timers, voting and dot-voting stay **Ideas**. (D-265)

#### Permissions and public links for canvases
A canvas uses the permissions of the folder it lives in. A card or node shows content from an item only if the viewer can open that item; otherwise it shows a locked placeholder. A public link to a canvas shows the layout and the text on the board, and shows linked notes and files only when the sharer turns them on, following what a public link shows (D-209). Connectors show only between items the viewer can see. (D-262)

#### Canvas on a phone and limits
A canvas opens on a phone for viewing, panning, zooming and simple edits (moving cards, adding text cards and comments). Heavy work (frames, connectors, the workflow builder) stays on web and desktop. A canvas holds up to 2,000 cards on web and desktop and opens large canvases on phones for viewing and simple edits (D-263, D-435); attachments follow the 500 MB limit and plan storage (D-434). (D-263)

#### Workflows use a canvas-like builder
Automations use agents and a workflow builder. Schedules and triggers can start agents through a setup screen that picks the trigger, agent and scope (D-51, D-67). Agent OS also has a separate workflow builder: a canvas-like builder with triggers, steps and actions, separate from agents (D-67). The workflow builder belongs to this domain and uses the same canvas surface (D-188, D-264). Each agent run follows the agent's scope and approvals (D-51).

A workflow can start an agent (with its scope and approvals) or use simple workspace actions: create or edit a note, add a comment, send a notification, wait or delay, and branch on a condition. Outside tools connect through plugins and webhooks. (D-71, D-186)

#### Workflow builder shape and testing
The builder is the same canvas surface: triggers are start nodes, steps are nodes, and lines connect them; branching on a condition is a step. Simple flows with branches are in the base (loops stay an **Idea**). A Test button runs the workflow on a chosen sample item (for example one file) and shows what each step would do before any real change; turning the workflow on runs it for real. (D-264)

#### Who can create and turn on workflows
Workflows belong to the workspace. Any member can build, test and save a draft. Turning a workflow on, editing a live one or deleting it needs owners, admins or a custom role with the manage workflows permission. A personal workflow owned by one person can start only their personal agent, and its owner turns it on. Every run follows the agent's scope and approvals (D-51). A workflow can run as often as cloud agent time or the workspace's own model connection allows (D-61, D-433); retries and run limits follow NFR-03. (D-260)

#### Workflow run history and the activity record
Every workflow run shows in the activity record (D-66) and in a run history inside the workflow builder: time, trigger, what each step did, the result and any error. A failed step marks the run failed and a person can retry. People who can manage workflows can pause, test or turn off a workflow (D-172). Run history follows the workspace's retention (D-218). (D-261)

#### Templates and extras
Canvas templates and workflow templates live in the sharing library (D-183). Present mode (the board full screen, moving frame to frame) is in the base. (D-266)

### What it is not

- Not only the workflow builder. Canvas is a general surface; the workflow builder (D-67) uses the same canvas surface in this same domain (D-188).
- Not a closed store. A canvas is a file in the workspace folder (D-13, D-258).
- Not required to build workflows. Agents and workflows exist without a whiteboard canvas (D-67, D-172).
- Not a separate database. Cards on a canvas show notes, tasks, events, views or database rows that live where they normally live (D-13, D-36, D-40, D-259).
- Not static copies. Cards show live content and edit the real item (D-259).
- Not only cards. Connectors link any items the way workflow nodes connect (D-259).
- Not single-editor. Live co-editing is in the base product (D-265).
- Not the full workflow builder on a phone (D-263).
- Not agents only. A separate workflow builder exists (D-67).
- Not plugins only. Outside tools like n8n can connect through plugins, but Agent OS has its own builder (D-67).
- Not a way around permissions. Agent steps follow the agent's scope and approvals (D-51); cards and connectors follow item permissions (D-262).

### How people work in it

#### Workflows

##### Workflow: Plan a launch on a whiteboard

- **Goal:** see the launch plan, its notes, people and tasks on one board.
- **Steps:** create `canvases/launch.canvas` (D-258); drag in `Launch plan.md` and `Pricing.md` as note cards (D-13, D-259); add the banner image (D-68, D-76); add task cards from the "Launch work" view (D-36); group them in frames named "Week 1", "Week 2" and "Launch day"; connect a note to a task with a labelled arrow, the way workflow nodes connect (D-259); a comment on the canvas opens a thread (D-33).
- **What good looks like:** cards show live content from the real notes and tasks; editing a card edits the real note or task (D-13, D-36, D-259).
- **Example:** Maya builds a launch board with three frames. When she ticks a task card, the task and the board view change too (D-25, D-132).

##### Workflow: Wire a workflow visually

- **Goal:** lay out an automation from trigger to action and test it.
- **Steps:** open the workflow builder on its canvas (D-67, D-264); add a trigger (every Monday at 8, a new file in `inbox/`) (D-51, D-67); add steps: start the notes helper, or a simple action such as create a note, add a comment, send a notification, wait, or branch on a condition (D-71); draw the lines between steps (D-264); click Test to run it once on a sample item and see what each step would do (D-264); turn it on; each run shows in the run history and the activity record (D-66, D-261).
- **What good looks like:** steps and branches are clear, the test shows what each step did before real changes, and runs follow the agent's scope and approvals (D-23, D-51).
- **Example:** Sam wires "new file in `inbox/` → classify with notes helper → if tagged receipt, move to `receipts/`" and tests it with one file.

##### Workflow: Weekly planning run

- **Goal:** every Monday, have an agent write a weekly plan.
- **Steps:** open the workflow builder; pick the trigger "every Monday at 8" (D-67); add a step that starts the notes helper on `notes/` (D-51, D-67); save the draft, then an owner or a role with the manage workflows permission turns it on (D-260); the run follows the agent's scope and approvals (D-51).
- **What good looks like:** the workflow runs on time, the result is easy to find, and each run shows in the run history (D-261).
- **Example:** every Monday at 8 → the notes helper → folder `notes/` → writes `Weekly plan.md`.

##### Workflow: Start an agent from a new file

- **Goal:** when a new file lands in `inbox/`, an agent sorts it.
- **Steps:** pick the trigger "a new file in a folder" (D-51); choose `inbox/`; pick the agent and its scope (D-67); the agent runs and asks for anything outside its scope (D-23).
- **What good looks like:** new files get handled without a person starting the run.
- **Example:** Maya shares a link to her phone. `inbox/2026-12-21-recipe.md` appears. The notes helper adds `tags: [recipe]` and moves it to `recipes/`.

##### Workflow: Build a map with an agent

- **Goal:** turn a folder of notes into a visual map.
- **Steps:** ask the notes helper: "Make a canvas in `canvases/` that maps the notes in `notes/launch/` and links between them"; the agent reads the notes and their links (D-62) inside its scope (D-23), creates the canvas file with cards and lines, and links related notes; the run and file change go in the activity record (D-66); the canvas has a named version in history (D-58); Maya moves cards and adds her own.
- **What good looks like:** the canvas is a real file, and the agent's change can be reviewed and restored (D-58, D-66).
- **Example:** Maya gets `canvases/launch-map.canvas` with 14 note cards and 9 links, then arranges them in three frames.

##### Workflow: Present a canvas

- **Goal:** walk a team through the launch board on a call.
- **Steps:** open the canvas and click Present (D-266); the canvas fills the screen; zoom to a frame and move between frames; the board is offline-ready like the rest of the app (D-59); people comment on cards (D-33).
- **What good looks like:** the board fills the screen and is easy to read on a call.
- **Example:** Maya presents the three launch frames in the weekly call.

#### Guides

##### Guide: Create your first canvas

1. Pick New canvas in a folder, or use a canvas template (D-69, D-36, D-183); new canvases go in `canvases/` by default or the folder you pick (D-258).
2. Drag notes, files, images, tasks, views or events from the sidebar or file tree onto the canvas (D-13, D-36, D-259).
3. Drag from a card's edge to another card to connect them, and label the line (D-259).
4. Group cards in a frame and name it (D-259).
5. Zoom with the mouse wheel or shortcuts; pan by dragging empty space (D-259).
6. Add a comment on any card (D-33). Close the canvas; it saves as a file with a version (D-58).

##### Guide: Build your first workflow

1. Open the workflow builder and choose a trigger: a schedule, a new comment, a new file, a new mail or an outside event through a plugin (D-51, D-67).
2. Add a step: start an agent, or use a simple workspace action (D-71).
3. Pick the agent, its scope and approvals (D-23, D-67).
4. Connect the steps and add branches where needed (D-264).
5. Click Test on a sample item, then have an owner or a role with the manage workflows permission turn it on (D-260, D-264).
6. Check the run history and the activity record to see each run (D-66, D-261).

### How agents work in it

#### Agents read canvas files
Agents read canvas files as structured nodes and edges: cards, text, positions and arrows (D-419).

#### Agents create and change canvases
Agents can create a canvas, add, move, group and connect cards, fill a frame with notes from a folder, turn cards into tasks or notes, and summarise a canvas into a note (D-419). All changes stay inside the agent's scope (D-23) and go in the activity record (D-66). Changes outside scope need approval (D-46).

Every agent change creates a named version in history with a clear message (D-58, D-66, D-244, D-419).

#### Agents and the workflow builder
Agents can inspect a workflow drawn in the builder, suggest a branch or fix a failing step, and test-run it on a sample item (D-67, D-71, D-264, D-420). Turning on or changing a live workflow still requires the manage workflows permission (D-260). **Check:** Have an agent test a failing workflow using a sample item and verify no real changes occur. Verify the agent cannot turn the workflow on or edit the live version without permission.

#### Agents show presence on a canvas
An agent working on a canvas shows live presence and diffs after approval (D-265).

#### A workflow can start an agent
A workflow can start an agent run; the run follows the agent's scope and approvals. (D-51, D-67)

#### Agents start without the builder
Agents can also be started by a person, a schedule or a trigger without the builder. (D-51, D-172)

#### Every run is recorded
Every workflow run and agent action is recorded in the workspace activity record (D-66, D-261).

#### Plugins and canvas pieces
Plugins can add new card types, canvas tools and panels. A plugin trigger can start a workflow or an agent run through an approved event or webhook (D-80, D-178, D-180, D-186, D-421). Plugins cannot change the core shell layout (D-180).

#### Ideas for agent canvases
- **Idea:** an agent that builds a whiteboard from a meeting note (see [Calendar](#calendar)) or a task view.
- **Idea:** multi-agent canvases where different helpers work on separate frames.

#### Agent control of a live canvas view
An agent may pan, zoom and highlight a person's live canvas view only after that person grants permission or approves the request. Driving the view for several people requires each person's permission or approval. Any person can stop the agent's control at once. Editing still follows scope and approvals (D-23, D-46, D-265, D-422).

**Check:** In a shared canvas, request view control as an agent. Verify panning, zooming and highlighting have no effect until each affected viewer approves. Stop the control and verify the agent can no longer move that viewer's viewport.

Which canvas tools agents get follows their chosen tools (D-45, D-171, D-419). Exact tool names and parameters are Stage 5.

### Details for later stages

No product choices remain for this domain.

**Deferred details:** Stage 2 settles exact JSON Canvas schema mapping (D-258). Stage 4 settles card and connector styling, canvas toolbar and gestures, phone layout, and the workflow builder, step, branch, test and run-history screens (D-261, D-263, D-264). Stage 5 settles exact agent canvas and workflow tool names and parameters (D-171, D-419, D-420).

### What is research

The old Canvas feature research describes whiteboard tools (Miro, FigJam, Excalidraw, tldraw) and other visual tools. It is not a choice. Old Workflows research describes other tools like n8n; it is not a choice either. Related old research: Workflows and Views.

### What is an idea

- A graph view of backlinks shown as a canvas (see [Editor](#editor)).
- Drawing and handwriting with a pen or finger.
- Export a canvas as an image, PDF or SVG.
- Timers, voting and dot-voting for workshops.
- Version history of a canvas with visual diff.
- Embedding a view, calendar, form or chat as a live card beyond the settled card kinds.
- Loops in workflows.
- An agent that builds a whiteboard from a meeting note or a task view.
- Multi-agent canvases where different helpers work on separate frames.

[Open questions for Canvas](Question%20log.md#canvas) · [Back to product areas](#product-areas)

## Outside tools

_Scope: Outside tool (D-81). Includes Browser, Instances and Support and feedback. Last mapped: 2026-12-25._

### What it is

#### What this domain owns
Outside tools owns the record of tools Agent OS does not build: a built-in browser, server and hosting management (Instances), and a help desk or feedback system (Support and feedback). It lists how people connect them through plugins or open standards (D-44, D-73) and what stays an **Idea**. It does not own plugins and connections themselves (Connections and plugins), self-hosting Agent OS (D-16, D-48, D-88), comments and forms used inside a workspace (Comments and notifications, Views and databases), or agent tool choice (Agents). (D-267)

#### Outside tools are not built by Agent OS
Outside tools are an **Outside tool** scope row (D-81): Agent OS does not build them. People use their own browser, servers and support tools, and connect them through plugins or open standards (D-44, D-73). (D-81, D-267)

#### How outside tools are supported
Common outside tools are supported through open standards such as MCP and plugins in the directory, with official setup guides and tested examples. Agent OS ships no built-in browser, server or support panels and no bundled proprietary integrations (D-423). **Check:** Follow an official setup guide to connect an outside tool through MCP or a directory plugin and verify it appears as a connection. Verify the app contains no built-in browser, server management or support desk screens.

#### Browser
Agent OS does not build its own browser. People use their own browser beside Agent OS. Browser tools for agents (for example open page, click, screenshot) work through an outside browser tool or a plugin when connected (D-45, D-73). Previewing a local build beside notes stays an **Idea**. (D-268)

#### Instances
Agent OS does not build server or hosting management. People use their own servers, VPS or hosting and connect them through plugins or open standards (D-73). Server panels, one-click deploy, domains, DNS, certificates and agent deploy tools stay **Ideas**. Self-hosting Agent OS itself stays separate and first-class (D-88, D-272). (D-269)

#### Support and feedback
Agent OS does not build a help desk, status page or feedback system for users. Teams use their own support tool and connect it through plugins or open standards (D-73), and use comments on items (D-33) and forms (D-78) for feedback inside a workspace. A help desk, feedback widget, help centre, status page and support agents stay **Ideas**. (D-270)

Settings → Help on the hosted service links to the docs, the open repository and the hosted support channel. There is no in-app ticket desk or feedback widget (D-273, D-425). A self-host admin can configure a help or support link for their workspace; the default stays the official docs and open repository (D-426). **Check:** Open Settings → Help on hosted and verify the docs, repository and support links. Configure a custom help link on a self-hosted workspace and verify it replaces the default support destination.

#### Agents and outside tools
Outside tools are no special case for agents, including tools provided by plugins. An agent can use an outside browser, server or support tool only when that tool is connected and the agent has its tool (D-45). Every action follows the agent's scope, needs approval outside it and goes in the activity record (D-23, D-46, D-66, D-271, D-427). **Check:** Connect a plugin that provides an outside tool, give it to an agent and verify a read action works inside scope, an action outside scope waits for approval, and both appear in the activity record.

#### Self-hosting stays separate from Instances
Self-hosting Agent OS stays first-class and free (D-16, D-48, D-88): official install docs and a short install path, the same full app, no paid gate. Managing someone else's servers stays an outside tool. (D-272)

#### Feedback about Agent OS itself
Feedback about Agent OS itself reaches the team through outside channels (for example the open source repository for bugs and requests, and the hosted service's own support channel). Agent OS does not build a feedback widget in the app; a built-in feedback widget stays an **Idea**. (D-273)

### What it is not

- Not built by Agent OS (D-81, D-267).
- Not part of the core product (D-81).
- Not a browser or server manager or support desk that Agent OS builds; all stay **Ideas** or outside tools (D-268, D-269, D-270).
- Not self-hosting Agent OS (D-88, D-272).
- Not the same as comments on items (D-33) or forms from a database (D-78).
- Not automatic for agents. Agents use an outside tool only when it is connected and they have its tool (D-271).

### How people work in it

#### Workflows

##### Workflow: Use a browser beside Agent OS (Outside tool)

- **Goal:** use web apps and test builds while working in Agent OS.
- **Steps:** keep Agent OS open in its app or tab; use your own browser for web apps and builds; if the browser tool follows an open standard or has a plugin, connect it in Agent OS (D-44, D-73, D-268); keep actions inside your permissions (D-271).
- **What good looks like:** your browser stays yours, and any connection shows in Agent OS.
- **Example:** Maya opens her pricing site in Chrome and keeps `Launch plan.md` open in Agent OS beside it.

##### Workflow: Manage a server from inside Agent OS (Idea — outside tool)

- **Goal:** a person creates or checks a server without leaving Agent OS.
- **Steps:** connect a hosting account or server; see instances, logs and status; run a deploy or restart with approval; check the result. This stays an outside-tool **Idea** and is not built by Agent OS (D-269, D-424).
- **What good looks like:** credentials stay safe, and a person approves risky actions.
- **Example:** Sam connects a VPS and restarts the site from a panel beside the project notes.

##### Workflow: Use an outside support tool with Agent OS (Outside tool)

- **Goal:** a team answers user questions in its own support tool.
- **Steps:** pick a support tool; check whether it follows an open standard or has a plugin (D-44, D-73, D-270); connect it inside permissions; keep working in Agent OS and reply in the support tool.
- **What good looks like:** support stays in the tool the team chose, and any connection follows permissions.
- **Example:** a team uses its own help desk and links a ticket to a note by hand.

##### Workflow: Send feedback about Agent OS (Outside tool)

- **Goal:** report a bug or ask for a feature in Agent OS.
- **Steps:** open the open source repository for a bug or request, or use the hosted service's support channel (D-273); a self-hosted install uses the open repository; there is no feedback widget inside the app.
- **What good looks like:** feedback reaches the team through a channel people already use.
- **Example:** Maya files a bug in the repository with a short note and a screenshot.

#### Guides

##### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-271).
3. Choose which tools each agent gets (D-45).
4. See [Connections and plugins](#connections-and-plugins) for the full base.

##### Guide: Run Agent OS on your own server

1. Follow the official install docs (D-88).
2. Use the short install path, for example a container or one command (D-88).
3. You get the same full app with no paid gate (D-88, D-272).
4. A self-hosted install sends nothing to the hosted service (D-89).

##### Guide: Give feedback on an item

1. Open a note, task, event, folder, database row or canvas card.
2. Leave a comment or reply in a thread (D-33).
3. Resolve the thread when the point is settled (D-33).
4. Check the channels you turned on: in the app, email, push and desktop (D-43, D-201).

### How agents work in it

#### Browser actions through an outside tool (Idea)
An agent opens pages, fills forms or checks a build in a browser through an outside browser tool or plugin, only when connected and with its tools (D-45, D-73, D-268, D-271). Agent OS does not build its own browser panel; this stays an **Idea** (D-268, D-424).

#### Agents can manage servers through tools (Idea)
**Idea:** an agent deploys, restarts or reads logs on a server through tools, with approval for risky actions (D-23, D-45, D-46, D-269, D-424).

#### Agents can help with support work (Idea)
**Idea:** an agent drafts answers from workspace docs or sorts incoming feedback, inside permissions (D-23, D-45, D-270, D-424).

#### Scope, approvals and record
Agent actions with outside tools stay inside scope and approvals and go in the activity record. Plugin-provided outside tools follow the same rules as every other agent tool. (D-23, D-46, D-66, D-271, D-427)

### Details for later stages

No product choices remain for this domain. Details for supporting outside tools belong to Stage 3 and Stage 4.

### What is research

No research notes for this domain.

### What is an idea

These ideas stay listed in the PRD outside the base product and Version 0.1. They are revisited only by a new owner decision (D-424).

- A browser panel inside Agent OS for apps and builds (D-268).
- Previewing a local build beside notes.
- Browser tools for agents, such as open page, click and screenshot.
- Logged-in sessions shared with a person's browser.
- A list of servers and VPS with status and logs (D-269).
- One-click deploy from a workspace folder or Git repo.
- Domains, DNS and certificates.
- A server panel beside notes and chats.
- Agent tools for deploy, restart and logs.
- A help desk or support inbox inside Agent OS (D-270).
- A feedback widget or form linked to a database (D-78).
- A help centre built from docs.
- A status page and incident updates.
- An agent that answers simple support questions from docs.
- A built-in feedback widget for Agent OS itself (D-273).

[Open questions for Outside tools](Question%20log.md#outside-tools) · [Back to product areas](#product-areas)

## Non-functional requirements

_Status: **Decided**. Stage 1 quality targets are confirmed. Last updated: 2026-12-25._

These are the qualities Agent OS must have. Each item has a decided base, a target, a success statement and a check. Deferred internal details stay with their named later stage.

### NFR-01 — Offline, sync and conflicts

- **Decided:** every app keeps a full offline copy, including agents where possible (D-59). Overlapping changes stop and wait for a person; nothing is overwritten (D-52). Offline and sync changes to different lines of the same text file merge on their own; conflicting binary files stop and wait (D-120). Live collaboration is in the base product (D-96); online live edits merge in real time while D-52 still governs offline and sync conflicts (D-105).
- **Decided:** full offline reading and editing of synced content works for as long as needed; changes sync on reconnect. Cloud agents pause offline while a configured local model can run. The local copy uses available device storage with a warning before space runs out. Overlapping changes surface as soon as both sides sync and wait for a person (D-59, D-429). Live co-editing on an item is available on every plan (D-96, D-430).
- **Target:** offline edits survive a restart and sync when online. A conflict names the file and both versions and lets a person pick; the other version stays in history (D-58).
- **What success looks like:** an offline edit survives a restart and syncs later. Two overlapping edits never overwrite each other; a person picks one and both stay in history.
- **How to check:** offline edit and restart test on each app; sync retry test; conflict test with two people and an agent; history check after the pick.
- **Links:** D-19, D-52, D-58, D-59, D-96, D-105, D-120.

### NFR-02 — Speed

- **Decided:** workspace home within 2 s, a note opens within 300 ms, search shows results within 1 s, and typing has no visible lag on a normal laptop. On a phone or slower network, first-load targets may be up to twice as long; local opens and typing stay instant (D-428).
- **Target:** common actions meet the numbers on normal hardware and stay usable within the slower-device allowance; CI fails when a screen gets slower.
- **What success looks like:** common actions feel instant and meet these numbers on a normal laptop and phone; CI fails when a screen gets slower.
- **How to check:** performance budgets in CI; note open, search and typing timing tests; check on a slower laptop, phone and throttled network.
- **Links:** D-17, D-74, D-191.

### NFR-03 — Data safety, reliability and recovery

- **Decided:** conflicts wait (D-52); file history works like Git with versions, branches and merges (D-58); every workspace keeps an activity record (D-66); export covers everything as open files (D-57). Notes, events and fields are real files (D-13, D-21, D-38). Tasks live in Agent OS data and export/import round-trips them (D-132). Agent runs and workflows follow scope and approvals and record in the activity record (D-51, D-66, D-67, D-71). History keeps versions of every change and works offline; each sync merge makes a version and overlapping changes wait for a person (D-58, D-242). Deleting a file keeps its history until workspace retention removes old versions (D-238). A full export includes history as a Git bundle (D-245). History and activity retention default to keep forever with 30-day, 90-day, 1-year and custom choices; shorter retention previews, offers export and requires confirmation (D-388, D-404, D-438). Hosted uptime target is 99.9% monthly excluding announced maintenance (D-439). Hosted recovery point is within 1 hour, recovery time within 4 hours for a major outage, with daily restore points kept 30 days and drills before launch and quarterly (D-440). Outside calls time out after 30 seconds and safe retries happen at most 3 times with backoff; agent and workflow runs stop after 3 consecutive failures or cancellation, approval waits do not count, and scheduled runs never overlap copies of themselves (D-441). Deleted workspaces and accounts are permanently removed within 30 days; deleted workspaces have no self-serve restore window because archive is recoverable (D-121, D-225, D-442). Hosted workspace data and backups stay in the single disclosed region (D-394).
- **Target:** no crash, update, network loss or failed run loses saved work or leaves half-written files. Failed syncs and runs retry or stop cleanly with a record, never loop or repeat a finished action. Backups restore cleanly.
- **What success looks like:** stop the app or network mid-edit or mid-run; saved work is there after restart, and failed work retries or shows an error. An export zip opens in other editors. A restore drill brings the service back within 4 hours and loses at most 1 hour of data.
- **How to check:** crash, update-mid-edit, sync retry and restore-from-history tests; export content test; run-failure, timeout and retry tests for agent, workflow, plugin and webhook; backup restore drill; schedule overlap test; retention preview and confirmation test; deletion cleanup check within 30 days.
- **Links:** D-05, D-13, D-16, D-21, D-38, D-48, D-51, D-52, D-57, D-58, D-66, D-67, D-71, D-121, D-124, D-132, D-218, D-225, D-238, D-242, D-245, D-388, D-394, D-404, D-438, D-439, D-440, D-441, D-442.

### NFR-04 — Safety, permissions and security

- **Decided:** agents act inside their scope and ask outside it; approvals can be one-time or lasting for that step (D-23, D-46). A personal agent never has more access than its owner (D-23). Custom roles and public links limit access (D-27, D-28, D-37). People choose each agent's tools (D-45). Plugins list what they need before install and get only the permissions a person approved (D-178, D-180). The activity record keeps runs, tool actions, approvals and changes (D-66), is append-only, keeps entries after an item is deleted and syncs offline entries with the change (D-217). Nobody approves what they cannot do themselves, and a deny rule blocks an approval (D-215, D-216). Sign-in uses email, Google, GitHub and Apple; teams can add SSO later (D-24). Search results, previews and snippets check current permissions at search time (D-193). A visitor who comments or edits through a public link needs a free account (D-234), and notices never show content of items the receiver cannot open (D-205). Two-factor sign-in is optional for password accounts, and a person can end sessions (D-227, D-228). Keys are stored as secrets and content is encrypted at rest and in transit (D-230). A deny rule beats a grant, a narrower rule beats a wider one, and nobody can give more access than they have (D-207, D-210). A public link hides front matter, comments, history and other notes unless the sharer turns them on, and turning it off stops access at once (D-209).
- **Decided:** revoked access takes effect on the next request and within 5 seconds across apps for link off, role change, member removal, session end and connection removal. On an offline device, revoked access stops new sync on reconnect; already-synced local content cannot be remotely erased (D-443). The security target stands as written: no action outside scope runs without approval; a revoked link, role or session stops access; every run, action, approval and change is recorded; accounts resist password guessing and session theft; keys never appear in files, logs or exports; public endpoints have rate limits; dependencies and secrets are scanned; the independent pre-launch assessment stays (D-395, D-445). Exact standards, key management and abuse numbers are Stage 2.
- **What success looks like:** an agent scoped to `notes/launch` cannot edit `Pricing.md` without approval, and the approval is logged. A leaked password alone does not open an account with 2FA on. A key never appears in logs, files or an export.
- **How to check:** permission matrix tests; agent-outside-scope test; link revoke test checking access stops within 5 seconds; activity record test; server endpoint permission check; sign-in and rate-limit tests; secret and dependency scans in CI; session end test; independent security assessment before public launch with critical and high-risk findings resolved (D-395, D-443, D-445).
- **Links:** D-22, D-23, D-24, D-27, D-28, D-37, D-45, D-46, D-66, D-70, D-178, D-180, D-193, D-200, D-205, D-207, D-209, D-210, D-215, D-216, D-217, D-227, D-228, D-230, D-231, D-234, D-395, D-443, D-445.

### NFR-05 — Privacy and control of data

- **Decided:** private by default; nothing is public unless someone chooses it (D-22). Public links can be turned off (D-28). Export covers everything as open files (D-57). The whole app is AGPL 3.0 and self-hosting is free (D-16, D-48). Agent OS never trains on people's content and never sells data. A self-hosted install sends nothing to the hosted service. The hosted service collects usage and error data only if a person turns it on (off by default) (D-89). The hosted service provides privacy policy, terms and a data-processing agreement in plain language (D-232). Account deletion removes personal data and keeps workspace comments and record entries as "Deleted member" (D-225). The search index stays on each device and is never shared or exported (D-191).
- **Decided:** Hosted users control usage and error reports independently in Settings → Privacy. Both switches start off. Turning either off stops that collection immediately (D-391).
- **Usage reports:** feature counts, app version and platform only. Never include workspace content, filenames, prompts or account identifiers (D-392).
- **Error reports:** error code, app version, platform and a sanitised stack trace only. Never include raw logs, secrets, file paths or workspace content (D-393).
- **Retention and preview:** Optional hosted reports are deleted after 90 days (D-396). People can inspect a sample usage report and a local preview of the next error report in Settings → Privacy (D-397).
- **Target:** Workspace content leaves the device only through intended sync, sharing, exports, connections or plugins. Self-hosted installations send nothing to the hosted service (D-446).
- **What success looks like:** a new workspace and note are private; a self-hosted install makes no call to the hosted service; a hosted workspace sends usage or error data only after a person turns it on; a person can export and delete their data.
- **How to check:** Check new workspace privacy, link access, self-host network traffic and export completeness. On hosted, trigger a feature and an error with both switches off, then with each switch on separately. Inspect outgoing reports against the allowed fields. Turn reporting off and verify new events produce no reports.
- **Links:** D-16, D-22, D-28, D-48, D-57, D-89.

### NFR-06 — Accessibility

- **Decided:** the base product meets WCAG 2.2 level AA. Every core task works by keyboard and with a screen reader. Text contrast and size meet AA in light and dark themes. Motion can be reduced. Focus is always visible (D-86). First manual passes cover sign-in and first run, note editor, task views, search, comments and notifications, and agent approvals. Every other screen still passes automated checks and core-task keyboard and screen-reader checks before release (D-432).
- **Target:** every screen and core workflow passes the checks.
- **What success looks like:** a person signs in, opens and edits a note, moves a task, comments and approves an agent request with the keyboard only; a screen reader reads labels and controls; contrast passes.
- **How to check:** automated accessibility checks on each screen in CI; manual keyboard-only and screen-reader passes on the first screens and every core workflow; contrast check for light and dark themes.
- **Links:** D-55, D-86, Stages 4, 5 and 8 of [the process](Process.md).

### NFR-07 — Capacity and limits

- **Decided:** hosted plans have these limits (D-48, D-61, D-433): Free 1 GB storage, 2 members and 60 cloud agent minutes per month per workspace; Personal 50 GB, 5 members and 10 hours per month; Team 500 GB, 25 members and 40 pooled hours per month, plus shared controls and support. Cloud agent minutes apply only to Agent OS-hosted cloud model runs. Agents using a person's or workspace's own model API connection have no cloud agent time cap and there is no separate agent-count cap; fair use still applies. Plugin storage and cloud run time count toward plan limits, with no separate plugin quota (D-181). History storage counts toward plan storage (D-238). Text files up to 1 MB are fully indexed and editable; 1–10 MB open read-only with a warning; above 10 MB show a file card with download. Search indexes content up to 1 MB; larger files stay searchable by name and path only. Attachments can be up to 500 MB, subject to plan storage (D-109, D-375, D-434). Scale targets: no hard folder count; 100,000 files per workspace and 10,000 notes per folder tested and responsive; databases stay usable past 10,000 rows with paging; canvases hold up to 2,000 cards on web and desktop and open large canvases on phones for viewing and simple edits (D-263, D-435). Warn before limits; block only new work that would increase usage; never block reading, editing existing content or export, and never delete data. Lowering a plan stops new growth until under the limit. Fair use covers hosted storage, cloud agent time, concurrent live editors and public link traffic (D-181, D-436). Self-hosted installs have no plan limits by default; an admin can set workspace quotas or leave them unlimited, and abuse rate limits stay adjustable (D-231, D-437). Self-hosting is free (D-48).
- **Target:** limits show before a person reaches them; going over a limit stops with a clear message and no data loss; usage counts match the plan.
- **What success looks like:** a folder of 10,000 notes and a database of 10,000 rows open and search; a limit message says which limit and what to do; a plan change updates limits at once; reading and export still work over a limit.
- **How to check:** load tests for a 100,000-file workspace, a 10,000-note folder, a large database, a 2,000-card canvas and 500 MB attachment handling; limit tests per plan; own-API-key agent runs do not consume cloud agent minutes; usage meter tests; no-data-loss and read/export test at a limit.
- **Links:** D-39, D-40, D-48, D-61, D-109, D-124, D-181, D-185, D-231, D-238, D-263, D-375, D-433, D-434, D-435, D-436, D-437.

### NFR-08 — Compatibility and platform parity

- **Decided:** web comes first, then desktop and mobile (D-05). Desktop and mobile have full parity with web, plus platform extras (D-54). At public launch: current and previous major versions of Chrome, Edge, Firefox and Safari; desktop Windows 11, the latest two major macOS versions and current Ubuntu LTS or Fedora; phones iOS 17+ and Android 12+ (D-87, D-444). Content files are real Markdown, `.ics` and so on and open in other apps (D-13, D-21, D-38).
- **Target:** the web app works in the supported browser versions on the supported systems. Desktop and mobile do everything web does. Files open without errors in common editors and calendar apps.
- **What success looks like:** a note, task, database row and event made in Agent OS opens in an outside editor or calendar app with the same content and fields; a feature on web also works on desktop and mobile, except platform extras.
- **How to check:** browser test matrix against the supported versions in D-444 in CI or before release; parity checklist per workflow; file round-trip tests in outside tools; list of known platform differences.
- **Links:** D-05, D-13, D-21, D-38, D-54, D-87.

### NFR-09 — Self-host, openness and leaving

- **Decided:** whole app is open source under AGPL 3.0; self-hosting is free (D-16, D-48). Self-hosting is first-class at public launch: official install docs and a short install path, the same full app, no paid gate; hosted and self-host are both supported (D-88). Export covers everything as open files with one-click download, plus content-only and single-item choices (D-57). Open formats include Markdown, CSV, `.ics` and zip (D-57). The person chooses the format for each kind of data where more than one way is possible (D-251). A full export includes app data filtered to what the exporter can see and history as a Git bundle (D-245, D-249, D-250). Base importers cover Obsidian, Notion, Evernote, Apple Notes, Google Docs, CSV, JSON and Markdown folders (D-253).
- **Target:** self-host runs the same full app with no paid gate; a person can leave with one click and reopen the export without Agent OS; hosted has no hidden closed part; self-hosters can upgrade without data loss (D-446).
- **What success looks like:** a person downloads `Work.zip`, unzips it and opens all notes, events and databases in other tools; a self-hoster installs from the docs and gets the full app; the export includes notes, files, events, databases and app data.
- **How to check:** clean-server install test; hosted vs self-host parity check; export content test; upgrade test; licence and closed-part review.
- **Links:** D-16, D-48, D-57, D-88, D-245, D-249, D-250, D-251, D-253.

### NFR-10 — Ease of use

- **Decided:** main users include non-technical people who work with agents; connecting an agent and model must be simple enough for a non-engineer; ADE depth stays for people who want it (D-18). Use plain names and sentences (D-08). First run is a guided start (D-47). Sign-in must be smooth (D-24). A non-engineer finishes first run and connects an agent or model in 10 minutes or less without help. Test with at least five non-engineers before release on sign up, pick a use, connect or skip a model, create and share a note, create a task, comment and approve an agent request (D-431).
- **Target:** every core task works without the command line; error messages say what happened and what to do next.
- **What success looks like:** a non-engineer signs up, picks a use, connects a model or skips it, creates and shares a note, creates a task, comments and approves an agent request without docs; a test person does this with a facilitator only watching and finishes within 10 minutes.
- **How to check:** first-run tests with at least five non-engineers before release covering the listed tasks; task list with time and help count; plain-language review of screen text; no-command-line check for core tasks.
- **Links:** D-08, D-18, D-24, D-47.

### NFR-11 — Agent and user parity

- **Decided:** agent and user parity is a hard requirement for the repository: anything a person can do in the app, an agent can do through tools, inside its permissions and scope (D-23, D-45, D-98). People and agents share the same tools, files and pages (D-02).
- **Target:** every action a person can take in the app has an agent tool that can do the same thing, with the same permissions, approvals and activity record. A new app action is not done until its agent tool exists or a reason is written (D-446).
- **What success looks like:** Maya can write a note, move a task, add a tag, share a folder and use a template herself; her agent can do the same inside its scope, and asks outside it.
- **How to check:** a parity checklist per app action and workflow; a test for each tool against the action; review of new actions before release.
- **Links:** D-02, D-23, D-45, D-66, D-98, D-171, D-182.

[Open quality targets](Question%20log.md#quality-targets) · [Back to product areas](#product-areas)
