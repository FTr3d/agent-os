# Search

_This doc describes the Search domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-23._

## What it is

### One search bar covers everything
One search bar covers everything: notes, files, tasks, events, database rows, comments, chats and the activity record. (D-74)

### The index works offline
A local index keeps results fast and works offline. (D-59, D-74)

### Results follow permissions
Results respect permissions: a person sees only what they can open. (D-74)

### Filters narrow the results
Filters cover folder, tag, kind and date. (D-74)

### Search replaces quick open
The search bar jumps to notes and files by name, with names first; there is no separate quick open. (D-74, D-117)

### Search reads fields, tags, comments and chats
Tags and fields live in front matter, so search can read them. (D-38, D-63) Comments and chats live in app data, and agents can read comments through Agent OS. (D-33, D-13)

### Search bar and results
**Proposal.** Search is part of the app shell: a search bar in the top bar and a keyboard shortcut from any screen (D-17, D-74). Results appear as you type, grouped by kind (notes, files, tasks, events, rows, comments, chats, activity). Each result shows a title, the kind, the folder or source and a short preview with the match highlighted. Arrow keys move through results and Enter opens one. A "search in this folder" action narrows the scope.

## What it is not

- Not files only. App data — comments, chats and the activity record — is in the same search (D-74).
- Not a way around permissions. Private items never show in results to people who cannot open them (D-74).
- Not only online. The local index works offline (D-59, D-74).
- Not the same as a saved view. A view shows a live list of items by rules (D-36); search finds items by words. A saved search can become a view as an **Idea**.

## How people work in it

### Workflows

#### Workflow: Find a pricing decision and who said it (Proposal)

- **Goal:** find everything about "pricing" in one search.
- **Steps:** type `pricing` in the search bar (D-74); see results in groups: note `Pricing.md`, task "Update pricing page", Sam's comment on `Pricing`, the event "Pricing review"; filter by kind "comment" or by folder (D-74); open a result and jump to the match.
- **What good looks like:** all kinds show in one list, and a person sees only items they can open (D-74).
- **Example:** Sam's private chat about pricing does not appear for Maya because she cannot open it (D-74).

#### Workflow: Search offline (Proposal)

- **Goal:** find a note on a plane with no network.
- **Steps:** open the desktop or web app offline (D-59); type part of the note text; the local index returns results at once (D-74); open the note and edit it; the change syncs when online.
- **What good looks like:** results stay fast and complete without a network (D-59, D-74).
- **Example:** Maya finds `Launch plan.md` offline, edits it, and the change syncs when online.

#### Workflow: Find a past agent chat or run (Proposal)

- **Goal:** find the chat where an agent changed the pricing page.
- **Steps:** search for "pricing page"; filter kind "chats" to see matching agent chats (D-74); open the chat to see the plan, tool actions and diffs (D-60); filter kind "activity" to see the runs and file changes (D-66).
- **What good looks like:** chat text and the activity record are both searchable inside permissions (D-74).
- **Example:** Maya finds a run from last week and checks what the agent changed.

### Guides

#### Guide: Search and narrow results (Proposal)

1. Press the search shortcut or click the search bar (D-74).
2. Type a word or a name. Note and file names show first (D-74, D-117).
3. Use the filters: folder, tag, kind and date (D-74).
4. Pick a result with the arrow keys and press Enter to open it.
5. To jump to a note or file by name only, type its name; names show first (D-74, D-117).
6. To see only tasks or events, type the kind filter, for example `kind:task` or `kind:event` (**Proposal**).

## How agents work in it

### Agents search only inside their scope
Agents see search results only for items inside their scope and permissions; a personal agent never has more access than its owner. (D-23, D-74)

### Agents read comments
Agents can read comments through Agent OS. (D-33)

### Search is a tool for agents
**Proposal.** Search is a tool for agents. An agent searches notes, tasks, events, rows, comments, chats and the activity record before reading, and gets back links to the items it may open.

### Agents search the activity record
**Proposal.** Agents can search the activity record to explain what happened and when. (D-66)

### Agents suggest results
**Proposal.** An agent can suggest results or answer questions with links to the files and items it found. Results still follow the person's permissions.

### Agents save or watch a search
**Idea:** agents that can save a search as a view (D-36), or watch a search and report new matches.

### Agent search tools are open
**Open:** which search tools agents get (D-45), and whether plugins can use the index through the public API (scope mark Later, D-81).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled. Which parts of search belong to the core product and which are extra is **Open** (Q-72).

## What is proposed

- The search bar in the shell and the results groups, previews and match highlight.
- Filters as chips or a short filter row, with a date range picker.
- Typed filters such as `tag:launch`, `folder:projects`, `kind:task`, `after:2026-12-01`.
- "Search in this folder" from the file tree.
- Search inside open views, boards and databases (D-36).
- How the local index updates after a change, and how fast results show.
- Search covers all notes, files, tasks, events, rows, comments, chats and the activity record; build order is **Open** (Q-74).

## What is research

The old Search feature research describes search in other tools. It is not a choice.

## What is an idea

- Saved searches that become views (D-36).
- Semantic search with word meaning, not only exact words.
- Search inside images and PDFs (for example text in screenshots).
- An AI answer on top of results, with links to sources.
- Search across all of a person's workspaces at once (D-14).
- Search operators for fields and people, for example `assignee:sam` or `status:doing` (D-38, D-39).
- Search inside file history versions (D-58).

## Open questions

- The exact filter, ranking and grouping rules (from Q-63).
- How the local index works and where it is kept on each app; how it stays in step offline (D-59).
- How indexing works for local folders and outside drives (D-19, D-30), large files and large workspaces.
- How permissions combine with search: custom roles, per-field rules (D-37), public links (D-28) and chat privacy (D-74).
- Which fields are searchable, and whether front matter field names and values get their own filters (D-38).
- Whether search covers plugin data and full database app rows (D-40, D-80).
- Search inside notifications, views and forms answers.
- Which parts of search are core and which are extra (Q-72).

## Research

- [Search feature research](../../research/search/feature-research.md)
