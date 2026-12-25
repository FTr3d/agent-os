# Search

_This doc describes the Search domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### One search bar covers everything
One search bar covers everything: notes, files, tasks, events, database rows, comments, chats and the activity record. (D-74) Search also covers full database app rows (D-40) and plugin data rows shown as data rows (D-80, D-180), inside their connection and plugin permissions. (D-194) Form answers count as items and are searchable when the person can open them. Notifications are not in the base search (**Idea**). Views are rules, not content: you search the items a view lists, not the view. (D-194)

### Search owns the search bar and the index
Search owns the search bar in the shell (D-74, D-117), what search covers, the local index and when it updates, filters, ranking, result groups, folder scoping, and the search tool agents use. It does not own the items it searches (their domains), the shell layout (App shell), permissions (Permissions and sharing), the activity record (Approvals and audit), or saved views (Views and databases). (D-189)

### The index works offline
A local index keeps results fast and works offline. (D-59, D-74) Each app keeps its own local index, built from the workspace copy on that device. It updates soon after a change, rebuilds by itself if lost, and is never synced between devices, shared or included in exports. Offline, it indexes the local copy and offline edits, then catches up with the copy after sync. People do not manage it. (D-191)

### Search covers connected local folders
Search covers the cloud folder and connected, synced local folders (D-19, D-30). A local folder is searchable only on devices where it is connected, for example the desktop app or the helper app, not from the hosted web app alone. Results there follow the same permissions and scopes. Files that cannot be read as text, for example images or PDFs, are skipped in the base. (D-192)

### Results follow permissions
Results respect permissions: a person sees only what they can open. (D-74) Every result, preview and snippet is checked against the person's current permissions when they search, and access changes apply at once. This covers custom roles, folder scopes, per-field rules (D-37), private chats (owner only), workspace agent chats (members who can see the activity record, D-168) and agents (inside their scope; a personal agent never sees more than its owner, D-23). A public link gives that item only, not search. (D-193)

### Filters, ranking and grouping
Filters cover folder, tag, kind and date, shown as chips or a short row. Results show as you type, grouped by kind. Names come first (D-117), then title matches, then content matches; for equal matches the newer item comes first. "Search in this folder" starts from the file tree. (D-74, D-190)

### Base search is word and name search
Base search finds words and names: exact words, prefixes and quoted phrases, plus the filter chips (D-74, D-190). Typed filters such as `tag:launch`, `folder:projects`, `kind:task` and `after:2026-12-01` are **Proposal**. (D-190, D-196)

### Search replaces quick open
The search bar jumps to notes and files by name, with names first; there is no separate quick open. (D-74, D-117)

### Search reads fields, tags, comments and chats
Tags and fields live in front matter, so search can read them. (D-38, D-63) Comments and chats live in app data, and agents can read comments through Agent OS. (D-33, D-13)

### Search bar and results
**Proposal.** Search is part of the app shell: a search bar in the top bar and a keyboard shortcut from any screen (D-17, D-74). Results appear as you type, grouped by kind (notes, files, tasks, events, rows, comments, chats, activity). Each result shows a title, the kind, the folder or source and a short preview with the match highlighted. Arrow keys move through results and Enter opens one. A "search in this folder" action narrows the scope.

## What it is not

- Not files only. App data — comments, chats, database app rows, plugin data rows and the activity record — is in the same search (D-74, D-194).
- Not a way around permissions. Private items never show in results to people who cannot open them (D-74, D-193).
- Not only online. The local index works offline (D-59, D-74, D-191).
- Not shared. The index stays on each device and is not exported (D-191).
- Not meaning search in the base. Semantic search and AI answers are **Ideas** (D-196).
- Not the same as a saved view. A view shows a live list of items by rules (D-36); search finds items by words. A saved search can become a view as an **Idea**.

## How people work in it

### Workflows

#### Workflow: Find a pricing decision and who said it (Proposal)

- **Goal:** find everything about "pricing" in one search.
- **Steps:** type `pricing` in the search bar (D-74); see results in groups: note `Pricing.md`, task "Update pricing page", Sam's comment on `Pricing`, the event "Pricing review"; use the filter chips by kind or folder (D-74, D-190); open a result and jump to the match.
- **What good looks like:** all kinds show in one list, names show first, and a person sees only items they can open (D-74, D-117, D-193).
- **Example:** Sam's private chat about pricing does not appear for Maya because she cannot open it (D-193).

#### Workflow: Search offline (Proposal)

