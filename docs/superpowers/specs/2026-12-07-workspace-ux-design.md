# Agent OS workspace UX, recovery and repositories

Status: proposed design for approval. User confirmed the scope in Q35, not implementation. Date: 2026-12-07.
Baseline: canonical `/opt/data/agent-os/starter`, branch `Base/V0.0.1`, commit `1399c5294fd3ddcdb767518f2fd7e75912b3970f`. No pushes, deploys, installs or product-code changes authorized by this document.

## Intent and established requirements

Make Agent OS a coherent personal workspace, not a component-library showcase. Primary daily workflow: recorded agent activity → reviewed proposal → ordinary daily note in X. Projects/tasks support execution without creating a second source of truth. Single user for now; Omarchy host and Galaxy S25 browser share the account. Phone access still requires a reachable host; this work does not solve host availability.

Apply already-installed shadcn/ui and Animate UI to all six working surfaces: Today, Notes, Review, Projects, Kanban, Work. Improve navigation and actual behavior, not merely styling. Preserve dark-default/light-optional purple/blue identity, semantic colors paired with labels, existing stores, permission checks, revision protection and Obsidian-compatible references. Work execution remains explicitly simulated.

Also deliver ordinary-file browsing/editing, private Git-backed file recovery, existing-repository registration and repository cloning. Linear recovery history is separate from each repository's native source control.

## Approaches considered and selected

1. UI-only substitution: smallest option, rejected because it leaves broken workflows intact. Selected: product-wide component adoption plus workflow repair, sequenced in independently verifiable slices.
2. Notes/Review-only adoption: smaller staged alternative, rejected as the final scope; all six surfaces must converge on one interaction system.
3. Ordinary workspace `git add` history: rejected because nested repositories can become gitlinks and ignores/filters can omit or transform bytes. Custom content-addressed store: viable, but adds object persistence and maintenance machinery. Selected: independently initialized private bare Git object store, with application-owned traversal, raw blob/tree creation and linear checkpoint refs. Never initialize Git in the user's workspace or reuse its index.
4. Integrated IDE and Git client: deferred, with editor/repository seams retained. Selected: file workspace and host-native Git tools; no app staging, branching, merging, pushing, terminal, debugger or language server.

## UX structure — proposed design calls

These are builder recommendations derived from the agreed scope, not separately user-selected mockups. No visual comp has been approved.

Shell: labelled navigation for the six surfaces; utilities for permissions, recovery policy, repositories and sign-out rather than new primary tabs. Disabled future destinations remain distinguishable from working capabilities, without dominating navigation. Reuse semantic token bridge and local UI primitives, adding only controls actually needed. Do not introduce a second palette or generic card dashboard.

Desktop topology:

```
Navigation | Today: daily note / pending reviews / actionable tasks
Navigation | Notes: file tree/search | file editor or reader | optional history
Navigation | Review: filtered queue | current/proposed comparison | source context
Navigation | Projects: filtered list | outcome, linked tasks and notes
Navigation | Kanban: workflow columns with accessible task editing
Navigation | Work: selected task, brief, simulated output, outcome/completion
```

Phone: one focused pane at a time with labelled return actions; persist selected item, filters and scroll context. Review uses Current / Proposed controls with approval accessible after examining content. File history and restore previews must remain usable without horizontal page scrolling. Do not turn desktop columns into a long uncontrolled stack.

Use a URL-addressable surface and selected entity/path, with Back/Forward support and safe validation. Keep ephemeral drafts in session state while navigating; warn before reload/closing or actions that would discard drafts. Do not persist sensitive draft content to browser storage by default or claim cross-device draft sync. Preserve existing cross-surface intent consumption so remounts cannot replay actions.

Today: open/create today's ordinary note using local calendar date, pending Review entry, actionable tasks. Ingestion connection and execution capability are separate statuses.
Review: selected detail always belongs to the filtered queue; include conflict filtering. Show current target and exact proposed addition, including missing target. Approval/rejection advances to next pending item and retains access to the result. Rebase refreshes the comparison and requires new confirmation. One-proposal approval authorizes exactly that proposal's append and reviewed revisions; no folder-wide append/write grant. Server performs authorization and application through the existing write gate, not a client bypass. Explicit persistent grants show principal, workspace/path, verbs, session/task binding, effective permission and revocation; audit remains visible.
Notes: collapsible file tree, clearly labelled path/content search with visible failures, Markdown lists/links/code and ordinary text editing. Raw HTML disabled; sanitize navigation and never execute scripts or embed active workspace HTML/SVG in the app origin. Resolve Obsidian wikilinks using configured path rules; unresolved links remain explicit. Binary files get safe preview/download, not pretend text diffs.
Projects: preserve in-place task/note actions, archive+undo and shared stores. Correct Inbox-only next-action messaging. Kanban: preserve brief-before-Ready and outcome-before-Done. Work: save brief, inspect labelled simulation, record required outcome and complete via the same task API in place. Simulation completion is not task completion.
Motion: bounded, interruptible transitions for context/state changes; respect prefers-reduced-motion; never block input or loop decoratively. Keyboard navigation, focus restoration, accessible names, error announcements, adequate contrast and touch controls apply throughout.

## File scope and safety

Generalize the Markdown-only Store without weakening containment. Text files, attachments and repository working files are supported; notes retain existing APIs and semantics. User-created repositories remain usable in normal Git tools. Workspace can itself be a repository. `.git` directory or pointer file, external gitdirs, hooks, index, refs and remotes are never mutated by recovery.

Explicit recovery policy is separate from search/index exclusions and native `.gitignore`. Builder defaults proposed: exclude any `.git` metadata, dependency/build caches at any depth, `.env`/`.env.*` except `.env.example`, private-key filenames and app state/history directories. Display exclusions before initial capture and permit deliberate inclusion of ordinary excluded files, but never Git metadata, external symlink targets or history internals. Explain that filename exclusions cannot detect every secret. Do not silently apply `.gitignore` as the recovery policy. Dotfiles require policy checks rather than blanket rejection. Paths must remain within a registered workspace; reject symlinks/path traversal and prototype-like or malformed identifiers at every API boundary. Serve nontext bytes through authenticated endpoints with safe MIME/disposition and no active same-origin execution.

## Recovery engine

History location: configurable app-data directory outside all registered workspace roots and outside the synced vault, never committed into app source. Initialize an independent bare Git repository with a controlled configuration/environment. App calls raw object plumbing with `spawn` argument arrays, no shell, no user Git config/attributes/hooks or clean/smudge filters. Filenames are ingested as bytes via safe length/NUL-delimited protocols; no line-splitting filenames or shell interpolation. Capture selected working files recursively, including dirty/untracked native-repository files, never gitlinks. A manifest records workspace identity, paths, byte object IDs, mode where supported, actor, cause, time, parent and optional user label. Preserve empty directories explicitly in the manifest; Git trees alone do not retain them. Workspace registration and metadata stay outside restored content.

Each successful app create/save/move/delete, approved agent write and file restore records a checkpoint. Reconcile external edits at startup and while running using debounced observations with a periodic scan fallback. A stable scan checks file identity/metadata around reads and retries/refuses unstable captures. Do not claim one atomic filesystem instant across external writers; a checkpoint covers the verified observed bytes. Intermediate changes while the app is stopped cannot be reconstructed.

Before an app-controlled mutation, persist and verify the pre-change recovery state. Refuse mutation if that fails; keep the draft. Write via the common Store seam used by user CRUD, project-created notes and the agent gate. Use a durable operation journal connecting pre-state, intent, mutation and resulting checkpoint. If post-mutation capture fails, preserve pre-state and journal, surface a recovery-required state and retry/reconcile; never report fully protected success. Serialize app writes per workspace, recover interrupted operations on startup and keep read access available when safe. External writers cannot be locked by this process; retain revision checks and avoid overstating atomicity.

Retention: no automatic expiration or pruning. List storage usage; history deletion is a separate explicit destructive operation. Excluding a path affects future capture only. Purge must explain which checkpoints become unavailable/rewritten, require confirmation, remove reachable references to selected bytes and report its limits: no secure-erasure guarantee or off-device backup. Never run incidental Git GC as a privacy claim. No automatic remote pushes or cloud storage.

## Restore protocol

Read-only browse and preview show added/changed/removed paths, text diffs, binary status, exclusions and affected references. APIs use immutable snapshot IDs distinct from current revision hashes. A preview token binds workspace, selected snapshot/path scope, current observed revisions and recovery policy. Expire or reject changed previews.

For apply: authenticate user; verify target and plan; require stronger confirmation for workspace-wide changes; checkpoint current state; persist a resumable journal; apply only the reviewed path set without following symlinks; record restoration as a new checkpoint and retain intervening history. Refuse if workspace changed since preview. During multi-file apply, recheck each precondition, journal progress, halt/recover on external interference. Never advertise a multi-file restore as atomic. Do not silently delete concurrent additions.