- **Goal:** find a note on a plane with no network.
- **Steps:** open the desktop or web app offline (D-59); type part of the note text; the local index returns results at once (D-191); open the note and edit it; the change syncs when online, and the index catches up (D-191).
- **What good looks like:** results stay fast and complete without a network (D-59, D-74).
- **Example:** Maya finds `Launch plan.md` offline, edits it, and the change syncs when online.

#### Workflow: Find a note in a connected local folder (Proposal)

- **Goal:** find a client note kept in a local folder.
- **Steps:** Maya connects `clients/` on her Mac (D-19, D-30); she types part of the text in search; the local index on her Mac returns the note (D-192); on her phone the same search finds the cloud folder only (D-192).
- **What good looks like:** local folders are easy to search where they are connected, and results follow permissions.
- **Example:** the note `clients/acme/kickoff.md` shows on the Mac desktop app and not on the phone.

#### Workflow: Find a past agent chat or run (Proposal)

- **Goal:** find the chat where an agent changed the pricing page.
- **Steps:** search for "pricing page"; filter kind "chats" to see matching agent chats (D-74); open the chat to see the plan, tool actions and diffs (D-60); filter kind "activity" to see the runs and file changes (D-66).
- **What good looks like:** chat text and the activity record are both searchable inside permissions (D-74, D-193).
- **Example:** Maya finds a run from last week and checks what the agent changed.

### Guides

#### Guide: Search and narrow results (Proposal)

1. Press the search shortcut or click the search bar (D-74).
2. Type a word or a name. Note and file names show first (D-74, D-117).
3. Use the filter chips: folder, tag, kind and date (D-74, D-190).
4. Pick a result with the arrow keys and press Enter to open it.
5. To jump to a note or file by name only, type its name; names show first (D-74, D-117).
6. From the file tree, use "search in this folder" to narrow the scope (**Proposal**).
7. To see only tasks or events, type the kind filter, for example `kind:task` or `kind:event` (**Proposal**).

## How agents work in it

### Agents search only inside their scope
Agents see search results only for items inside their scope and permissions; a personal agent never has more access than its owner. (D-23, D-74, D-193)

### Agents read comments
Agents can read comments through Agent OS. (D-33)

### Search is one tool for agents
Agents get one search tool through the Agent OS MCP server (D-171). It returns links to items inside the agent's scope and permissions. (D-195)

### Agents search the activity record
An agent can search the activity record when the person starting it can see the record, inside scope. (D-66, D-173, D-195)

### Agents suggest results
**Proposal.** An agent can suggest results or answer questions with links to the files and items it found. Results still follow the person's permissions.

### Plugins and the index
Plugins do not read the workspace index in the base product. A plugin's own search tool uses its own data. Later, a plugin may use search through the public API (**Later**, D-81, D-185, D-195).

### Agents save or watch a search
**Idea:** agents that can save a search as a view (D-36), or watch a search and report new matches.

### Agent search tool details are open
**Proposal:** the exact agent search tool names and parameters (D-45, D-171, D-195).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled. Which parts land in Version 0.1 and the build order stay with Q-72 and Q-74 (D-196).

## What is proposed

- The search bar in the shell and the results groups, previews and match highlight.
- Filters as chips or a short filter row, with a date range picker.
- Typed filters such as `tag:launch`, `folder:projects`, `kind:task`, `after:2026-12-01`.
- "Search in this folder" from the file tree.
- Search inside open views, boards and databases (D-36).
- The exact ranking rules (D-190).
- How the local index is built, stored and updated, and how fast results show (Stage 2, D-191).
- Exact agent search tool names and parameters (D-195).

## What is research

The old Search feature research describes search in other tools. It is not a choice.

## What is an idea

- Saved searches that become views (D-36).
- Search inside notifications (D-194).
- Semantic search with word meaning, not only exact words.
- Search inside images and PDFs (for example text in screenshots).
- An AI answer on top of results, with links to sources.
- Search across all of a person's workspaces at once (D-14).
- Search operators for fields and people, for example `assignee:sam` or `status:doing` (D-38, D-39).
- Search inside file history versions (D-58).

## Open questions

- How the local index works and is stored (Stage 2, D-191), and how indexing stays in step with sync for local folders (Stage 2, D-192).
- How indexing handles large files and large workspaces; limits per plan (D-61).
- Whether front matter field names and values get their own filters beyond simple typed filters (D-38, D-190).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Search feature research](../../research/search/feature-research.md)