Restore changes real files and propagates through Obsidian/Syncthing. It does not restore tasks/projects, grants, ingestion cursors, native Git metadata or app settings. Warn about broken file references without silently rewriting them. Files inside repositories appear as working-tree changes; branch/index stay untouched. Block app-driven whole-repository deletion and any workspace restore that would erase all working files of a detected repository until repository-preserving recovery exists. Individual working-file deletion/restoration is allowed with explicit preview. Detect repositories whose `.git` is a pointer file as well as directories. Recovery is not a complete native-repository backup.

## Repository registration and cloning

Register existing host folders as workspaces or discover repositories already within them. Prevent overlapping writable workspace roots; an inner repository is an entity within its existing workspace, not a competing owner. Paths resolve on the host, not the user's browser machine. Do not execute imported repo configuration merely to browse it.

Clone destination: registered workspace plus relative path/new-or-empty folder. Validate parent containment and symlinks, refuse nonempty targets, and reserve destination against concurrent jobs. Accept HTTPS or SSH URLs; forbid embedded passwords/tokens, local/file/ext transports and shell syntax. Use host-configured SSH keys/credential helpers through an explicit clone-only execution boundary: transport allowlist, argument arrays, redacted bounded output, timeouts and noninteractive failure. Do not invoke destination-repository scripts/hooks/filters, dependency installation, submodule initialization, project startup or LFS smudge. Host credentials are never returned to the browser or included in history. SSH host authenticity failures require host-side resolution, never disabled verification.

Clone job states: queued, running, checkpointing, ready, cancelled, failed. Pollable progress/cancellation; cancellation terminates child process tree and marks partial contents clearly. Stage in a reserved temporary sibling inside the workspace, exclude from capture, and publish the destination only after clone succeeds; cleanup may delete only paths proven owned by this job. Initial checkpoint failure leaves a visible unprotected repository with retry, not a ready/protected success. Clone preserves native `.git`; normal source-control operations remain outside the app.

## HTTP and demo boundaries

Reuse typed API and demo adapter parity. Demo supports in-browser file/history/diff/restore fixtures with explicit quota errors and versioned data migration, never reset visitor data. Use IndexedDB for bytes/history if localStorage cannot satisfy fixture limits; migrate only after preserving original data. Demo cannot access host paths, SSH credentials, clone URLs or provide a host backup; disable those actions with explanations, never fabricate jobs or Git protection. Real filesystem/Git/clone acceptance tests run against the real HTTP service using isolated temporary fixtures and local test Git remotes; network calls are not required for most tests.

## Delivery sequence and acceptance

1. Contracts and file safety; real Git object-store checkpoint/restore engine, journal recovery and typed demo parity.
2. Repositories and cloning on the protected file layer.
3. Product-wide component/navigation/draft foundation, then Today/Review/permissions, Notes/history/repos, Projects/Kanban/Work.
4. Integration, accessibility, performance/storage failure checks and browser validation on desktop and 390px/S25-class viewport. A small viewport check is not proof on physical S25 hardware; report that limit.

Every slice has failing-first tests, full `npm test` and `npm run build` gates, and local `[verified]` commits only when execution is authorized. Work remains on `Base/V0.0.1`; no extra branch/worktree absent actual parallel sessions. Push/deploy/remote account changes require separate approval.

Critical tests: traversal/symlink attacks; nested repos and Git pointer metadata unchanged; ignored/untracked/raw binary/CRLF byte roundtrip; interrupted writes/restores; storage-full before and after mutation; external races and stale previews; proposal one-use authority replay; draft navigation; filtered review selection; clone cancellation/credential redaction; demo migration/quota; keyboard/reduced-motion/phone complete workflows.

## Explicitly deferred, with seams kept

Native Git UI and full repository backup; full IDE and terminals; off-device backup and encryption-at-rest; continuous capture with host/app off; real agent execution; app chat and new integrations; multi-user tenancy. Stable workspace/repository/snapshot IDs and owning APIs keep these additive. None are implied by the use of Git or a UI library.

## Builder discretion

Choose exact component variants, copy, spacing, URL encoding, scan scheduling and efficient diff implementation within these guarantees. Benchmark large-file handling and set documented, visible limits before implementation; never silently omit oversized files. Confirm any proposed reduced safety/scope with the user. Do not reinterpret this design as approval to implement.
