# Question log

_Last updated: 2026-12-25._

An **Open** question is for the owner. Do not build on it. When the owner answers, add the answer to [Decisions](Decisions.md) and mark the question **Answered** with the decision ID.

## Remaining work

Product areas and Stage 1 quality targets are settled (D-428–D-447). Remaining items are deferred:

- Release planning: Version 0.1 scope, build order and release success criteria are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).
- Billing prices, invoices and payment details stay parked (D-256, Q-68).
- Later areas and their items stay outside the base product and Version 0.1 until a new owner decision (D-447).
- Stage 2: architecture, contracts, exact security standards, key management, abuse limits, sync mechanics, schema mappings and other named Stage 2 details.
- Stage 3: tech stack research and integration verification.
- Stage 4: screen layouts, look, copy and detailed workflow UI.
- Stage 5: exact specs, tests and agent tool names and parameters.

## Details by area

Follow the [PRD index](Master%20PRD.md#product-areas) to jump to a specific area. Product choices are settled; what remains in each area belongs to later stages or deferred release planning. See also [quality targets](#quality-targets) and [answered rounds](#answered).

### Workspace and folders

[Requirements](Master%20PRD.md#workspace-and-folders)

Rounds 36 through 39 settled capture, onboarding, starter layouts and sync controls. Remaining work belongs to these reviews:

- Capacity, offline, retention and limits are settled (NFR-01, NFR-03, NFR-07; D-428–D-442). No separate capture quota (D-301).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).
- Stage 2: sync frequency, three-way conflicts, Git branches and pushes (D-122).
- Stage 3: transcription and text recognition models and languages (D-291).
- Stage 4: onboarding copy, capture and conflict screens, scan controls and default shortcut keys (D-302).

### Editor

[Requirements](Master%20PRD.md#editor)

- Live collaboration is on all plans with fair use (D-430, D-436); release timing is deferred with release planning (D-116).
- Very large text files follow the settled thresholds: 1–10 MB read-only, above 10 MB a file card (D-434, D-109).
- Image sizes, storage and sync performance follow NFR-02, NFR-06 and NFR-07 (D-61, D-74, D-433, D-435). Offline copies, binary conflicts and retention follow D-59, D-120 and D-238.

### Tasks

[Requirements](Master%20PRD.md#tasks)

Rounds 43 and 44 settled task creation, checklist steps, status rules, sharing and imports (D-317 through D-324).

### Calendar

[Requirements](Master%20PRD.md#calendar)

- Exact `.ics` mechanics for repeat choices and exceptions, and sync mechanics for outside accounts (Stage 2; D-136, D-138).
- Recording and transcript files count toward storage; plan storage, 500 MB attachment and 1 MB indexing thresholds are settled (D-433, D-434, D-287). Stage 2 covers processing limits (D-291).
- Verify meeting provider requirements and access to recordings and transcripts in Stage 3 (D-326).

### Views and databases

[Requirements](Master%20PRD.md#views-and-databases)

- The exact agent tools for views, rows and forms (MCP design; D-150, D-171).
- Forms exclude file uploads (D-350). D-351 records the storage rule only if that changes later.
- Public form protections are settled in D-354. Exact rate limits belong to Stage 2 and NFR-04 (D-231).

### App shell

[Requirements](Master%20PRD.md#app-shell)

- Which shell tools, shortcuts and customisation options are in scope (Q-72).
- Empty, loading, error and no-permission state details are builder freedom (D-154).

### Agents

[Requirements](Master%20PRD.md#agents)

- Cloud agent limits are settled: Free 60 min, Personal 10 h, Team 40 pooled h per month; agents using your own API keys are uncapped (D-433).
- Verify connector and model integrations in Stage 3 (D-359, D-360). Any first-release subset is deferred with release planning (Q-72, Q-436–Q-440).

### Connections and plugins

[Requirements](Master%20PRD.md#connections-and-plugins)

- Built-in agent and model connectors are settled in D-359 and D-360.
- Stage 4: final wording of the permission summary and official review checklist (D-181, D-364, D-365).
- Stage 5: exact tool names and parameters within the approved plugin capabilities (D-171, D-180).
- Any Version 0.1 subset is deferred with release planning (Q-72, Q-436–Q-440).
- Exact webhook events, retry rules and signing (Stage 2, D-186).
- Exact abuse rate limits are Stage 2; plan limits are settled (D-231, D-433, D-187).
- Abuse rate limits and spam detection for reports (see [Security, privacy and compliance](Master%20PRD.md#security-privacy-and-compliance)).
- The plugin developer kit is Later. Define its contents when that work starts (D-187).

### Search

[Requirements](Master%20PRD.md#search)

- How the local index works and is stored (Stage 2, D-191), and how indexing stays in step with sync for local folders (Stage 2, D-192).
- Capacity targets and the 1 MB content indexing threshold are settled (D-434, D-435, D-375).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Comments and notifications

[Requirements](Master%20PRD.md#comments-and-notifications)

- Abuse controls and rate limits on public comment links (Stage 2, NFR-04).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Permissions and sharing

[Requirements](Master%20PRD.md#permissions-and-sharing)

- Publishing, custom domains, themes and search visibility stay outside the base product (D-213). Public links to notes remain separate (D-209).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Approvals and audit

[Requirements](Master%20PRD.md#approvals-and-audit)

- Stage 4: final layout of the approval and activity screens.
- Analytics stays outside the base product (D-221). Defer metrics, audience, opt-in rules, workspace versus individual reporting, retention and offline behaviour to that review (D-89, D-59).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Security, privacy and compliance

[Requirements](Master%20PRD.md#security-privacy-and-compliance)

- Which laws and contractual obligations apply (decided before public launch, D-232, D-395).
- Any compliance reports or audits beyond the launch assessment are not required before launch; future needs remain open (D-395).
- Stage 2: exact security standards, key management and the selected disclosed hosting region (D-230, D-394).
- Session wording belongs to Stage 4.
- What Admin and Security covers (Later, D-233).
- Which sign-in and provisioning standards to support; how company controls work with custom roles (D-37); who can claim a domain and what happens when people leave.
- Which plan includes admin features (D-61).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### History and Restore

[Requirements](Master%20PRD.md#history-and-restore)

- Stage 2: exact storage format and location for non-Git local folder history; Settings → Storage shows space used (D-402).
- Plan storage limits and history retention choices are settled (D-433, D-438).
- Stage 4: exact branch menus, labels and retention preview wording (D-237, D-238, D-401).
- Stage 5: exact agent history tool names and parameters (D-244).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Import, export and migration

[Requirements](Master%20PRD.md#import-export-and-migration)

- Stage 3 migration research: exact per-tool steps and field mappings (Q-74, D-253).
- Stage 3: exact per-tool link and attachment rewriting (D-62, D-68). Missing link targets are settled in D-408 and unmatched relations in D-409.
- Plan storage, attachment size and text thresholds are settled (D-433, D-434). Stage 2 covers long-file handling and download link lifetime (D-252).
- Stage 2: abandoned-import timeout (D-412), long-file handling and download link lifetime (D-252).
- Stage 4: exact import and export screen layout, per-tool options and zip folder names (D-251, D-413).
- What Backups and Transfers covers (**Later**, D-255).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Canvas

[Requirements](Master%20PRD.md#canvas)

- Stage 2: exact JSON Canvas schema mapping (D-258), offline canvas sync, and how live cards and connectors refresh when the real item changes (D-52, D-59, D-259).
- Stage 4: card and connector styling, canvas toolbar, gestures, phone layout and builder/run-history screens (D-261, D-263, D-264).
- Stage 5: exact agent canvas and workflow tool names and parameters (D-171, D-419, D-420).
- Canvas scale target is settled: up to 2,000 cards (D-435, D-263).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Outside tools

[Requirements](Master%20PRD.md#outside-tools)

- Stage 3: official setup guides and tested examples for common outside tools (D-423).
- Stage 2: exact format and permissions for a self-host admin's custom help or support link (D-426).
- Listed Ideas stay Ideas outside the base product and Version 0.1 until a new owner decision (D-424).
- Version 0.1 scope and build order are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

### Quality targets

All Stage 1 quality targets are settled (D-428–D-447). Remaining implementation details are owned by later stages:

- Stage 2: exact security standards, key management and abuse rate limits (D-230, D-231, D-445); sync and local folder mechanics (D-122).
- Stage 5: exact agent tool names and parameters (D-171, D-446).
- Release scope: Version 0.1, build order and release success criteria are deferred at the owner's request (Q-72, Q-74, Q-436–Q-440).

## Answered

Each answered question shows the full options that were available, then the choice the owner made.

### Round 71. Version 0.1 and build order (skipped 2026-12-25)

The owner skipped release shaping for now. These questions stay deferred; no decision was made.

**Q-436. Deferred. What belongs in Version 0.1?** A notes and agent core: web only, one person. Sign-in and guided first run; one workspace with a cloud folder of real files; Markdown notes with file tree, links, backlinks, quick open, tags and templates; quick checkbox tasks; search; personal built-in cloud agent plus connected outside agents, approvals and a basic activity record. No task board, calendar view or saved views. B personal day: everything in A plus task board/list, `.ics` calendar events with a calendar view, and saved views over notes, tasks and calendar with core fields. Full field types and databases come later. Still web only and one person. C personal day plus sharing: everything in B plus shared workspaces, invites, roles, public links and comments.

**Owner answer:** Deferred. Skipped for now; release shaping will be revisited later. No decision.

**Q-437. Deferred. Should export or import be in Version 0.1?** A include one-click full export in Version 0.1; selective exports and guided importers come later. B include full export and all base guided importers in Version 0.1. C leave both out of Version 0.1.

**Owner answer:** Deferred. Skipped for now; release shaping will be revisited later. No decision.

**Q-438. Deferred. What build order should follow Version 0.1?** A accept a revised seven-step order: 0.1 personal core; 0.2 sharing and teams; 0.3 sync, apps and history; 0.4 agents and automation; 0.5 knowledge extras; 0.6 apps and launch readiness. B move desktop and mobile apps earlier, alongside sync in 0.3. C move plugins and workflows earlier, into 0.2.

**Owner answer:** Deferred. Skipped for now; release shaping will be revisited later. No decision.

**Q-439. Deferred. How should we judge success for Version 0.1?** A a non-engineer signs up, finishes first run in 10 minutes or less, creates and links notes, creates and completes a task, adds an event, saves a view, finds content by search, has an agent edit inside scope, approves an out-of-scope change, sees it in the activity record, exports, and reopens the export. Tested with at least five non-engineers. B keep the current short statement: one note link survives rename, an agent edits inside scope and asks before restricted edits, and results appear in history and the record. C add that at least five invited testers must use it for a week before calling 0.1 done.

**Owner answer:** Deferred. Skipped for now; release shaping will be revisited later. No decision.

**Q-440. Deferred. Where should live collaboration ship?** A not in Version 0.1; ship it before public launch in a later milestone after core editing is stable; available on all plans. B in Version 0.1. C as an experimental opt-in in Version 0.1, then default later.

**Owner answer:** Deferred. Skipped for now; release shaping will be revisited later. No decision.

### Round 70. Security, compatibility and remaining targets (answered 2026-12-25)

These questions close NFR-04, NFR-05, NFR-08, NFR-09 and NFR-11.

**Q-431. Answered. How fast must revoked access take effect?** A (recommended) on the next request and within 5 seconds across apps for link off, role change, member removal, session end and connection removal; permission caches are not trusted past that. On an offline device, revoked access stops new sync when it reconnects; content already synced to that device cannot be remotely erased and is handled under device rules. B allow up to 1 minute. C also support remote wipe of synced local copies from the workspace. A matches "stops at once" with a testable bound.

**Owner answer:** A. Make revoked access stop on the next request and within 5 seconds across apps, with no remote erase of already-synced local content. D-443.

**Q-432. Answered. What are the oldest supported browser and OS versions at launch?** A (recommended) current and previous major versions of Chrome, Edge, Firefox and Safari; desktop Windows 11, the latest two major macOS versions and current Ubuntu LTS or Fedora; phones iOS 17+ and Android 12+. B support browsers from the last 2 years and older OS versions such as macOS 13 and Android 10. C latest browser versions only, Windows 11, latest macOS, iOS latest and Android 14+. A covers normal devices without chasing old ones.

**Owner answer:** A. Support the browser and OS versions in option A, from current/previous major browsers to Windows 11, latest two macOS, current Ubuntu LTS or Fedora, iOS 17+ and Android 12+. D-444.

**Q-433. Answered. Should the NFR-04 security target stand as written?** A (recommended) yes: no out-of-scope action without approval, revoked access stops, every run/action/approval/change is recorded, accounts resist guessing and session theft, keys never appear in files/logs/exports, public endpoints have rate limits, dependencies and secrets are scanned, and the independent pre-launch assessment stays (D-395). Exact standards, key management and abuse numbers are Stage 2. B add an annual external penetration test after launch. C require a formal compliance certification before launch. A keeps the decided baseline and avoids an unbudgeted launch gate.

**Owner answer:** A. Keep the NFR-04 security target as written, with Stage 2 exact standards, key management and abuse numbers. D-445.

**Q-434. Answered. Do the privacy, self-host/openness and agent parity targets stand as written?** A (recommended) yes: NFR-05 private-by-default controls and opt-in hosted reporting; NFR-09 one-click complete export that reopens without Agent OS, first-class self-host with no paid gate, upgrades without data loss; NFR-11 every person action has an agent tool with the same permissions, approvals and record, enforced by a parity checklist (D-98). B tighten by also requiring agent tools for future plugin-added actions. C loosen NFR-11 so some admin-only actions may lack a tool. A closes the remaining targets without expanding scope.

**Owner answer:** A. Keep the NFR-05, NFR-09 and NFR-11 targets and checks as written. D-446.

**Q-435. Answered. Should the remaining Later areas stay deferred as recorded?** A (recommended) yes: Publishing, Analytics, Admin and Security, Backups and transfers and public API/developer kit stay Later and outside the base product; their listed items stay Ideas and are revisited only by a new owner decision. B move one or more Later areas into the base product now. C drop the Later areas from the PRD. A keeps the agreed boundary and release playbook.

**Owner answer:** A. Keep Publishing, Analytics, Admin and Security, Backups and transfers, and the public API/developer kit Later, with their items as Ideas. D-447.

### Round 69. Retention, reliability, backups and run limits (answered 2026-12-25)

These answers close the remaining NFR-03 targets and deletion timing.

**Q-426. Answered. What retention choices should history and the activity record offer?** A (recommended) both default to keep forever; each offers 30 days, 90 days, 1 year or a custom number of days; history always keeps the latest version. Shorter retention removes affected versions or entries only after the existing preview, optional export and confirmation. Removed data is gone from active storage and normal backups expire on their rotation. B fixed choices only: 30, 90 or 365 days, with no custom period. C history may drop old versions automatically when storage is near the plan limit. A keeps the default safe and the controls practical.

**Owner answer:** A. Default retention to keep forever and offer 30 days, 90 days, 1 year or custom, with history keeping the latest version and confirmation before removal. D-438.

**Q-427. Answered. What uptime target should the hosted service aim for?** A (recommended) 99.9% monthly availability for the hosted service, excluding announced maintenance; planned maintenance is announced ahead and aimed at zero downtime, and self-host has no uptime promise from the Agent OS team. B 99.5%. C 99.95%. A is credible for launch and can rise later.

**Owner answer:** A. Set hosted uptime at 99.9% monthly excluding announced maintenance, with no uptime promise for self-host. D-439.

**Q-428. Answered. What backup and recovery targets should the hosted service meet?** A (recommended) recovery point within 1 hour, recovery time within 4 hours for a major outage, daily restore points kept 30 days, and restore drills before launch and quarterly. B recovery point 24 hours, recovery time 24 hours, backups kept 7 days. C recovery point 5 minutes, recovery time 1 hour, backups kept 90 days. A balances safety and cost.

**Owner answer:** A. Set recovery point 1 hour, recovery time 4 hours, 30-day daily restore points and restore drills. D-440.

**Q-429. Answered. How should failed calls, retries and run limits behave?** A (recommended) outside calls such as webhooks and plugin tools time out after 30 seconds and safe retries happen at most 3 times with backoff; agent and workflow runs have no fixed total time, stop after 3 consecutive failures or when cancelled, and always leave a record; waits for approval do not count toward failure limits; a scheduled run never starts a second copy while one is still running. B cap every agent or workflow run at 5 minutes with one retry. C retry failures until they succeed. A prevents loops and runaway cost.

**Owner answer:** A. Use 30-second call timeouts, up to 3 safe retries with backoff, stop runs after 3 consecutive failures, ignore approval waits and prevent overlapping scheduled runs. D-441.

**Q-430. Answered. How quickly should deleted workspaces and accounts be permanently removed?** A (recommended) deleting a workspace removes access at once and permanently removes cloud data, history, app data and backups within 30 days; there is no self-serve restore during that window because archive is the recoverable option; local folders stay on their drives (D-121). Account deletion removes personal data within 30 days while workspace comments and record entries stay as "Deleted member" (D-225). B keep a 30-day self-serve restore window for deleted workspaces. C remove everything immediately. A keeps archive and delete clearly different.

**Owner answer:** A. Remove deleted workspaces and account personal data within 30 days, with no self-serve restore window for deleted workspaces. D-442.

### Round 68. Capacity and plan limits (answered 2026-12-25)

Concrete numbers replace the open NFR-07 placeholders. Prices, invoices and billing UI stay parked (D-256).

**Q-421. Answered. What should the hosted plan limits be?** A (recommended) Free: 1 GB storage, 2 members and 60 cloud agent minutes per month per workspace; Personal: 50 GB, 5 members and 10 hours per month; Team: 500 GB, 25 members and 40 pooled hours per month, plus shared controls and support (D-48, D-61). B leaner: Free 500 MB / 1 member / 30 min; Personal 20 GB / 3 members / 5 h; Team 200 GB / 10 members / 20 h. C generous: Free 5 GB / 5 members / 2 h; Personal 200 GB / 10 members / 25 h; Team 1 TB / 50 members / 100 h. A gives a useful free tier and clear paid room.

**Owner answer:** A (option A, with unlimited agents through your own API keys.) Use the Free/Personal/Team limits in option A, with cloud agent minutes only for Agent OS-hosted runs and no cap on agents using your own model API keys. D-433.

**Q-422. Answered. What text and attachment size thresholds should apply?** A (recommended) text files up to 1 MB are fully indexed and editable; 1–10 MB open read-only with a warning; above 10 MB show a file card with download; search indexes content up to 1 MB and larger files stay searchable by name and path only (D-109, D-375). Any attachment can be up to 500 MB, subject to plan storage. B 5 MB editable, 50 MB read-only, 2 GB attachments. C 512 KB editable, 5 MB read-only, 100 MB attachments. A keeps the editor fast and still handles large files safely.

**Owner answer:** A. Use the 1 MB editable/indexed, 1–10 MB read-only and 500 MB attachment thresholds in option A. D-434.

**Q-423. Answered. What scale targets should the app meet?** A (recommended) no hard folder count; 100,000 files per workspace and 10,000 notes per folder tested and kept responsive; databases stay usable past 10,000 rows with paging; a canvas holds up to 2,000 cards on web and desktop and opens large canvases on phones for viewing and simple edits (D-263). B 10,000 files total, 1,000 per folder, 1,000 rows and 500 cards. C 1,000,000 files, 100,000 per folder, 100,000 rows and 10,000 cards. A matches the success statements without overpromising.

**Owner answer:** A. Use the scale targets in option A: no hard folder count, 100,000 files per workspace, 10,000 notes per folder, databases past 10,000 rows and canvases up to 2,000 cards. D-435.

**Q-424. Answered. What happens at a plan limit, and what does fair use cover?** A (recommended) warn before limits, block only new work that would increase usage, and never block reading, editing existing content or export, or delete data; lowering a plan stops new growth until back under the limit; fair use covers hosted storage, cloud agent time, concurrent live editors and public link traffic; no separate plugin quota (D-181). B give a 7-day grace period then lock the workspace read-only. C allow paid overage (billing is parked). A is safe and predictable.

**Owner answer:** A. Warn before limits, block only new growth, never block reading/editing existing content or export, never delete data, and apply the fair-use list with no plugin quota. D-436.

**Q-425. Answered. Should self-hosted installs have plan limits?** A (recommended) self-host has no plan limits by default; an admin can set workspace quotas if they want, and unlimited is allowed; abuse rate limits remain adjustable as decided (D-231). B self-host uses the same plan numbers as hosted. C self-host is permanently unlimited and not configurable. A keeps self-host free and useful for organisations.

**Owner answer:** A. Give self-hosted installs no plan limits by default, with optional admin quotas. D-437.

### Round 67. Speed, offline and ease of use targets (answered 2026-12-25)

Most base requirements are decided. These questions set the measurable targets and checks for NFR-01, NFR-02, NFR-06 and NFR-10.

**Q-416. Answered. What speed targets should we set?** A (recommended) workspace home within 2 s, a note opens within 300 ms, search shows results within 1 s, and typing has no visible lag on a normal laptop; on a phone or slower network the first-load numbers may be up to twice as long, while local opens and typing stay instant. B the same first-load numbers on every device and network. C loosen the numbers to 3 s home, 500 ms note and 2 s search. A is fast on normal hardware and realistic on phones.

**Owner answer:** A. Set 2 s home, 300 ms note open, 1 s search and no typing lag on a normal laptop, with up to twice the first-load time on phones or slow networks while local opens and typing stay instant. D-428.

**Q-417. Answered. What should offline mode guarantee?** A (recommended) full offline reading and editing of synced content for as long as needed; changes sync on reconnect; cloud agents pause offline while a configured local model can run; the local copy uses available device storage with a warning before space runs out; overlapping changes surface as soon as both sides sync and wait for a person. B allow offline editing for 7 days, then read-only until sync. C keep only recently opened items offline. A matches the promised full offline copy (D-59).

**Owner answer:** A. Guarantee indefinite offline reading and editing of synced content, sync on reconnect, pause cloud agents, warn before device space runs out, and surface conflicts on sync. D-429.

**Q-418. Answered. Is live co-editing available on every plan?** A (recommended) yes, live collaboration on an item is part of the base product on all plans (D-96); concurrency and resource limits belong to the capacity round. B paid plans only. C viewers can always watch live, but editing live requires a paid plan. A keeps live collaboration a base feature.

**Owner answer:** A. Make live co-editing available on every plan. D-430.

**Q-419. Answered. What is the first-run ease-of-use bar?** A (recommended) a non-engineer finishes first run and connects an agent or model in 10 minutes or less without help; test with at least five non-engineers before release on sign up, pick a use, connect or skip a model, create and share a note, create a task, comment and approve an agent request. B aim for 5 minutes. C allow 15 minutes. A is a clear, testable bar (D-18, D-47).

**Owner answer:** A. Set a 10-minute first-run bar tested with at least five non-engineers on the listed core tasks. D-431.

**Q-420. Answered. Which screens should get manual accessibility passes first?** A (recommended) sign-in and first run, note editor, task views, search, comments and notifications, and agent approvals; every other screen still passes automated checks and core-task keyboard and screen-reader checks before release. B every screen gets a manual pass before release. C only first run and the editor. A covers every core workflow without delaying release for every settings screen.

**Owner answer:** A. Manually check the listed core screens first, with automated and core-task checks on every screen before release. D-432.

### Round 66. Outside tool support, ideas and help links (answered 2026-12-25)

The boundary is settled (D-267–D-273): Agent OS does not build a browser, server manager or support desk. These questions settle how people get help connecting outside tools and what happens to the Ideas.

**Q-411. Answered. How should common outside tools be supported?** A (recommended) support them through open standards such as MCP and plugins in the directory, with official setup guides and tested examples; ship no built-in browser, server or support panels and no bundled proprietary integrations. B build first-party integrations for a few common tools. C provide no setup guides and rely on the community. A keeps the boundary clear while making connections practical.

**Owner answer:** A. Support outside tools through open standards and directory plugins with guides, without built-in panels. D-423.

**Q-412. Answered. What happens to the outside-tool Ideas?** A (recommended) keep them listed as Ideas in the PRD, not in the base product or Version 0.1; they are revisited only by a new owner decision. B remove them from the PRD. C commit them to the roadmap. A keeps the record without committing engineering time.

**Owner answer:** A. Keep outside-tool ideas listed in the PRD outside base and Version 0.1. D-424.

**Q-413. Answered. How should people reach Agent OS help on the hosted service?** A (recommended) Settings → Help links to the docs, the open repository and the hosted support channel; there is no in-app ticket desk or feedback widget. B add a basic support ticket form for hosted accounts. C provide no in-app help links. A matches D-273 and keeps support in the chosen channels.

**Owner answer:** A. Put help links to docs, repository and the hosted support channel in Settings → Help. D-425.

**Q-414. Answered. Can a self-hosted install set its own help or support link?** A (recommended) yes, a self-host admin can configure a help or support link for their workspace; the default remains the official docs and open repository. B no, self-hosted installs always show only the official links. A lets organisations point people at their internal help desk without building one.

**Owner answer:** A. Let self-host admins configure a custom help or support link. D-426.

**Q-415. Answered. Should outside-tool plugins have any special agent rules?** A (recommended) no; a plugin-provided outside tool becomes an ordinary agent tool. It needs its connection, follows scope, permissions and approvals, and records actions in the activity record (D-23, D-45, D-46, D-66, D-271). B only allow read-only outside-tool actions from agents. A keeps one rule set for every agent tool.

**Owner answer:** A. Treat plugin-provided outside tools as ordinary agent tools with the same rules. D-427.

### Round 65. Canvas views, agent editing and plugin pieces (answered 2026-12-25)

**Q-406. Answered. How should cards and groups use different view formats?** A (recommended) lets a card or group switch between card, list, table and board views, saving the choice with the canvas while the underlying item stays live. B gives every card one fixed look. A lets people choose the format that fits a planning board or list without making copies.

**Owner answer:** A. Let cards and groups switch between card, list, table and board views, saved with the canvas. D-418.

**Q-407. Answered. What can agents do with canvases?** A (recommended) agents read canvas files as structured nodes and links and can create a canvas, add, move, group and connect cards, fill a frame with notes from a folder, turn cards into tasks or notes and summarise a canvas into a note. Changes stay inside scope and go in history and the activity record; outside scope they need approval (D-23, D-66, D-240). B agents can only read and summarise canvases, not change them. C agents cannot read or change canvases until a plugin adds that ability. A supports agent-built maps under the same rules as other file edits.

**Owner answer:** A. Allow agents to read and change canvases within scope, with history and activity records and approval outside scope. D-419.

**Q-408. Answered. Can agents help with the workflow builder?** A (recommended) agents can inspect a workflow, suggest a branch or fix a failing step, and test-run it on a sample item (D-264). Turning on or changing a live workflow still needs the manage workflows permission (D-260). B keeps the builder manual only. A helps diagnose failures without bypassing workflow controls.

**Owner answer:** A. Allow agents to inspect, suggest fixes and test workflows on sample items, with live changes still gated by the manage workflows permission. D-420.

**Q-409. Answered. Can plugins extend canvases and workflows?** A (recommended) plugins can add new card types, canvas tools and panels, and their triggers can start workflows or agents through approved events (D-80, D-180, D-186). Plugin pieces follow the same permissions and shell-slot rules. B keeps canvas card types and tools built-in, with plugins limited to external webhooks. A lets Canvas grow through plugins within the approved boundaries.

**Owner answer:** A. Allow plugins to add card types, canvas tools and panels, and triggers that start workflows or agents through approved events. D-421.

**Q-410. Answered. Can an agent drive another person's canvas view in real time?** A (recommended) no. Agents edit the canvas file inside their scope and show presence and diffs after approval (D-265); each person controls their own pan, zoom and selection. B yes, an agent can pan, zoom and highlight for everyone or a chosen viewer during a live session. A keeps each person's viewport under their own control.

**Owner answer:** B, gated behind permission/approval. The agent may drive a viewer’s canvas only after that viewer grants permission or approves the request; any viewer can stop it at once. Allow an agent to drive a live canvas view only with that viewer’s permission or approval, stoppable at once. D-422.

### Round 64. Import surfaces, agent help and plugin importers (answered 2026-12-25)

**Q-401. Answered. Where should import and export live?** A (recommended) keeps Import at the end of first run and workspace home, and also adds Settings → Import. Export lives in Settings → Export and in menus for notes, folders, views and databases. B keeps Import at end of first run and workspace home only, and Export in Settings only. A keeps both reachable after setup and from the item being exported.

**Owner answer:** A. Offer Import in settings as well as first run and workspace home, and Export in settings and item menus. D-413.

**Q-402. Answered. How should import runs and agent-started imports be recorded?** A (recommended) records every import in the activity record with source tool, target folder, counts and report; agents with import permission can start imports inside their scope and need approval outside it (D-23, D-45, D-66, D-247). B records every import the same way, but agents cannot start imports and only help afterward. C records only agent-started imports and lets agents start inside scope. A keeps all import work traceable and treats imports like other scoped agent actions.

**Owner answer:** A. Record every import and allow permitted agents to start imports within scope. D-414.

**Q-403. Answered. Should the import report offer agent follow-up actions?** A (recommended) offers optional actions on the report to fix broken links, suggest tags and folders, add front matter, create a view by proposing fields and write a change summary. Each action follows agent scope and approvals (D-23, D-46). B leaves these as ordinary chat requests with no built-in report actions. A makes cleanup discoverable without editing anything automatically.

**Owner answer:** A. Offer optional agent cleanup actions on the import report. D-415.

**Q-404. Answered. Can plugins add importers?** A (recommended) yes, plugins can add importers using the same preview, report and permission checks (D-80, D-180, D-253). B keeps importers built-in only. A lets the list of supported tools grow without a core release.

**Owner answer:** A. Let plugins add importers with the same checks. D-416.

**Q-405. Answered. Can an agent preparing an export add a summary file?** A (recommended) yes, an agent can add an optional clearly named summary file describing what was included and the formats used. It must not name or describe inaccessible items; it may only note that some content was excluded by permissions. B exports contain only content and the fixed README. A helps recipients understand an export without exposing restricted content.

**Owner answer:** A. Allow agents to add an export summary that omits inaccessible content. D-417.

### Round 63. Import mappings, phone export and temporary files (answered 2026-12-25)

D-253 and D-254 define the base importers and database conversion. Exact per-tool field mappings stay for migration research. These questions settle what people see when an import cannot map something.

**Q-396. Answered. What should happen to a link whose target is not imported?** A (recommended) keeps the link text as plain text and lists the missing target in the import report. B creates a placeholder note for each missing target. C removes the link text. A preserves the writing without inventing empty notes.

**Owner answer:** A. Keep missing link text as plain text and report the target. D-408.

**Q-397. Answered. How should relations between imported database entries arrive?** A (recommended) turns matched relations into link fields pointing to the imported rows, and lists unmatched targets in the report. B converts every relation to a plain-text list of names. C leaves relation fields out. A keeps relations usable in views and agents.

**Owner answer:** A. Convert matched relations to link fields and report unmatched targets. D-409.

**Q-398. Answered. Can people export from a phone?** A (recommended) offers every export scope on phones; large exports run in the background and notify the person when ready. B limits phones to single notes and small folders, with whole-workspace exports on web and desktop. A keeps the promise of full parity across apps (D-54, D-57).

**Owner answer:** A. Offer all export scopes on phones with background jobs and notifications. D-410.

**Q-399. Answered. What should exporting a saved database view as CSV include?** A (recommended) defaults to the view's visible columns, filters and sort, with an option to export the full database. B always exports the full database. A makes the file match what the person sees.

**Owner answer:** A. Default CSV exports to visible columns, filters and sort, with full-database option. D-411.

**Q-400. Answered. What happens to files uploaded for an import?** A (recommended) deletes the uploaded file and temporary extracted data when the import finishes, is cancelled or is abandoned, and keeps only the report and import settings. B retains uploads until the person deletes them. A limits how long personal data sits in temporary storage.

**Owner answer:** A. Delete uploads and temporary data after completion, cancellation or abandonment. D-412.

### Round 62. Restoring folders, retention and history filters (answered 2026-12-25)

**Q-391. Answered. What should restoring a folder version do?** A (recommended) previews the files to restore, bring back or remove, then makes the folder match that version and records new versions for the changes. Removed files stay recoverable in history. B restores only files that existed at that version and leaves newer files in place. A makes a folder restore complete while remaining reversible.

**Owner answer:** A. Preview folder restores, make the folder match the version and keep removed files recoverable. D-403.

**Q-392. Answered. What should happen before shorter history retention removes versions?** A (recommended) shows how many versions and which date range each affected folder loses, offers a history export and requires confirmation. Always keep the latest version (D-238). B requires a completed export before confirmation. A preserves owner control without forcing an export.

**Owner answer:** A. Preview affected versions and dates, offer export and require confirmation. D-404.

**Q-393. Answered. How should History be narrowed down?** A (recommended) combines filters for person, agent or workflow, date range, branch and file or folder, plus search in version messages. B offers actor and date filters only. A isolates one helper's changes on a branch without scanning the whole timeline.

**Owner answer:** A. Use filters for actor, date, branch and path plus message search. D-405.

**Q-394. Answered. Can a saved version message be edited later?** A (recommended) allows editing the message without changing file content and marks the version "edited". B freezes messages after saving. A corrects typos and clarifies checkpoints without changing the content.

**Owner answer:** A. Allow editing messages and mark them edited. D-406.

**Q-395. Answered. Can agents save named versions before a big edit?** A (recommended) yes, inside their edit scope without asking; outside scope they need approval, as with edits (D-23, D-244). B keeps named checkpoints manual only; agents continue to create automatic versions when they finish a change. A lets helpers mark a clean rollback point before large changes.

**Owner answer:** A. Allow agents to save named versions inside scope without asking. D-407.

### Round 61. History panel, branches and local history (answered 2026-12-25)

[Requirements](Master%20PRD.md#history-and-restore)

**Q-386. Answered. How should version comparison work?** A (recommended) lets someone choose any two versions and see changed files with a line diff, with a side-by-side view available for text files. B compares only a selected version with the one before it, using inline diff only. A supports branch review and comparing named checkpoints.

**Owner answer:** A. Compare any two versions with changed files, line diffs and optional side-by-side view for text. D-398.

**Q-387. Answered. What happens when someone restores an older version?** A (recommended) creates a new version with the restored content and a message naming the source version; older and newer versions stay. B moves the file back to the old version and removes versions made after it. A preserves history and makes the restore reversible.

**Owner answer:** A. Restore by creating a new version naming the source and keeping all versions. D-399.

**Q-388. Answered. Can people create named versions by hand?** A (recommended) adds Save version in the file menu and History panel, with an optional message; automatic versions continue at natural points (D-239). B keeps versions automatic only, with optional messages added after. A marks checkpoints before a big edit or handoff.

**Owner answer:** A. Add Save version with an optional message. D-400.

**Q-389. Answered. What happens when deleting a branch with unmerged changes?** A (recommended) shows how many changes are not on `main`, offers merge or export and deletes only after explicit confirmation. B blocks deletion until the branch is merged. C deletes immediately. A prevents accidental loss without forcing a merge.

**Owner answer:** A. Warn about unmerged changes, offer merge or export and require confirmation. D-401.

**Q-390. Answered. Where should history for non-Git local folders live?** A (recommended) keeps versions in Agent OS history storage separate from the user folder, with Workspace and retention rules (D-238, D-242), and shows space used in Settings → Storage. Exact format and location are Stage 2. B keeps a hidden history folder inside the local folder so it travels with copies. A avoids adding hidden files that other sync tools may upload.

**Owner answer:** A. Store local folder history separately in Agent OS history storage and show its space. D-402.

### Round 60. Hosted privacy and launch requirements (answered 2026-12-25)

**Q-382. Answered. How many storage regions should hosted workspaces offer at launch?** A (recommended) starts with one disclosed region for workspace data and backups, selected during architecture review. B lets workspace creators choose between EU and US regions at launch. A keeps the first deployment simpler. This does not decide which laws apply (D-232).

**Owner answer:** A. One disclosed hosting region selected during architecture review. D-394.

**Q-383. Answered. What security review should be required before public launch?** A (recommended) requires an independent security assessment, remediation of critical and high-risk findings and a public security overview. B also requires a formal third-party compliance report before launch. Both require checking applicable legal and contractual obligations separately.

**Owner answer:** A. Independent security assessment, fix critical and high-risk findings and publish a security overview. D-395.

**Q-384. Answered. How long should the hosted service keep optional usage and error reports?** A (recommended) deletes them after 30 days. B keeps them for 90 days. A provides a short investigation window without retaining long-term diagnostics. This does not affect the workspace activity record.

**Owner answer:** B. Keep optional hosted reports for 90 days. D-396.

**Q-385. Answered. Should people be able to inspect optional reports?** A (recommended) provides a sample usage report and a local preview of the next error report in Settings → Privacy. B shows a plain-language field list only. A lets someone check what a sanitised trace looks like before sharing it.

**Owner answer:** A. Show a sample usage report and a local preview of the next error report. D-397.

### Round 59. Sessions and optional diagnostic data (answered 2026-12-25)

D-89 and D-232 make hosted usage and error reporting opt-in. Self-hosted installations send nothing to the hosted service. These questions do not change the workspace activity record.

**Q-377. Answered. How long should a remembered session last?** A (recommended) requires sign-in again after 30 days. B uses seven days. C uses 90 days. A balances convenience with periodic sign-in (D-228).

**Owner answer:** A. Require sign-in again after 30 days. D-389.

**Q-378. Answered. How should people choose whether to stay signed in?** A (recommended) leaves Remember this device unchecked on the web and enabled by default in installed apps. B leaves it unchecked everywhere. Both let the person change it during sign-in. A helps avoid leaving a browser signed in on a shared computer.

**Owner answer:** A. Off by default on web, on in installed apps. D-390.

**Q-379. Answered. How should hosted users control optional data collection?** A (recommended) offers separate usage and error reporting switches in Settings → Privacy, both off by default. B combines them in one opt-in switch. Turning either setting off stops that collection immediately. A lets someone report errors without sharing feature usage.

**Owner answer:** A. Separate opt-in switches with immediate opt-out. D-391.

**Q-380. Answered. What can usage reports contain?** A (recommended) allows feature counts, app version and platform only. B adds session duration and performance timings. Both exclude workspace content, file names, prompts and account identifiers. A answers which features are used with fewer details.

**Owner answer:** A. Feature counts, app version and platform only. D-392.

**Q-381. Answered. What can error reports contain?** A (recommended) includes error code, app version, platform and a sanitised stack trace. B sends the same details without the stack trace. Neither includes raw logs, secrets, paths or workspace content. A helps locate a failure without collecting the document that triggered it.

**Owner answer:** A. Error code, app version, platform and sanitised stack trace. D-393.

### Round 58. Agent approvals and activity history (answered 2026-12-25)

**Q-373. Answered. What should an approver see before deciding?** A (recommended) adds an inline preview when available, such as a file diff or outgoing message, alongside the action, target, requester and reason (D-215). B keeps the summary and opens the preview separately. A lets someone check the actual change without leaving the request.

**Owner answer:** A. Show the inline preview when available. D-385.

**Q-374. Answered. How should lasting approval be presented?** A (recommended) makes Allow once and Deny the primary actions and puts Always allow this step behind a separate choice showing the exact rule. B shows all three together. A reduces accidental lasting grants without changing who can approve (D-216).

**Owner answer:** A. Keep lasting approval separate and show the exact rule. D-386.

**Q-375. Answered. How should the activity record be filtered?** A (recommended) combines text search with date range, person or agent, action, item and outcome filters. B offers only search, date and actor filters. A makes it easy to isolate failed edits by one agent.

**Owner answer:** A. Include text search and all listed filters. D-387.

**Q-376. Answered. What should happen before shorter retention removes activity entries?** A (recommended) shows the affected count and date range, offers an export and requires confirmation. B shows the same preview and requires a completed export before confirmation. A lets owners preserve records when needed without forcing a separate copy. The default remains keep forever (D-218).

**Owner answer:** A. Preview affected entries, offer export and require confirmation. D-388.

### Round 57. Workspace invitations (answered 2026-12-25)

D-208 covers email invitations and invite links with a chosen role. These questions concern joining a workspace, not opening a public note.

**Q-369. Answered. When should invite links expire?** A (recommended) defaults to seven days with options for one day or 30 days. B also permits no expiry until revoked. A limits how long a forwarded link works.

**Owner answer:** B. Include no expiry alongside one, seven and 30 days. D-381.

**Q-370. Answered. How many people can use an invite link?** A (recommended) defaults to one acceptance and lets the inviter set a higher use limit for a group. B allows unlimited acceptances until expiry or revocation. A lets someone invite a group of five without leaving extra places open.

**Owner answer:** A. Single use by default with a configurable group limit. D-382.

**Q-371. Answered. Who can accept an email invitation?** A (recommended) requires the invited email to be verified on the accepting account. B lets a different signed-in account request approval from the inviter. A keeps a forwarded email from granting membership to someone else.

**Owner answer:** A. Require the invited email to be verified on the accepting account. D-383.

**Q-372. Answered. What should the recipient see before joining?** A (recommended) shows the workspace name, inviter, role and a plain-language access summary before Accept or Decline. B shows the workspace name and role only. A tells someone what they will be able to do before joining.

**Owner answer:** A. Show workspace, inviter, role and permission summary. D-384.

### Round 56. Daily summary emails (answered 2026-12-25)

The summary is opt-in. Time-sensitive notices still follow D-202. Current access and preview settings apply (D-205).

**Q-365. Answered. When should the summary arrive?** A (recommended) defaults to 08:00 in the person's time zone, adjustable in Settings. B fixes it at 08:00 local time. A accommodates different working hours.

**Owner answer:** A. Default to 08:00 local time, adjustable in Settings. D-377.

**Q-366. Answered. What should the summary cover?** A (recommended) includes unread comments, task updates and file changes since the last summary, plus outstanding approvals and failed runs that still need attention. B includes all activity since the last summary, even if read. A keeps the email focused on unfinished work.

**Owner answer:** A. Include unread updates and unresolved items. D-378.

**Q-367. Answered. How should multiple workspaces appear?** A (recommended) sends one email with a section per workspace. B sends a separate email per workspace. A reduces inbox volume, while B keeps work and personal activity separate.

**Owner answer:** A. Send one email grouped by workspace. D-379.

**Q-368. Answered. What happens on a quiet day?** A (recommended) skips the email if there is nothing to report. B sends a brief all-clear message. A avoids empty notifications.

**Owner answer:** A. Skip empty summaries. D-380.

### Round 55. Search filters and large files (answered 2026-12-25)

**Q-361. Answered. Should search accept typed filters?** A (recommended) accepts `tag:launch`, `folder:projects`, `kind:task` and `after:2026-12-01` alongside filter chips. B uses chips only. A lets someone narrow results without leaving the keyboard (D-190).

**Owner answer:** A. Support typed filters and visual chips. D-373.

**Q-362. Answered. Should people be able to filter by note properties?** A (recommended) adds a field and value picker for permitted properties, such as status equals doing. B keeps property values searchable as ordinary text only. A distinguishes a status from a word in the note body. Dedicated typed field operators remain separate from this choice (D-196).

**Owner answer:** A. Add the property and value picker. D-374.

**Q-363. Answered. What happens when a text file exceeds the indexing limit?** A (recommended) keeps the file searchable by name and path, labels it as not indexed for content and leaves the exact threshold to NFR-07. B indexes the first part and marks results as partial. A avoids presenting an incomplete search as a full one.

**Owner answer:** A. Keep name and path search with a clear label. D-375.

**Q-364. Answered. How should search results work from the keyboard?** A (recommended) offers a shortcut from any screen, arrow keys to navigate, Enter to open and a highlighted preview with the source. B adds a full preview pane for the selected item. Both apply current access checks (D-193). A keeps quick navigation compact.

**Owner answer:** A. Use keyboard navigation and highlighted result previews. D-376.

### Round 54. Plugin access and starter workspaces (answered 2026-12-25)

**Q-357. Answered. Which parts of the interface can plugins extend at launch?** A (recommended) limits extensions to the five slots in D-160: panels, tabs, views, commands and status items. B also adds context menu actions and toolbar buttons. A keeps the core controls predictable.

**Owner answer:** B. Include context menu actions and toolbar buttons. D-369.

**Q-358. Answered. What happens when a plugin adds a permission?** A (recommended) keeps the last approved version running until the new permission is accepted. B pauses the plugin until someone accepts or rejects the update. Neither grants new access automatically (D-178). A avoids interrupting a working automation.

**Owner answer:** B. Pause the plugin until the update is accepted or rejected. D-370.

**Q-359. Answered. What happens to linked rows after a plugin is removed?** A (recommended) retains the last synced data as read-only rows marked Disconnected, subject to workspace permissions. B removes linked rows and keeps only explicitly copied content. Both stop all plugin activity (D-179). A preserves references in existing views.

**Owner answer:** A. Retain read-only rows marked Disconnected. D-371.

**Q-360. Answered. How should starter workspaces limit sample content?** A (recommended) caps each starter at 10 sample notes, 20 sample records and 10 MB of attachments. B uses a single 10 MB total limit without item counts. A keeps a starter from creating hundreds of tiny records.

**Owner answer:** B. One 10 MB total cap with no item-count limits. D-372.

### Round 53. Plugins and sharing library reviews (answered 2026-12-25)

**Q-352. Answered. How should account access be explained?** A (recommended) adds a plain-language summary of what the plugin reads, changes and sends outside the workspace, above the full permission list. B keeps the standard safety note and full list only. A makes the difference between reading and sending mail clear before install.

**Owner answer:** A. Plain-language summary above the full permission list. D-364.

**Q-353. Answered. How should official plugin review work?** A (recommended) runs automated checks followed by a human review against the public checklist, with reasons and resubmission if rejected. B uses human review only. Both apply to official updates, not initial Community listings (D-181).

**Owner answer:** A. Automated checks and human review, with reasons and resubmission. D-365.

**Q-354. Answered. What review timeline should authors see?** A (recommended) shows status and an estimated wait when enough review data exists, without a guaranteed deadline. B commits to a first response within seven working days. A avoids promising a turnaround before staffing is known.

**Owner answer:** A. Show status and an estimate when data allows. D-366.

**Q-355. Answered. How should non-plugin items earn a Reviewed badge?** A (recommended) applies the relevant checklist items, including checking for private content and testing installation. B leaves all non-plugin items labelled Community without a review option. A gives people a way to identify checked templates and starter workspaces.

**Owner answer:** B. Community only for non-plugin items. D-367.

**Q-356. Answered. How should plugin records appear in a full database?** A (recommended) shows linked, read-only rows by default, with write-back only when the plugin supports it and the person has permission. B imports independent editable copies. A keeps the outside source authoritative, for example when viewing a synced issue.

**Owner answer:** A. Linked rows with authorised write-back where supported. D-368.

### Round 52. Agent connections and model choices (answered 2026-12-25)

These are base product targets. Version 0.1 scope belongs to Q-72. D-41 already names the core connectors. Verify integration details in Stage 3.

**Q-347. Answered. Which outside agents get built-in connectors?** A (recommended) targets Claude Code, Codex CLI, Gemini CLI, Cursor Agent and OpenCode. B targets the first three and leaves the others to plugins or open standards. A makes all five available through the normal setup flow.

**Owner answer:** A plus Hermes and Freebuff. D-359.

**Q-348. Answered. Should the built-in agent accept a custom model endpoint?** A (recommended) adds a configurable OpenAI-compatible endpoint alongside OpenAI, Anthropic, Google, OpenRouter, Ollama and LM Studio (D-41). B keeps the named options and requires a plugin for other endpoints. A lets someone connect a private model gateway without writing a plugin.

**Owner answer:** A. Include custom OpenAI-compatible endpoints. D-360.

**Q-349. Answered. How should the built-in agent select a model?** A (recommended) saves a default per agent and allows a per-chat override between runs. B requires changing the agent default for all chats. A lets someone try another model on one project without changing other conversations.

**Owner answer:** A. Allow per-chat overrides between runs. D-361.

**Q-350. Answered. What happens when the selected model is unavailable or out of quota?** A (recommended) pauses and offers retry, switch or stop. B also permits a preconfigured automatic fallback list. A avoids unexpected provider changes and costs.

**Owner answer:** A. Pause for retry, switch or stop. No automatic fallback. D-362.

**Q-351. Answered. How should model connections be checked?** A (recommended) offers a connection check during setup and later in Settings, without sending workspace content. B waits until the first run. A catches a wrong endpoint or missing credentials before starting a task.

**Owner answer:** A. Offer connection checks during setup and in Settings without workspace content. D-363.

### Round 51. Panes, tabs and saved layouts (answered 2026-12-25)

**Q-343. Answered. How many panes can be visible on web and desktop?** A (recommended) allows as many as fit at a usable minimum size. B caps layouts at four panes even on large displays. A adapts to the screen. Phones remain single-pane (D-156).

**Owner answer:** A. Fit as many usable panes as space allows. D-355.

**Q-344. Answered. How should tabs move?** A (recommended) supports dragging to reorder tabs, move between panes or split at an edge, with equivalent keyboard commands. B uses menus and keyboard commands only. A lets someone place a reference beside a draft in one gesture.

**Owner answer:** A. Support dragging and equivalent keyboard commands. D-356.

**Q-345. Answered. What does a named layout restore?** A (recommended) restores pane positions, sizes and panels while keeping current tabs open. B also restores the specific tabs saved with the layout. A lets someone switch to a writing layout without reopening an old project.

**Owner answer:** A. Restore the layout while keeping current tabs. D-357.

**Q-346. Answered. What happens when a saved layout no longer fits?** A (recommended) temporarily combines panes into tabs and restores the arrangement when space returns. B asks the person to choose a smaller layout. A lets someone unplug a monitor without losing their working arrangement.

**Owner answer:** A. Temporarily combine panes and restore them when space returns. D-358.

### Round 50. Forms and file uploads (answered 2026-12-25)

**Q-338. Answered. Should forms accept files?** A (recommended) lets builders add file fields, choose allowed file types and set a file count within workspace limits. B keeps file fields internal. A lets a support request include screenshots.

**Owner answer:** B. Keep file fields internal. Forms do not accept uploads. D-350.

**Q-339. Answered. If uploads are enabled, where should files go?** A (recommended) saves them in a dedicated folder per form and links them to the answer row. B requires the builder to choose a destination folder. Both count files against workspace storage and give submitters no access to the folder. A keeps submissions separate by default.

**Owner answer:** A. Only if uploads are enabled later, use a dedicated folder per form. D-351.

**Q-340. Answered. How should builders test forms?** A (recommended) offers a visitor preview with test submissions that create no rows, retain no files and trigger no workflows. B offers a visual preview only. A lets builders check required fields without creating real requests.

**Owner answer:** A. Interactive preview with no saved submissions or triggers. D-352.

**Q-341. Answered. What appears after submission?** A (recommended) shows the builder's confirmation message and an optional link to a public page. B shows the message only. A lets someone follow up without an automatic redirect.

**Owner answer:** A. Custom message and optional public link. D-353.

**Q-342. Answered. How should public forms handle spam?** A (recommended) applies rate limits and challenges suspicious submissions only. B applies rate limits and challenges every submission. Both keep forms usable without signing in (D-146, D-231). A avoids extra steps for ordinary visitors.

**Owner answer:** A. Rate limits and challenges for suspicious submissions only. D-354.

### Round 49. Custom rollups and field changes (answered 2026-12-25)

**Q-333. Answered. How should custom rollups work?** A (recommended) uses the same formula language over linked records, with filters and calculations across multiple fields, such as a weighted average using price and quantity. B limits each custom rollup to a single field from the linked records. A avoids extra helper fields.

**Owner answer:** A. Use the same language with filters and multiple fields. D-345.

**Q-334. Answered. How should restricted inputs affect a rollup?** A (recommended) shows Restricted instead of a misleading partial total when any required input is inaccessible. B calculates over permitted records only and labels every such result as a visible-records total. Neither exposes hidden values, names or counts. A avoids mistaking part of a budget for the full amount.

**Owner answer:** A. Show Restricted instead of a partial value. D-346.

**Q-335. Answered. What happens when a field is renamed?** A (recommended) updates formula references automatically. B shows a repair prompt for affected formulas. A keeps totals working when Amount becomes Invoice amount.

**Owner answer:** A. Update formula references automatically. D-347.

**Q-336. Answered. What happens when deleting a field used by formulas?** A (recommended) lists affected formulas and requires confirmation. Keep broken references visible with a repair option. B blocks deletion until all references are removed or replaced. A lets someone retire a field without losing formula definitions.

**Owner answer:** A. List affected formulas, confirm deletion and offer repair. D-348.

**Q-337. Answered. How should numeric rollups handle blanks?** A (recommended) ignores blanks and includes explicit zeros. B treats blanks as zero. For 10, blank and 20, A averages 15 and B averages 10. A distinguishes missing data from an actual zero.

**Owner answer:** A. Ignore blanks and include zeros. D-349.

### Round 48. Formulas and rollups (answered 2026-12-25)

D-151 makes computed values read-only for people and agents. A rollup summarises a field across linked records.

**Q-328. Answered. How should people create formulas?** A (recommended) offers a visual builder and a text editor for the same formula, with autocomplete and a live preview. B offers the builder alone. C offers text alone. A helps beginners explore fields while experienced users can type directly.

**Owner answer:** A. Offer both editors with autocomplete and live preview. D-340.

**Q-329. Answered. How should written formulas refer to fields?** A (recommended) uses spreadsheet-style functions with named fields, such as `IF([Paid], 0, [Amount])`. B uses object-style expressions such as `row.Paid ? 0 : row.Amount`. A exposes readable field names without requiring programming knowledge.

**Owner answer:** A. Use spreadsheet-style syntax with named fields. D-341.

**Q-330. Answered. Which functions ship first?** A (recommended) includes arithmetic, comparisons, logic, dates, text, lists and blank checks. B starts with arithmetic, comparisons and logic only. A supports due-date calculations as well as totals.

**Owner answer:** A. Include all listed function groups. D-342.

**Q-331. Answered. Which rollups ship first?** A (recommended) provides count, distinct count, sum, average, minimum, maximum, earliest and latest date, percentage checked and unique values. B lets people also write custom aggregation formulas. A covers common reporting needs such as project completion without requiring a second formula editor.

**Owner answer:** B. Include custom aggregation formulas alongside all built-in rollups. D-343.

**Q-332. Answered. What happens when a calculation fails?** A (recommended) shows a field-level error with a reason and a suggested fix, leaving other cells usable. B shows a blank cell with an error indicator and details on demand. A distinguishes missing data from errors such as a circular reference or division by zero.

**Owner answer:** A. Show field-level errors with explanations and fixes. D-344.

### Round 47. Calendar controls and meeting updates (answered 2026-12-25)

**Q-324. Answered. How should multiple calendars appear?** A (recommended) overlays selected calendars with a colour and name for each, individual visibility toggles and a mini month picker. B shows one calendar at a time. A lets someone compare personal and team schedules without sharing private events.

**Owner answer:** A. Overlay calendars with names, colours, toggles and a mini month picker. D-336.

**Q-325. Answered. Should event reminders support snooze?** A (recommended) offers 5, 10 or 30 minutes or a custom delay for the current person and occurrence only. B keeps dismissal only. A lets someone postpone a reminder without changing the shared event or future reminders (D-135).

**Owner answer:** A. Snooze only this reminder for this person and occurrence. D-337.

**Q-326. Answered. What happens when the same transcript runs again?** A (recommended) skips unchanged input, previews changes on a revised transcript and reuses linked tasks. B creates a separate draft for each rerun and waits for review. A avoids duplicate tasks and protects manual edits after a corrected transcript arrives.

**Owner answer:** A. Skip unchanged inputs, preview revisions and reuse tasks. D-338.

**Q-327. Answered. What if an action item has no clear owner or due date?** A (recommended) creates the task and leaves uncertain fields blank. B asks the agent to suggest missing values for review. A keeps the board accurate when a speaker says only “follow up with finance”.

**Owner answer:** A. Create the task with uncertain fields blank. D-339.

### Round 46. Meeting notes and access (answered 2026-12-25)

**Q-318. Answered. What should the meeting template contain?** A (recommended) uses date and title for the file name, date, attendees, source and meeting tag as properties, plus summary, decisions, linked tasks, open questions and related links. B starts with a summary and tasks only. A keeps decisions and unresolved issues easy to find.

**Owner answer:** A. Use the full meeting template. D-330.

**Q-319. Answered. How should attendees be matched?** A (recommended) links members on a unique email match, leaves guests and ambiguous names as text and allows manual correction. B requires manual linking for everyone. Neither invites anyone. A avoids guessing which Alex attended.

**Owner answer:** A. Match unique emails and keep guests as text. D-331.

**Q-320. Answered. How should notes and events connect?** A (recommended) links the note to the matching `.ics` event and shows a backlink on the event to authorised readers. B links only from the note. A lets someone reopen the notes from the calendar without expanding access.

**Owner answer:** A. Link both ways within permissions. D-332.

**Q-321. Answered. How should the meeting helper run?** A (recommended) starts manually by default and supports an explicitly enabled trigger on new transcripts when triggers ship. B requires manual starts only. Both require access to the source and destination and keep the helper scoped to the meeting folders unless granted more (D-23, D-82, D-172). A lets a team automate a recurring meeting without enabling it for everyone.

**Owner answer:** A. Manual by default with opt-in triggers. D-333.

**Q-322. Answered. When should proposed action items become tasks?** A (recommended) creates linked tasks as part of an authorised run. B shows draft actions as plain text until a person accepts them, then creates linked checkboxes. A fits the existing agent scope rules. B lets a person catch a mistaken action before it appears on the board.

**Owner answer:** A. Create linked tasks automatically within scope. D-334.

**Q-323. Answered. How should people browse meetings?** A (recommended) supplies a saved Meetings view sorted by date, using normal search and filters. B adds a dedicated meetings screen. A reuses the same tools as other notes.

**Owner answer:** A. Provide a saved Meetings view. D-335.

### Round 45. Meeting inputs and storage (answered 2026-12-25)

**Q-313. Answered. Which transcript formats should work directly?** A (recommended) accepts pasted text, TXT, Markdown, WebVTT and SRT, preserving speaker names and timestamps when present. B adds DOCX and PDF. A covers plain transcripts and timed captions without needing document conversion.

**Owner answer:** B. Include DOCX and PDF alongside text and captions. D-325.

**Q-314. Answered. Which call tools should the base product connect to?** A (recommended) supports manual upload and targets Zoom, Google Meet and Microsoft Teams connections for available transcripts and recordings. B supports uploads and generic plugins without requiring specific integrations. A lets teams bring in existing calls without an Agent OS bot joining. Provider capabilities need verification in Stage 3.

**Owner answer:** A. Support manual uploads, Zoom, Google Meet and Microsoft Teams. D-326.

**Q-315. Answered. What happens when only a recording is available?** A (recommended) follows the voice capture policy (D-291): prefer local transcription, ask before sending to a connected provider, keep the recording for retry. B requires the person to provide a transcript separately. A lets someone process a recording after working offline.

**Owner answer:** A. Prefer local transcription and ask before using a connected provider. D-327.

**Q-316. Answered. Where should meeting files live?** A (recommended) defaults to `meetings/` for notes with `transcripts/` and `recordings/` below it. B groups everything in one folder per meeting. A keeps the notes together for browsing.

**Owner answer:** A. Separate notes, transcripts and recordings by file type. D-328.

**Q-317. Answered. What should happen to the source files after summarising?** A (recommended) retains the source recording and transcript linked from the note until someone deletes them. B keeps the transcript and offers to remove the recording after success. A allows a person to check a disputed quote later. Stored files count toward storage limits.

**Owner answer:** A. Keep the linked sources until manually deleted. D-329.

### Round 44. Imported and shared task lines (answered 2026-12-25)

**Q-309. Answered. How should nested checkboxes in an imported note work?** A (recommended) creates a task for every checkbox, preserving indentation in the note without adding parent relationships. B also links the records as parents and children. A preserves the source outline without inferring dependencies (D-317).

**Owner answer:** A. Preserve indentation and create independent tasks. D-321.

**Q-310. Answered. What happens when someone deletes a linked line?** A (recommended) removes only that reference. B offers to delete the task when removing its last reference. A keeps the task on the board just as deleting its parent note does (D-129).

**Owner answer:** A. Delete only the reference. D-322.

**Q-311. Answered. What if a note editor cannot change a linked task?** A (recommended) makes the checkbox read-only with a short explanation. B also offers a request for edit access. Neither grants new permissions. Someone who can edit meeting minutes cannot complete a restricted task through the note (D-210).

**Owner answer:** A. Show a read-only checkbox and explanation. D-323.

**Q-312. Answered. What should the import preview show?** A (recommended) shows the count of new tasks and how many are already complete, with examples. B lists only the count. A makes the impact of importing a large archive clear before confirmation (D-248, D-317).

**Owner answer:** A. Preview new and completed task counts with examples. D-324.

### Round 43. Tasks and checkboxes (answered 2026-12-25)

**Q-305. Answered. When does a plain checkbox become a task?** A (recommended) keeps ordinary Markdown checklists local to the note until someone uses Create task or a task shortcut. B turns every new checkbox typed in Agent OS into a task. C also converts existing checkboxes on import. A avoids putting a shopping list on a team board. Linked lines still sync with their task (D-25, D-133). The proposed workflow at the time assumed B.

**Owner answer:** C. Automatically create tasks for both new and imported note checkboxes. D-317.

**Q-306. Answered. Should subtasks ship in the base product?** Q-123 left this as a proposal. A (recommended) supports a checklist in the task body and lets someone promote a step to a linked task when it needs its own due date. B makes each subtask a separate child record. C defers subtasks. A keeps small steps out of the board unless promoted.

**Owner answer:** A. Keep local checklist steps in task bodies and allow promotion. D-318.

**Q-307. Answered. How should custom statuses work with checkboxes?** A (recommended) requires the workspace to map one status to checked and one to unchecked, defaulting to `done` and `todo`. B reserves `done` and `todo` and lets people customise only intermediate statuses. A supports a workflow named Backlog, In progress and Shipped (D-128).

**Owner answer:** B. Reserve `todo` and `done`. D-319.

**Q-308. Answered. What happens when someone copies a linked task line to another note?** A (recommended) keeps the same task ID and synchronises all linked checkboxes. B creates a separate task when pasted in Agent OS. A means completing a task in meeting notes also checks it off in the project plan (D-133).

**Owner answer:** A. Share the task ID and synchronise all linked checkboxes. D-320.

### Round 42. Image files and previews (answered 2026-12-25)

**Q-301. Answered. How should Agent OS name pasted images?** A (recommended) uses the note name and next available number, such as `launch-plan-2.png`. B uses a timestamp. A keeps related screenshots together without overwriting existing files.

**Owner answer:** A. Use the note name and next available number. D-313.

**Q-302. Answered. How should generated files be named?** A (recommended) uses a requested name or a short descriptive name with a number when needed, such as `launch-banner-2.png`. B uses timestamps unless a name was requested. A makes the file easier to find outside the app.

**Owner answer:** A. Use a requested or descriptive name. D-314.

**Q-303. Answered. Where should image thumbnails appear?** A (recommended) shows thumbnails in the file tree, views and cards. B shows them only in views and cards and keeps file tree icons. A helps distinguish similar screenshots by sight.

**Owner answer:** A. Show thumbnails in all three places. D-315.

**Q-304. Answered. What happens when editing would lose animation or vector detail?** A (recommended) offers to save a still PNG copy and keeps the original GIF or SVG untouched. B keeps those formats view-only. A allows a crop for a note without flattening the shared original. This is an exception to the usual Save default (D-305).

**Owner answer:** A. Offer a still PNG copy and preserve the original. D-316.

### Round 41. Shared images and agent tools (answered 2026-12-25)

**Q-296. Answered. How should Save communicate its effect on shared images?** A (recommended) shows a notice when other items reference the image, with Save as copy alongside Save. B asks for confirmation every time a shared image changes. Both keep D-305 and avoid disclosing restricted items.

**Owner answer:** A. Show a notice alongside Save as copy. D-308.

**Q-297. Answered. How should agents edit images?** A (recommended) exposes basic edits through built-in tools and uses connected models or plugins for generation and advanced edits. B relies on plugins or models for all image edits. A lets an authorised agent crop a screenshot without a model connection for image processing. Scope, permissions and activity logging apply to both (D-171).

**Owner answer:** A. Built-in basic edits, connected models or plugins for generation and advanced edits. D-309.

**Q-298. Answered. How should alt text work?** A (recommended) offers an optional field on insertion, editable later, with an agent suggestion on request. B automatically suggests a description whenever a capable agent is enabled. A avoids sending every pasted screenshot for analysis.

**Owner answer:** A. Optional alt text with suggestions on request. D-310.

**Q-299. Answered. How should Agent OS identify generated images?** A (recommended) shows an AI-generated label in file details and records generation in the activity record without modifying the image. B also embeds generation metadata in supported files for portability. C uses the activity record alone. A helps teammates check the source without changing exported files.

**Owner answer:** C. Activity record only. D-311.

**Q-300. Answered. How should public links handle embedded images?** A (recommended) shows the embedded image and lets the sharer hide the download button. B always shows the download button. Neither option prevents copying a visible image. D-209 keeps unrelated files private.

**Owner answer:** A. Let the sharer hide the download button. D-312.

### Round 40. Viewing and editing images (answered 2026-12-25)

**Q-291. Answered. Which viewer controls ship?** A (recommended) adds fit, actual size, pan, previous and next in the note, file details and copy path to zoom and full screen. B keeps zoom and full screen only. A lets someone compare screenshots without leaving the note.

**Owner answer:** A. Include all listed viewer controls. D-303.

**Q-292. Answered. When can people edit images?** A (recommended) offers resize, crop, rotate and compression on insert and later in the viewer. B limits editing to insertion, with resize, crop and compression (D-76). A lets someone straighten a scan later.

**Owner answer:** A. Edit on insertion and later in the viewer. D-304.

**Q-293. Answered. What happens to the original?** A (recommended) saves an edited copy by default and updates only the current reference. B updates the existing file with version history, affecting all references. For ordinary images, allow either action. Always retain scan originals (D-287). A keeps a second note using the same picture unchanged.

**Owner answer:** B. Update the shared file by default with version history. Keep Save as copy and retain scan originals. D-305.

**Q-294. Answered. When should compression run?** A (recommended) only on request, with a size preview, a balanced default and adjustable quality. B automatically suggests compression for large files but waits for confirmation. A avoids prompts when pasting screenshots.

**Owner answer:** A. Compress only on request, with adjustable quality and a size preview. D-306.

**Q-295. Answered. Which formats should display inline?** A (recommended) supports PNG, JPEG, WebP, GIF and SVG, with a file card for other formats. B also requires HEIC and AVIF previews at launch. A keeps the base set small, while B makes more phone photos viewable without conversion. This covers viewing, not editing every format.

**Owner answer:** A. Display PNG, JPEG, WebP, GIF and SVG inline. D-307.

### Round 39. Workspace defaults and remaining scope (answered 2026-12-25)

**Q-285. Answered. What should the starting layouts emphasise?** Recommend A, Notes puts recent notes and capture first, Writing puts drafts first, Code puts files and agent chats first, Team puts shared views and tasks first. B lets each person arrange the layout during setup. A gives an immediate starting point that can be changed later (D-292).

**Owner answer:** A. Use the four preset layouts. D-297.

**Q-286. Answered. How should the tour work?** Recommend A, a skippable checklist on home that can be reopened. Cover finding files, capturing a note, completing a task and trying an agent. Only show actions the person can perform. B uses a guided walkthrough with pop-ups. A lets a viewer learn without editing shared files.

**Owner answer:** A. Use a skippable, reopenable checklist. D-298.

**Q-287. Answered. How should people clear sample content?** Recommend A, one action removes untouched samples and keeps edited ones. B requires deleting each sample manually. A preserves a welcome note someone has turned into a project brief.

**Owner answer:** B. Delete samples individually. D-299.

**Q-288. Answered. How much sync control should people have?** Recommend A, per-folder status and Sync now alongside automatic sync. B keeps only the overall status. A shows which folder failed. A retry never overrides the conflict rules (D-52, D-120).

**Owner answer:** A. Automatic sync, per-folder status and Sync now. D-300.

**Q-289. Answered. Should hosted plans count captures separately?** Recommend A, no separate capture quota. Apply storage, file size and any applicable processing limits. B adds a monthly capture count. A lets a person save many small notes while original recordings still count against storage.

**Owner answer:** A. No separate capture quota. D-301.

**Q-290. Answered. When should we settle wording and visual details?** Recommend A, cover tour copy, capture and conflict screens, scan controls and default shortcut keys in Stage 4 alongside the designs. B settles them during Stage 1. A lets us check the wording and shortcuts in context.

**Owner answer:** A. Settle the visual details in Stage 4. D-302.

### Round 38. First run and invitations (answered 2026-12-25)

**Q-280. Answered. What changes after a person picks notes, writing, code or team?** Recommend A, tailor the welcome note, sample task and suggested helper without hiding any tools. B also changes the initial layout. A keeps the same controls when someone switches between writing and coding.

**Owner answer:** B. Personalise the initial layout as well. D-292.

**Q-281. Answered. When should people import or connect folders?** Recommend A, offer both at the end of setup and on workspace home, with a skip option. B puts them only in Settings. A lets someone bring over their notes immediately without blocking a fresh start. D-253 already defines the base importers.

**Owner answer:** A. Offer both at setup and on home. D-293.

**Q-282. Answered. When should team creators invite others?** Recommend A, offer an optional invitation step with a role for each invitee after the creator sees the workspace. B offers invitations only through workspace settings. A lets the creator remove sample content before inviting others (D-208).

**Owner answer:** A. Offer invitations after the creator sees the workspace. D-294.

**Q-283. Answered. Where should a new person land after accepting an invitation?** Recommend A, open the invited workspace with a skippable personal tour, without adding sample content to shared folders. B requires setting up a personal workspace first. A lets a teammate start immediately with the access granted by the invitation.

**Owner answer:** A. Open the invited workspace directly with an optional tour. D-295.

**Q-284. Answered. When should hosted users see a plan prompt?** Recommend A, start new hosted workspaces on Free, show usage in Settings and offer upgrades near a limit. B asks for a plan during setup. A lets people try the product before choosing. Self-hosting stays free (D-48).

**Owner answer:** A. Start on Free and offer upgrades near a limit. D-296.

### Round 37. Capture tools (answered 2026-12-25)

**Q-276. Answered. Which tools offer direct filing?** Recommend A, give clips, voice notes and scans the same folder picker as quick capture. B keeps those three inbox-only. With A, a scan can go straight to `expenses/`.

**Owner answer:** A. Offer direct filing for every capture type. D-288.

**Q-277. Answered. How should the clipper choose content?** Recommend A, start with selected text if present, otherwise the readable article. Offer a preview, whole-page mode, template and tags. B starts with the whole page every time. A avoids including navigation in a saved article.

**Owner answer:** B. Start with the whole page. D-289.

**Q-278. Answered. Where should the shortcut work?** Recommend A, a configurable system-wide desktop shortcut where supported, an in-app shortcut on web and share actions on mobile. B also requires a browser extension for a browser-wide shortcut. A lets someone capture from another desktop app without installing an extension.

**Owner answer:** B. Include the browser extension as well. D-290.

**Q-279. Answered. Where should speech and scan text be processed?** Recommend A, use on-device processing when available. Ask before sending originals to a configured provider. If neither is available, save the original and allow retry later. B requires local processing only. C requires a connected provider. A lets a person record offline and transcribe later. Exact models and supported languages would be evaluated in Stage 3.

**Owner answer:** A. Prefer local processing and ask before using a provider. D-291.

### Round 36. Capture in a workspace (answered 2026-12-25)

**Q-272. Answered. Can quick capture bypass the inbox?** D-119 says capture always writes to `inbox/`. The proposed quick capture guide lets people choose another folder. Recommend A, keep D-119 and offer Move after saving. B would amend D-119 to allow direct filing. With A, a receipt reaches the inbox even if the person later moves it to `expenses/`.

**Owner answer:** B. Allow direct filing. D-284.

**Q-273. Answered. Which workspace receives a capture?** Recommend A, show the current workspace and who can see its inbox before saving. Allow switching workspaces. Outside the app, require a choice on first use and remember it visibly. B would always ask. C would use the last active workspace silently. A helps someone avoid sending a personal receipt to a team.

**Owner answer:** A. Show and allow switching the workspace. D-285.

**Q-274. Answered. What happens when the inbox is unavailable?** Recommend A, keep an unsent local draft on that device and explain why. Retry after an ordinary outage, but require a new choice after access is denied. B would block capture without saving a draft. With A, losing access on a train never redirects a note to another workspace.

**Owner answer:** A. Keep a draft and retry safely. D-286.

**Q-275. Answered. Which originals should voice and scan notes keep?** Recommend A, link the scan image and extracted text as already described, and offer to keep the audio alongside a transcript. Discard audio only after successful transcription unless the person opts in to keeping it. B would always keep both originals. With A, a failed transcription leaves the recording available for retry.

**Owner answer:** B. Keep both kinds of originals. D-287.

### Round 35 — Roles session (answered 2026-12-24)

_Answers the deferred Q-50 in a later roles session. New questions use new IDs._

#### Q-262 — The full permission list

**The question.** Options: (A) one fixed named permission list, and any role (template or custom) can toggle each one: view, comment, edit content, share items and folders, invite and manage members, manage roles, manage workspace settings, manage agents, manage connections, manage plugins, use connections, manage and turn on workflows, import, export whole workspace, view the activity record, moderate comments; plus folder scopes and per-item or per-field rules that narrow where a permission applies (D-37); ownership actions (making owners, transferring ownership, deleting the workspace) stay with owners and are never a toggle; (B) a short list, where other powers follow from admin; (C) free-text descriptions instead of a list.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-274.

#### Q-263 — The owner template

**The question.** Options: (A) owner starts with every permission; only an owner can make another person an owner; every workspace keeps at least one owner; owner powers can be edited like any role except making owners, transferring ownership and deleting the workspace; the workspace owner handles plan and payment when billing exists (parked, D-256); (B) the owner role cannot be edited at all; (C) several owner levels.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-275.

#### Q-264 — The admin template

**The question.** Options: (A) admin starts with every permission except making owners, transferring ownership, deleting the workspace and changing the owner role; admin manages members, roles (except owner), settings, agents, connections, plugins, workflows, imports, whole-workspace export, the record and comment moderation; (B) admin has the same powers as owner; (C) admin only manages people.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-276.

#### Q-265 — The editor template

**The question.** Options: (A) editor starts with view, comment, edit content, share items and folders, use connections, use and chat with workspace agents, draft and test workflows, import into folders they can edit, and export items or folders they can view; no inviting, no managing roles, settings, agents, connections, plugins, live workflows, whole-workspace export or the record; (B) editor can also invite people; (C) editor has every admin power except deleting the workspace.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-277.

#### Q-266 — The viewer template

**The question.** Options: (A) viewer starts with view and comment only: they can see items their role covers, comment, follow threads and resolve threads on items they can comment on; no editing, sharing, inviting, importing, exporting or seeing the activity record; (B) view only, with commenting given only by a custom role; (C) viewer can edit only their own comments, like any commenter.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-278.

#### Q-267 — What a custom role can be given

**The question.** Options: (A) a custom role can be given any subset of the fixed permission list (Q-262), plus folder scopes and per-item or per-field rules; a role with no view permission sees nothing; permissions apply only inside the folders, items and fields the role covers; (B) custom roles can only add powers on top of the editor template; (C) custom roles cannot be limited to folders.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-279.

#### Q-268 — Roles for workspace agents

**The question.** Options: (A) a workspace agent uses a role from the same list (a template or a custom role), and its scope narrows what the role allows; an agent role can carry any permission except ownership actions and deleting the workspace; workspace agents cannot be owners; a personal agent uses its owner's access with limits and never more access than its owner (D-23); (B) agents always act with editor powers; (C) agents ignore roles and use only their scope.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-280.

#### Q-269 — Public link visitors are not roles

**The question.** Options: (A) visitors through a public link are not workspace members and have no workspace role; the link's level (view, comment or edit) sets what a visitor can do, and commenting or editing needs a free account (D-28, D-234); a link is never wider than the sharer's own access (D-207); (B) each public link is given a role; (C) visitors become viewers automatically.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-281.

#### Q-270 — Changing and resetting the templates

**The question.** Options: (A) the four starting points above apply to new workspaces; any workspace can edit any template (D-211) and can reset a template to its starting defaults; changes apply at once to members with that role; removing all permissions from a role is allowed, except an owner keeps the ownership powers; (B) templates are fixed forever; (C) template changes apply only to new members.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-282.

#### Q-271 — One role per member, and when changes apply

**The question.** Options: (A) a member has exactly one role in a workspace; roles do not combine or stack; a role change applies at once; explicit shares, folder shares and per-item or per-field rules still combine with the role (D-210); (B) a member can have several roles added together; (C) a role change waits until the person next signs in.

**Recommendation:** Yes to A.

**Answer:** Roles can stack: a member can have one or more roles, and roles add together. See D-283.

### Round 34 — Outside tools (answered 2026-12-24)

#### Q-255 — Boundary of this domain

**The question.** Confirm the boundary. Outside tools owns the record of tools Agent OS does not build: a built-in browser, server and hosting management (Instances), and a help desk or feedback system (Support and feedback). It lists how people connect them through plugins or open standards (D-44, D-73) and what stays an **Idea**. It does not own plugins and connections themselves (Connections and plugins), self-hosting Agent OS (D-16, D-48, D-88), comments and forms used inside a workspace (Comments and notifications, Views and databases), or agent tool choice (Agents).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-267.

#### Q-256 — Browser

**The question.** Options: (A) Agent OS does not build its own browser. People use their own browser beside Agent OS; browser tools for agents (for example open page, click, screenshot) work through an outside browser tool or a plugin when connected (D-45, D-73); previewing a local build beside notes stays an **Idea**; (B) build a browser panel inside Agent OS; (C) block browser tools for agents.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-268.

#### Q-257 — Instances (servers, VPS, hosting)

**The question.** Options: (A) Agent OS does not build server or hosting management. People use their own servers, VPS or hosting and connect them through plugins or open standards (D-73); self-hosting Agent OS itself stays separate and first-class (D-88); server panels, one-click deploy, domains, DNS, certificates and agent deploy tools stay **Ideas**; (B) build server and hosting management inside Agent OS; (C) drop the idea entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-269.

#### Q-258 — Support and feedback

**The question.** Options: (A) Agent OS does not build a help desk, status page or feedback system for users; teams use their own support tool and connect it through plugins or open standards (D-73), and use comments on items (D-33) and forms (D-78) for feedback inside a workspace; a help desk, feedback widget, help centre, status page and support agents stay **Ideas**; (B) build a help desk and feedback system inside Agent OS; (C) drop the idea entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-270.

#### Q-259 — Agents and outside tools

**The question.** Options: (A) outside tools are no special case for agents: an agent can use an outside browser, server or support tool only when that tool is connected and the agent has its tool (D-45), and every action follows the agent's scope, needs approval outside it and goes in the activity record (D-23, D-46, D-66); (B) agents get automatic access to any outside tool a person uses; (C) agents cannot use outside tools at all.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-271.

#### Q-260 — Self-hosting stays separate from Instances

**The question.** Options: (A) self-hosting Agent OS stays first-class and free (D-16, D-48, D-88): official install docs and a short install path, the same full app, no paid gate; managing someone else's servers stays an outside tool; (B) fold self-hosting Agent OS into Instances and let Agent OS manage the server it runs on; (C) drop self-hosting.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-272.

#### Q-261 — Feedback about Agent OS itself

**The question.** Options: (A) feedback about Agent OS itself reaches the team through outside channels (for example the open source repository for bugs and requests, and the hosted service's own support channel); Agent OS does not build a feedback widget in the app; a built-in feedback widget stays an **Idea**; (B) build a feedback form or widget inside the app; (C) provide no channel for feedback about Agent OS.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-273.

### Round 33 — Canvas (answered 2026-12-24)

#### Q-245 — Boundary of this domain

**The question.** Confirm the boundary. Canvas owns whiteboards (canvas files, cards, frames, connections, present mode), the workflow builder and workflow rules (triggers, steps, actions, run controls, run history), canvas and workflow templates, permissions and public links for canvases, and the canvas file and where canvases live. It does not own agents themselves (Agents), webhooks and plugins that start workflows or add cards (Connections and plugins), versions and branches (History and restore), the tasks, views, events or notes that cards show (their domains), or the shell layout (App shell).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-257.

#### Q-246 — Canvas files and where canvases live

**The question.** Options: (A) a whiteboard canvas is a real `.canvas` file in a workspace folder, in the open JSON Canvas format that other tools can read; new canvases go in `canvases/` by default or in the folder the person picks; workflows built on the same canvas-like surface are saved as workspace app data, not files, because they hold triggers, approvals and run rules that are not board content; (B) both boards and workflows are `.canvas` files, with extra Agent OS fields for workflow steps; (C) boards are app data too, not files.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-258.

#### Q-247 — What a canvas holds and live cards

**The question.** Options: (A) cards: notes, files, images, links, tasks, views and boards, calendar events, database rows and text cards; a note, file or image card shows live content and opens the real item; a task card ticks the real task; a view or database row card shows live rows and editing a card edits the real item; web pages appear as link cards, not embedded pages; everything works offline like the rest of the app (D-59) and syncs (D-52); (B) cards are static copies; (C) a canvas stores its own separate notes inside the canvas file.

**Recommendation:** Yes to A.

**Answer:** Yes, and the owner made clear that a canvas is a blank surface that holds anything in different view formats and links all those things like n8n workflow nodes. See D-259.

#### Q-248 — Who can create and turn on workflows

**The question.** Options: (A) workflows belong to the workspace; any member can build, test and save a draft; turning a workflow on, editing a live one or deleting it needs owners, admins or a custom role with the manage workflows permission; a personal workflow owned by one person can start only their personal agent and its owner turns it on; every run follows the agent's scope and approvals (D-51); a workflow can run as often as the plan's cloud agent time allows (D-61), and exact run limits stay Open with Q-68; (B) any member can turn on any workflow; (C) only owners can build, test or turn on workflows.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-260.

#### Q-249 — Workflow run history and the activity record

**The question.** Options: (A) every workflow run shows in the activity record (D-66) and in a run history inside the workflow builder: time, trigger, what each step did, the result and any error; a failed step marks the run failed and a person can retry; people who can manage workflows can pause, test or turn off a workflow (D-172); run history follows the workspace's retention (D-218); (B) runs show only in the activity record; (C) there is no run history.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-261.

#### Q-250 — Permissions and public links for canvases

**The question.** Options: (A) a canvas uses the permissions of the folder it lives in; a card or node shows content from an item only if the viewer can open that item, otherwise it shows a locked placeholder; a public link to a canvas shows the layout and the text on the board, and shows linked notes and files only when the sharer turns them on, following what a public link shows (D-209); connectors show only between items the viewer can see; (B) sharing a canvas shares every item on it automatically; (C) canvases cannot be shared by public link.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-262.

#### Q-251 — Canvas on a phone and limits

**The question.** Options: (A) a canvas opens on a phone for viewing, panning, zooming and simple edits (moving cards, adding text cards and comments); heavy work (frames, connectors, the workflow builder) stays on web and desktop; a canvas holds thousands of cards (numbers in NFR-07); large images follow the file size limits (D-124); (B) full canvas editing, including the workflow builder, works the same on a phone; (C) a canvas is view-only on a phone.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-263.

#### Q-252 — Workflow builder shape and testing

**The question.** Options: (A) the builder is the same canvas surface: triggers are start nodes, steps are nodes, and lines connect them, branching on a condition is a step; simple flows with branches are in the base (loops stay an **Idea**); a Test button runs the workflow on a chosen sample item (for example one file) and shows what each step would do before any real change; turning the workflow on runs it for real; (B) Test runs for real on live items; (C) the base has straight-line flows only, no branches.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-264.

#### Q-253 — Live co-editing on a canvas

**The question.** Options: (A) live co-editing on a canvas is part of the base product (D-96): people on the same canvas see each other's presence and cursors, and their edits merge live like notes (D-105); an agent working on a canvas shows live presence and diffs after approval; timers, voting and dot-voting stay **Ideas**; (B) canvases are single-editor only; (C) live co-editing on canvases stays an **Idea**.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-265.

#### Q-254 — Templates, present mode and other extras

**The question.** Options: (A) canvas templates and workflow templates live in the sharing library (D-183); present mode (the board full screen, moving frame to frame) is in the base; these stay **Ideas**: a graph view of backlinks shown as a canvas, drawing and handwriting, exporting a canvas as an image, PDF or SVG, timers and voting, a visual diff in version history, and live cards for other item kinds beyond the settled ones; (B) pull drawing and image/PDF/SVG export into the base; (C) drop the extras entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-266.

### Round 32 — Import, export and migration (answered 2026-12-24)

#### Q-235 — Boundary of this domain

**The question.** Confirm the boundary. Import, export and migration owns importers (tools, steps and field mappings), where imports land, the import preview and report, export (scopes, formats, zip layout, download), migration help (open files and field mapping), and Backups and transfers (Later). It does not own connecting or syncing local folders (Workspace and folders), file formats and their content (their domains), versions and branches (History and restore), who can open items (Permissions and sharing), the activity record (Approvals and audit), the first-run screen itself (Workspace and folders runs the first run; this domain provides the import step), plan limits (Billing and usage), or outside tools that connect through plugins (Connections and plugins).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-246.

#### Q-236 — Who can import and where imports land

**The question.** Options: (A) a member can import into any folder they can edit; a custom role can be given or denied import power (Q-50); an agent can import only inside its scope; an import creates new files and never overwrites existing notes unless the person asks; importing the same tool again defaults to a new dated folder; (B) any member can import into the workspace root regardless of folder rights and imports may merge into existing notes by default; (C) only owners and admins can import.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-247.

#### Q-237 — How an import runs

**The question.** Options: (A) a person picks the tool, connects it or uploads an export file, reads a preview of what comes in (notes, folders, attachments, tags, links, databases, fields), picks a target folder (default `imports/<tool>-<date>/`, or root if they choose), and starts; the import runs in the background with progress, can resume after a network loss, and ends with a report listing imported items, skipped items, broken links and unmatched fields; past imports are listed with what came in; (B) import runs at once with no preview and no report; (C) import replaces the whole workspace with the imported content.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-248.

#### Q-238 — What an "everything" export includes

**The question.** Options: (A) a full export includes all workspace cloud folder files, attachments, events, databases, app data (chats, views, comments, roles and the activity record as readable files) and the history as a Git bundle (D-245); it leaves out files in connected local folders that live on other drives (they stay there), deleted items no longer in history (D-238), and anything the exporter cannot see; (B) a full export also copies files from connected local folders; (C) a full export leaves out app data and the activity record.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-249.

#### Q-239 — Who can export and agent exports

**The question.** Options: (A) a whole-workspace export needs export permission: owners and admins by default, and a custom role can get it; exporting a folder or item needs view access to it; an agent can prepare an export for a person only inside that person's permissions and never more (D-171, D-207), and agent export runs go in the activity record (D-66); a personal agent never exports more than its owner; (B) any member can export everything; (C) only owners can export anything.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-250.

#### Q-240 — How app data is written in an export

**The question.** Options: (A) Markdown for chats, comments and notes; JSON or CSV for structured data such as views, roles, settings and the activity record; comments and chats on items outside the exporter's access are left out; each export zip has a `README.md` that explains the layout; (B) everything as CSV; (C) everything as JSON.

**Recommendation:** Yes to A.

**Answer:** Agreed with a change: let the user choose the format for each kind of data where more than one way is possible. See D-251.

#### Q-241 — Export mechanics and source changes

**The question.** Options: (A) an export takes a point-in-time snapshot when it starts, so edits made during a long export do not break the zip and agents are not paused; a single note or folder export keeps relative links working after unpacking (D-62, D-68); a download link lasts a short time; large exports run in the background; (B) an export reads live files as it goes, so a file can change mid-export; (C) an export blocks editing for everyone until it finishes.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-252.

#### Q-242 — Which importers are in the base product

**The question.** Options: (A) base guided importers cover Obsidian, Notion, Evernote, Apple Notes and Google Docs, plus CSV, JSON and Markdown folders; more tools such as Trello, Asana, Jira, Keep, Bear and Craft stay **Ideas**; plugins can add importers (D-80, **Proposal**); (B) only Obsidian, Notion, Evernote, Apple Notes and Google Docs; CSV, JSON and Markdown import stay **Ideas**; (C) importers come only from plugins.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-253.

#### Q-243 — How databases import

**The question.** Options: (A) in the preview, each database becomes a full Agent OS database view; its entries import as note rows (Markdown files with fields in front matter) by default, and the person can choose app-data rows instead; select options are kept; relations become link fields or links (**Proposal**); (B) every database becomes plain Markdown files with no database view; (C) databases import as app-data rows only, with no files.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-254.

#### Q-244 — Backups and transfers stay Later

**The question.** Options: (A) Backups and transfers stays a **Later** scope row (D-81, D-165), outside the base product; make no product choice here; scheduled backups, restore points, moving a workspace and backups to cloud drives stay **Ideas**; (B) pull backups and transfers into the base product now and detail them; (C) drop backups and transfers entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-255.

### Round 31 — History and restore (answered 2026-12-24)

#### Q-224 — Boundary of this domain

**The question.** Confirm the boundary. History and restore owns versions (every change as a named version with a message, who and when), the History panel (timeline, diff, compare, restore), branches and merges, deleted file recovery, what history covers, retention and space, who can see and restore history, and how live edits become versions. It does not own the conflict stop-and-pick rule and offline sync (Workspace and folders), the activity record (Approvals and audit), export files (Import, export and migration), backups (Later in Import, export and migration), live collaboration itself (Editor), or file formats (their domains).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-235.

#### Q-225 — What history covers

**The question.** Options: (A) history covers workspace cloud folders and synced local folders; for a local Git repo, its commits are the versions and its branches are the branches, and pushing, pulling and merges follow Git; other local folders (Google Drive, Dropbox, plain folders) get Agent OS versions where Agent OS can keep them; binary files keep versions too, shown as "binary file" with size instead of a text diff; history for app data such as views, comments and chats stays an **Idea** (the activity record covers actions, D-66); (B) history covers only cloud folders; local folders have none; (C) Agent OS keeps its own separate versions for every folder, including Git repos.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-236.

#### Q-226 — Branches: scope and switching

**The question.** Options: (A) a branch is a named line of work for the whole workspace; the main line is called `main` and cannot be deleted; a person can create, switch, merge and delete branches from the History view; the branch a person views is their own choice; merging needs edit access on the changed files; agent scopes stay by folder and do not change per branch; (B) branches cover one folder at a time only; (C) every branch is private to the person who made it.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-237.

#### Q-227 — Retention and space

**The question.** Options: (A) history keeps all versions by default; a workspace can set history retention in workspace settings (keep forever, or drop versions older than a chosen period while always keeping the latest); history storage counts toward plan storage (D-61); exact numbers stay with Billing and NFR-07 (D-124); deleting a file keeps its history until retention removes it, so it can be restored; (B) keep only the last 30 days for everyone; (C) history storage is free and does not count toward storage.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-238.

#### Q-228 — How live edits become versions

**The question.** Options: (A) while people edit together online, live changes merge in real time (D-105); a version is saved at natural points: when a person pauses editing, closes the note, makes a named save, on a sync, or when an agent finishes a change; not one version per keystroke; every version still names who or what made the change; a named save makes a version at once; (B) every keystroke makes a version; (C) live edits make no version until someone saves by hand.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-239.

#### Q-229 — Who can see and restore history

**The question.** Options: (A) a person can see history for items they can open, checked when they open it; in diffs, fields they cannot see stay hidden per field rules (D-37); restoring a file needs edit power on that file; restoring a whole folder needs edit power on that folder; merging a branch needs edit power on the changed files; a person cannot see versions of items outside their role scope (D-37); agents follow the same checks inside scope (D-23, D-171); (B) any member can see all history; (C) only owners and admins see history.

**Example to check (A):** Priya can view `notes/launch/` only. She sees the history and diffs of those notes, but not of `Pricing.md`. She cannot restore a note, because she cannot edit it.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-240.

#### Q-230 — Deleted files and the link to the activity record

**The question.** Options: (A) a deleted file appears in the History view of its folder with who deleted it and when, and can be restored (D-58); versions show the activity record entry that caused them when there is one, for agent and workflow changes (D-66); an item's History view links to its Activity view and back; (B) history and the activity record stay separate with no links; (C) deleted files cannot be recovered, except through backups.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-241.

#### Q-231 — History offline and on sync

**The question.** Options: (A) offline changes make versions on the local copy and sync together with the change; when two copies sync, changes that do not overlap merge on their own (D-120) and overlapping ones stop for a person (D-52); each merge makes a version with a message; history works offline from the local copy (D-59); (B) history works only online; (C) conflicting versions are dropped.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-242.

#### Q-232 — Local Git repositories

**The question.** Options: (A) in a local Git repo, commits are the versions, branches are the repo's own branches, and switching, pulling, pushing and merging are Git operations; Agent OS never rewrites history or force-pushes; when a Git merge conflicts, Agent OS shows the same pick view as for other conflicts (D-52) where it can, and otherwise the person resolves it in Git; (B) Agent OS keeps its own separate branches for Git repos and pushes only a single line to the remote; (C) Agent OS ignores Git branches and shows one line of versions.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-243.

#### Q-233 — Agents and history

**The question.** Options: (A) agents can read history and explain changes inside their scope; an agent can restore a file inside its scope without asking and needs approval outside it (D-23, D-46, D-215); an agent can create a branch, work on it and propose a merge; merging changes into files outside its scope needs approval; agents never force-push or rewrite history; an agent writes a clear message for each version it makes (D-58); one-click "undo this agent run" stays an **Idea**; (B) agents need approval for every restore and merge, even inside scope; (C) agents can force-push and rewrite history to fix mistakes.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-244.

#### Q-234 — History and export

**The question.** Options: (A) a full workspace export includes the version history of workspace folders as a Git bundle alongside the readable files (D-57), so people keep their history when they leave; content-only and single-item exports leave history out; for a local Git repo, history stays in the repo; (B) a full export leaves history out; (C) history is exported only as one plain-text log.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-245.

### Round 30 — Security, privacy and compliance (answered 2026-12-24)

#### Q-213 — Boundary of this domain

**The question.** Confirm the boundary. Security, privacy and compliance owns accounts and sign-in rules (sign-in methods, two-factor, device sessions, recovery), profile details, account deletion and data download, encryption and safe key storage, abuse and spam controls, the privacy promise and data handling, policy and legal pages, compliance and data regions, and the **Later** company admin layer (SSO, provisioning, domain claims, data controls). It does not own workspace roles, sharing and links (Permissions and sharing), who sees the activity record and its retention (Approvals and audit), notification channels (Comments and notifications), first run and onboarding (Workspace and folders), or prices and limits (Billing and usage).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes, and the owner said security work may be heavily outsourced to outside experts. See D-223.

#### Q-214 — What the profile holds

**The question.** Options: (A) a profile holds display name, an avatar (from the sign-in provider or uploaded), time zone, and an optional short bio or role title; people who share a workspace see it; there is no public profile page in the base (a public profile stays an **Idea**); a person's email is shown to workspace owners and admins for administration and to nobody else; (B) a public profile page with a web address; (C) only the name from the sign-in provider, nothing editable.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-224.

#### Q-215 — Deleting the account and downloading data

**The question.** Options: (A) a person can delete their account in Settings → Account; deletion removes their profile, personal settings, personal agents, personal chats and sessions; in workspaces, their comments and activity record entries stay with the name "Deleted member" (D-217 keeps the record append-only); a person must transfer or give up workspace ownership first, and the last owner must transfer it or delete the workspace (Workspace and folders, D-121); a person can download their account data (profile, personal settings and personal agent chat history) as a file from Settings → Account, and workspace content stays with the workspace export (D-57); (B) deleting the account deletes their comments and activity entries too; (C) accounts cannot be deleted.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-225.

#### Q-216 — Sign-in methods in the base product

**The question.** Options: (A) base sign-in includes email and password, Google, GitHub, Apple, Microsoft, magic link by email and passkeys; a person can add more than one method in Settings → Account and sign in with any of them; SSO and company provisioning stay **Later**; two-factor sign-in, device sessions and recovery rules are decided next in this round; (B) base sign-in includes email and password, Google, GitHub and Apple only; Microsoft, magic link and passkeys stay **Ideas**; (C) email and password only, with other methods through plugins.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-226.

#### Q-217 — Two-factor sign-in

**The question.** Options: (A) two-factor sign-in is in the base product, optional for each person on email and password accounts: an authenticator app code or a passkey as the second step; recovery codes are shown once to save; turning it on asks for a code again when a new device signs in; (B) two-factor sign-in is not in the base product and waits for later; (C) two-factor sign-in is required for everyone who uses a password.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-227.

#### Q-218 — Devices and sessions

**The question.** Options: (A) Settings → Account lists signed-in devices and sessions (browser or app, last active, rough location if known), and a person can end any session or sign out everywhere; ending a session stops access at once; a session can be remembered for a set time (for example 30 days), then asks to sign in again; workspace owners and admins cannot see or end another person's sessions (they remove the member instead); a sign-in history page stays an **Idea**; (B) sessions expire every day; (C) workspace admins can see and end every member's sessions.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-228.

#### Q-219 — Recovery when someone cannot sign in

**The question.** Options: (A) recovery is self-service: reset the password by an email link; with two-factor on, use the saved recovery codes; Agent OS support never unlocks an account or bypasses two-factor; a workspace should keep more than one owner; (B) hosted support can unlock an account after checking identity; (C) a workspace owner can reset a member's password.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-229.

#### Q-220 — Encryption and key storage

**The question.** Options: (A) model and connection keys are stored as secrets, encrypted at rest and never shown after saving, and never appear in files, chats, logs, exports or the activity record (D-175); traffic between apps, devices and servers is encrypted in transit; workspace content is encrypted at rest on the hosted service; end-to-end encryption for notes stays an **Idea**; exact standards and key management are Stage 2; (B) end-to-end encryption for all notes in the base product; (C) keys stored in workspace files.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-230.

#### Q-221 — Abuse and spam controls

**The question.** Options: (A) rate limits on public links, comment links, invites, sign-in and hosted endpoints; the report button on library items and workspace blocks stay (D-184); public comment links get extra limits and repeated posts can be hidden; self-hosters can adjust limits; exact limits are Stage 2 and NFR-04; (B) no limits; (C) manual review only.

**Recommendation:** Yes to A (the earlier guest-approval clause was dropped; guest approval was already settled in D-200).

**Answer:** Yes to option A. The owner asked what "comments start unapproved" meant and then changed public link commenting: guests can comment but must have an account, to prevent spam. See D-231 and D-234.

#### Q-222 — Privacy and legal pages

**The question.** Options: (A) the hosted service provides a privacy policy, terms of service, and a data-processing agreement for teams, in plain language, linked from the sign-in screen and in the app; the hosted service collects usage and error data only when a person turns it on (D-89); a self-hosted install sends nothing; compliance reports, audits and data regions stay **Ideas** or **Open**; which laws apply and where data is stored are decided before public launch; (B) no legal pages until launch day; (C) full compliance audits such as SOC 2 from the start.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-232.

#### Q-223 — The company admin layer stays Later

**The question.** Options: (A) single sign-on, user provisioning, domain claims and company data controls stay **Later** (D-81, D-165), outside the base product; make no product choice here; the ideas stay listed; (B) pull the company admin layer into the base product now and detail it; (C) drop it entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-233.

### Round 29 — Approvals and audit (answered 2026-12-24)

#### Q-205 — Boundary of this domain

**The question.** Confirm the boundary. Approvals and audit owns the approval flow and screen (requests, one-time and lasting allows, who may approve, undoing a lasting allow), the activity record (what is recorded, who can see it, retention, export, item-level activity view), and Analytics (Later). It does not own agent scopes and tool choice (Agents), who can access items and rules (Permissions and sharing), who gets notified (Comments and notifications), workspace item content (their domains), plan usage meters (Billing and usage), or security controls (Security, privacy and compliance).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-214.

#### Q-206 — The approval screen and who may approve

**The question.** Options: (A) when an agent asks for something outside its scope, the request shows the exact action (tool), the item or folder, a reason if the agent gave one, and who asked; it waits until a person decides; a one-time approval covers that one action only; "always allow this step" covers that step for that agent and can be undone later in agent settings or from the record; for a workspace agent, people who can manage agents and the person who started the run can approve (D-168); for a personal agent, its owner; nobody can approve what they cannot do themselves (a person who cannot edit `Pricing.md` cannot approve an edit there); (B) any workspace member can approve any request; (C) an approval lasts forever and cannot be undone.

**Example to check (A):** a workspace agent asks to edit `Pricing.md`. Priya has a role that lets her view `Pricing.md` only, so she cannot approve. Maya, who can edit it and manage the agent, approves once.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-215.

#### Q-207 — Lasting allows and the rules behind them

**The question.** Options: (A) a lasting allow is saved as an explicit rule attached to the agent, visible and undoable by anyone who can manage agents; per-item and per-field rules (D-37) do not block a valid approval, and an approval never gives more access than the approver has; a deny rule (D-210) always blocks it, so an approval cannot override a deny; rules that require two people to approve a sensitive action and timed approval expiry stay **Ideas**; (B) approvals can override deny rules; (C) only one-time approvals, no lasting allow.

**Example to check (A):** a field rule hides `budget` from external editors. Sam's agent asks to edit `budget`; Sam cannot edit `budget` himself, so he cannot approve it. A deny rule on editing `budget` blocks it even for an owner until the rule changes.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-216.

#### Q-208 — The record is append-only, offline and keeps history

**The question.** Options: (A) the record is append-only: each entry shows who or what did it, the item, the action and the time; nobody edits or deletes an entry, not even owners; offline changes by people and local agents queue their entries and sync together with the change, ordered by time; deleting an item does not erase its entries (D-168 keeps agent history); a failed run or failed sync still leaves its entry; (B) owners can delete entries to correct mistakes; (C) the record resets each month unless the plan allows longer.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-217.

#### Q-209 — Who sees the record, and for how long

**The question.** Options: (A) at workspace creation, owners and admins see the record; members see item-level activity for items they can open; a custom role can get the record permission; owners can widen it to all members or narrow it; retention is chosen in workspace settings: keep forever (default) or delete entries older than a chosen period (for example 30 or 90 days, or a custom number), and a change applies to entries older than the chosen period; agents read and search the record when the person or role they act for can see it (D-173); personal agents acting on workspace items also go in the record (D-70); (B) every member sees the whole record by default; (C) retention is fixed by plan.

**Example to check (A):** a new workspace starts with owners and admins seeing the record, kept forever. Maya later narrows it to owners only and sets 90 days. Entries older than 90 days are removed.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-218.

#### Q-210 — Exporting the record

**The question.** Options: (A) workspace settings → Activity exports the record as readable files (CSV or JSON plus a plain-text summary) for a chosen date range and filters; an item's Activity view exports that item's entries; the full workspace export includes the record (D-57); an export contains only what the exporter can see; (B) export only as a printed PDF report; (C) no export.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-219.

#### Q-211 — Approvals for people's actions

**The question.** Options: (A) in the base product, approvals are only for agent actions outside scope; requiring one or two people to approve a human action (for example a large folder delete) stays an **Idea**; (B) also require approval for some human actions in the base product; (C) replace agent approvals with role rules only.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-220.

#### Q-212 — Analytics stays Later

**The question.** Options: (A) keep Analytics as a **Later** scope row (D-81, D-165), outside the base product; make no product choice here; usage stats, dashboards and page views stay **Ideas**; (B) pull Analytics into the base product now and detail it; (C) drop Analytics entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-221.

### Round 28 — Permissions and sharing (answered 2026-12-24)

#### Q-197 — Boundary of this domain

**The question.** Confirm the boundary. Permissions and sharing owns workspace membership, role templates and custom roles (actions, folder scopes, per-item and per-field rules), invitations, shares on items and folders, public links (view, comment, edit, off switch), what a public link shows, how rules combine, and Publishing (Later). It does not own the items themselves (their domains), comment and notice rules (Comments and notifications), agent scope and approvals (Agents), the activity record (Approvals and audit), workspace ownership and deletion (Workspace and folders), accounts and sign-in (Account and profile), or security controls (Security, privacy and compliance). Default powers of each role template and the full permission list stay with the roles session (Q-50).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-206.

#### Q-198 — Who can invite and who can share

**The question.** Options: (A) owners and admins can invite people and change roles; a custom role with the invite permission can invite people (D-37); anyone with share permission on an item or folder can share that item or folder; nobody can give more access than they have themselves; public links can be made only by people with share permission; only owners can make another person an owner or delete the workspace (Workspace and folders, D-121); (B) any member can share anything; (C) only owners can invite or share.

**Example to check (A):** Priya has a custom role that lets her share notes in `notes/launch/` but not edit `Pricing.md`. She can send a view link to `Launch plan.md`. She cannot share `Pricing.md`, and she cannot give a link edit power she does not have.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-207.

#### Q-199 — Invitations

**The question.** Options: (A) a person with invite power invites by email address or makes an invite link with a role chosen (and an optional expiry as **Proposal**); the invitee sees the workspace name and accepts or declines; an invite link gives only the role chosen; pending invites show in the members list and can be cancelled; a person without an account can accept by creating one; (B) invite links always give the owner role; (C) email invites only, no links.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-208.

#### Q-200 — What a public link covers and shows (closes the note part of D-95)

**The question.** Options: (A) a link covers the chosen note or folder, including subfolders; view reads it, comment reads and adds a comment (guest comments wait for approval, D-200), edit lets a visitor change content and each change shows as "Guest" in history and the activity record; a public link shows the title, body and embedded files; front matter fields are hidden unless the sharer turns them on; comments are hidden from visitors unless the sharer turns them on; history, backlinks and other notes stay hidden; the sharer sees the level and can change it or turn the link off at any time, and turning it off stops access at once; (B) a link shows the full note as-is, including front matter fields and comments; (C) a link shows body text only, with no choice to show fields or comments.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-209.

#### Q-201 — How rules combine (D-123)

**The question.** Options: (A) a role and a share add to each other (a person gets the most access any of them gives), unless a deny rule applies; a deny always beats a grant; a narrower rule beats a wider one (a per-item rule, a field rule or a folder scope beats a folder share or role); (B) a share can also remove access that a role gives; (C) only one source applies: the role wins and shares are ignored.

**Examples to check (A):** Sam's role lets him edit `notes/`. A folder share of `notes/launch/` with view only does not lower his edit power, but a per-item rule "view only" on `notes/launch/Pricing.md` stops him editing that note. A field rule hides the `budget` field from external editors even though the folder share allows edit. A custom role with edit power limited to `notes/` does not reach `clients/`.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-210.

#### Q-202 — Creating and changing roles

**The question.** Options: (A) owners, admins and a custom role with the manage settings permission can create, copy, edit and delete custom roles; a role starts from a template or blank; a plain summary shows what the role can do; changes apply at once to everyone who has the role; a role can be deleted only when nobody has it, or those people move to another role first; every workspace keeps at least one owner; the four templates stay built-in and can be a base (D-27), and their default powers stay with the roles session (Q-50); a preview of what the role sees and can do is **Proposal**; (B) a role cannot be changed after it is made; (C) only owners can create roles.

**Recommendation:** Yes to A.

**Answer:** Agreed, and made clear that preset roles such as admin are configurable in what is and is not allowed too; they serve as examples that work well. See D-211.

#### Q-203 — Shares with people, roles and groups

**The question.** Options: (A) a share on a note or folder goes to a person, a role or the whole workspace; there are no ad-hoc groups in the base product (teams and companies stay **Later** in Security, privacy and compliance); a visitor through a public link never becomes a member; an outside collaborator joins as a member with a role; outside guest accounts are not in the base; (B) ad-hoc share groups in the base product; (C) link visitors become viewer members automatically.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-212.

#### Q-204 — Publishing stays Later

**The question.** Options: (A) keep Publishing as a **Later** scope row (D-81, D-165), outside the base product; make no product choice here; public pages, sites with navigation, custom domains and themes stay **Ideas**; a public link to a note stays a separate feature (D-28, D-200); (B) pull Publishing into the base product now and detail it; (C) drop Publishing entirely.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-213.

### Round 27 — Comments and notifications (answered 2026-12-24)

#### Q-188 — Boundary of this domain

**The question.** Confirm the boundary. Comments and notifications owns comments, threads, replies, resolve, mentions, comment rules and moderation, the four notification channels and each person's settings, which events notify, and the in-app inbox. It does not own the items comments attach to (their domains), who can open items and links (Permissions and sharing), approval actions themselves (Approvals and audit), the activity record (Approvals and audit), the shell layout (App shell), or agent behaviour (Agents).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-197.

#### Q-189 — How comments work

**The question.** Options: (A) comments attach to notes, tasks, events, folders, database rows and canvas cards (D-33); threads are one level deep (reply to a comment, no nested threads); people edit and delete their own comments; an edited comment shows "edited"; a deleted comment with replies leaves "comment deleted"; anyone who can comment on the item can resolve or reopen a thread; resolved threads stay, collapsed; comments live in app data and never change the file (D-33); (B) comments are written into the note file so outside editors see them; (C) flat comments only, with no threads or resolve.

**Example to check (A):** Sam comments "Change this price" on `Pricing`. Maya replies, edits a typo in her reply (it shows "edited"), then resolves the thread. The file `Pricing.md` has no change.

**Recommendation:** Yes to A.

**Answer:** Agreed, with nested threads: threads can be nested, and a person can reply to a reply, shown indented. See D-198.

#### Q-190 — Mentions and who hears about a comment

**The question.** Options: (A) typing `@name` mentions a workspace member who can open the item; a mention always notifies that person on the channels they turned on; other comment notices go only to people in the thread and to people who follow it; people can follow or unfollow a thread; the author is not notified of their own comment; (B) every comment notifies everyone who can open the item; (C) mentions stay an **Idea** only.

**Example to check (A):** Maya types `@sam` in her comment. Sam gets a notice. Priya, who can open the note but is not in the thread and does not follow it, gets none.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-199.

#### Q-191 — Who can comment and who can moderate

**The question.** Options: (A) by default any workspace member who can open an item can comment on it; the roles session (Q-50) can give or remove comment power for custom roles; a public link set to "can comment" (D-28, D-33) lets a visitor comment under a name they type, and the comment shows as "Guest"; such comments wait for a member to approve before other people see them; owners, admins and a role with moderation power can hide or delete any comment; agents follow the same rules inside scope (D-173); (B) visitors with a comment link show at once with no approval; (C) visitors must have an Agent OS account to comment.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-200.

#### Q-192 — Channels and per-person settings

**The question.** Options: (A) the four channels from D-43 (in the app, by email, by push, on the desktop); each person switches each channel on or off and chooses which kinds of events use each channel; defaults: in the app on; email on for approvals, mentions and invitations; push and desktop off until turned on; desktop notices show only while the desktop app is open; a person's choices belong to them and work in every workspace; owners and admins cannot change another person's choices; every notice has an off switch for that kind; (B) workspace owners fix the channels for everyone; (C) all four channels are on for every event.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-201.

#### Q-193 — What notifies at once and what waits

**The question.** Options: (A) notify at once for: approvals and requests (D-23, D-46), mentions (D-199), workspace invitations, a run or workflow that fails or needs help, and a request to open a shared link; comments on followed threads follow the person's choice; other changes such as file changes, task changes and other comments do not interrupt; they wait in the in-app inbox, with a daily summary email for people who turn it on; weekly summaries and quiet hours stay **Ideas**; (B) every change notifies at once; (C) only approvals notify and everything else is silent.

**Example to check (A):** an agent run fails at 23:00. Maya gets a push notice because she turned push on for failed runs. A new comment on a note she does not follow waits in her inbox and her daily summary.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-202.

#### Q-194 — The in-app inbox

**The question.** Options: (A) a bell in the top bar (D-43, App shell) opens the in-app inbox; it groups waiting items: comments and mentions, approvals, invitations, failed runs and workflow failures; each row has an action (Open, Approve, Reply) so a person can clear items without leaving the inbox; a badge counts unread items; read state belongs to the person and syncs across their devices; an inbox item links to the item and does not replace the activity record (D-66); layout stays **Proposal**; (B) no list: notices only go to email, push and desktop; (C) the inbox is the activity record itself.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-203.

#### Q-195 — Notices from agents, workflows and plugins

**The question.** Options: (A) agents and workflows can send a notice to a workspace member, for example "run finished" or "needs help"; a notice goes only through that person's chosen channels and names the sender (agent, workflow or plugin); these notices go in the activity record (D-66); plugins can send notices through the same four channels inside their approved permissions (D-178); nobody can send email to addresses outside the workspace; invitations are handled by Account and profile; (B) agents and workflows cannot notify people; (C) agents can email any address they are given.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-204.

#### Q-196 — Privacy and safety of notices

**The question.** Options: (A) a notice never shows content from an item the receiver cannot open; it shows the item title, the sender and the kind of event only; on lock screens and in email previews details stay hidden by default and the person can turn previews on; email and push notices link back to the app and need sign-in; a mention in a private item reaches only people who can open it; rate limits and abuse controls on public comment links are Stage 2 (NFR-04); (B) full content in every email and push notice; (C) notices always show only "you have a new notification" with no title.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-205.

### Round 26 — Search (answered 2026-12-24)

#### Q-180 — Boundary of this domain

**The question.** Confirm the boundary. Search owns the search bar (D-74, D-117), what search covers, the local index and when it updates, filters, ranking, result groups, folder scoping, and the search tool agents use. It does not own the items it searches (their domains), the shell layout (App shell), permissions (Permissions and sharing), the activity record (Approvals and audit), or saved views (Views and databases).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-189.

#### Q-181 — Filters, ranking and grouping

**The question.** Options: (A) keep the filters from D-74 (folder, tag, kind, date) as filter chips or a short row; typed filters such as `tag:launch`, `folder:projects`, `kind:task` and `after:2026-12-01` stay **Proposal**; results show as you type, grouped by kind; names come first (D-117), then title matches, then content matches; for equal matches the newer item comes first; "search in this folder" starts from the file tree; the exact ranking rules stay **Proposal** for design; (B) sort only by newest, grouped by folder; (C) no filters or typed filters.

**Example to check (A):** Maya types `pricing`. `Pricing.md` shows first. Next come a task titled "Update pricing page", then Sam's comment on `Pricing`, then the event "Pricing review". She clicks the "comment" chip and sees only the comment.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-190.

#### Q-182 — The local index

**The question.** Options: (A) each app keeps its own local index, built from that workspace's copy on the device; it updates soon after a change, rebuilds by itself if lost, and is never synced between devices, shared, or included in exports; offline, it indexes the local copy and offline edits, then catches up with the copy after sync; nobody has to manage it; how it is built and stored is Stage 2; (B) the index lives in the cloud only, so search needs a connection; (C) one shared index for the whole workspace across devices.

**Example to check (A):** Maya edits a note offline on a plane. The index adds the new words at once. When she is back online, the index catches up with the synced copy. Sam's laptop has its own index.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-191.

#### Q-183 — Local folders and outside drives

**The question.** Options: (A) search covers the cloud folder and the local folders a workspace connects and syncs (D-19, D-30); a local folder is searchable only on devices where it is connected (for example the desktop app or the helper app), not from the hosted web app alone; results there follow the same permissions and scopes; files that cannot be read as text (for example images or PDFs) are skipped in the base; how indexing stays in step with sync is Stage 2; (B) search covers the cloud folder only; (C) the cloud service keeps a copy of local folder text so every app can search it.

**Example to check (A):** Maya connects her local `clients/` folder on her Mac. Search finds notes in it on her desktop app. On her phone the same search finds the cloud folder only.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-192.

#### Q-184 — Permissions in search

**The question.** Options: (A) every result, preview and snippet is checked against the person's current permissions when they search; when access changes, results disappear at once; this covers custom roles, folder scopes, per-field rules (D-37), private chats (owner only), workspace agent chats (members who can see the activity record, D-168), and agents (inside their scope; a personal agent never sees more than its owner, D-23, D-171); a public link gives that item only, not search; (B) results can show the title and a hidden preview of items the person cannot open, but opening is blocked; (C) search checks permissions on a delay.

**Example to check (A):** Sam makes his pricing chat private. Maya's open search for `pricing` drops that chat on her next search, with no reload of anything else.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-193.

#### Q-185 — What search covers

**The question.** Options: (A) search covers every kind in D-74, plus full database app rows (D-40) and plugin data rows shown as data rows (D-80, D-180), inside their connection and plugin permissions; form answers count as items and are searchable when the person can open them; notifications are not in the base search (an **Idea**); views are rules, not content, so you search the items they list, not the view; (B) search covers notes and files only, and tasks, events and app data each get their own search box; (C) plugin data is never searchable.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-194.

#### Q-186 — Agents and search

**The question.** Options: (A) agents get one search tool through the Agent OS MCP server (D-171); it returns links to items inside the agent's scope and permissions; an agent can search the activity record when the person starting it can see the record (D-66, D-173); plugins do not read the workspace index in the base product, and a plugin's own search tool uses its own data; later, a plugin may use search through the public API (Later, D-81, D-185); exact tool names and parameters stay **Proposal**; (B) agents get no search tool and must read files one by one; (C) agents get direct access to the index.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-195.

#### Q-187 — Base search and extras

**The question.** Options: (A) the base product is word and name search only: exact words, prefixes and quoted phrases, plus the filter chips (D-74); typed filters stay **Proposal**; all of these stay **Ideas**: semantic search by meaning, an AI answer above the results, search inside images and PDFs, field and people operators like `assignee:sam` or `status:doing`, saved searches that become views, search across all of a person's workspaces at once, and search inside history versions; which parts land in Version 0.1 and the build order stay with Q-72 and Q-74; (B) add semantic search and AI answers to the base; (C) add PDF and image text to the base.

**Recommendation:** Yes to A.

**Answer:** Yes to option A. See D-196.

### Round 25 — Connections and plugins (answered 2026-12-24)

#### Q-168 — Boundary of this domain

**The question.** Confirm the boundary. Connections and plugins owns connection setup (open standards, the built-in list and plugins), the plugin directory, plugin permissions, install, update, remove and review, the sharing library (items, publishing, labels, install), and developer access (public API, access keys, webhooks, command-line tools, plugin developer kit). It does not own roles and permissions (Permissions and sharing), the approval screen and activity record (Approvals and audit), agent setup and tool choice per agent (Agents), the workflow builder (Workflows), or tool details for tasks, events and views (their domains).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-176.

#### Q-169 — Connection setup and personal connections

**The question.** Options: (A) a connection is set up once in Settings → Connections, from the built-in list, an open standard (for example an MCP server address or an open API) or a plugin; a person signs in, picks what it can do (show content, write, or both) and tests it; an MCP server is added by address, and a person approves what it can reach, and again if an update changes that; a connection belongs either to one person (only they see and use it) or to a workspace (added by owners, admins and custom roles with the connection permission, D-138, and used inside each member's permissions); a personal connection is not shared with a workspace agent, so a team connects a workspace account instead; (B) personal connections can be shared with a workspace; (C) only workspace connections exist.

**Example to check (A):** Maya connects her Gmail through a plugin for herself. A new mail trigger starts her personal notes helper. When the team needs a shared GitHub account, an admin adds a workspace connection, and the coding workspace agent uses it inside its scope. Sam cannot use Maya's Gmail.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-177.

#### Q-170 — Plugin permissions and what a person sees before install

**The question.** Options: (A) every plugin lists its permissions, tools, triggers, shell slots (D-160) and data use before install; the install page shows the label, the safety note and that list; a person approves the permissions before turning the plugin on; the plugin gets only what the person approved, and uses connections owned by the person or the workspace, never raw keys (D-175); an update that adds a permission asks again; (B) plugins get every permission they list on install, with no new ask on update; (C) permissions show only after install, in settings.

**Example to check (A):** a mail plugin asks to read mail and add a right-panel tab. The install page says "Community", shows the safety note and lists both. Maya approves. A later update that asks to send mail shows a new request and stays off until she approves.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-178.

#### Q-171 — Plugin install, update, remove and crash

**The question.** Options: (A) a person installs a plugin from the directory or by link, and turns its tools, triggers and UI pieces on or off in Settings → Plugins; updates install after a notice (community updates show what changed; official updates are reviewed first, D-50); removing a plugin stops its tools, triggers and UI at once and keeps the workspace content it made; if a plugin crashes or is removed during a run, the run stops, shows as failed in the activity record, and a person can retry; (B) updates install by themselves with no notice; (C) removing a plugin deletes the content it made.

**Example to check (A):** the mail plugin crashes mid-run. The run shows "failed: mail plugin stopped", and Maya retries after turning it back on. When she removes the plugin, the notes it made stay in `inbox/`.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-179.

#### Q-172 — What a plugin can change, and where its data lives

**The question.** Options: (A) a plugin can change only what Agent OS exposes: tools for agents, triggers, connections and UI in the shell slots (D-160); it cannot change the core shell layout, other plugins or a person's settings, and it runs isolated, so one plugin cannot read another plugin's data or any key; connection settings, plugin settings and plugin data are Agent OS app data, with secrets stored separately (D-175); plugin data can show as data rows in a full database (D-40); export includes plugin data as readable files and leaves out secrets (D-57); (B) plugins are trusted app code with full app access; (C) plugin data stays outside export.

**Example to check (A):** a budget plugin stores its rows in app data. A full database shows them as data rows. Export includes the rows and leaves out the plugin's signing secret.

**Check:** the owner first picked B. B conflicted with D-160 (shell slots and permissions before install) and D-178 (a plugin gets only approved permissions and never raw keys). The owner then chose C: option A as written.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-180.

#### Q-173 — Official review, limits and usage

**The question.** Options: (A) the Agent OS team reviews plugins for official status against one public checklist: safety, limited permissions, clear data use, no secrets, works as shown; a pass adds the "Official" badge and lists the plugin first (D-50); exact review steps and wait time stay **Proposal**; plugin storage and cloud run time count toward the workspace plan limits (D-61), and there is no separate plugin quota; exact numbers stay with Billing (Q-68); (B) any workspace can mark its own plugins official; (C) plugins have their own separate paid quota.

**Example to check (A):** a community plugin asks for broad file access. The reviewer sends it back with a note to ask only for `projects/`. After the fix and a pass, it shows "Official".

**Recommendation:** Yes to A.

**Answer:** Option A. See D-181.

#### Q-174 — Agents and the sharing library

**The question.** Options: (A) agents can search the sharing library, explain an item and what it needs, and prepare an install or a publish draft inside scope; a person confirms every install and every publish; agents use the sharing tools through the Agent OS MCP server (D-171), and every install, publish and change goes in the activity record (D-66); (B) agents can install and publish without a person; (C) agents cannot touch the sharing library.

**Example to check (A):** Maya asks her research helper to find a weekly planning workflow. It shows two, explains what each needs, and Maya clicks Add. The record shows "installed Weekly planning (requested by research helper, approved by Maya)".

**Recommendation:** Yes to A.

**Answer:** Option A. See D-182.

#### Q-175 — Sharing library items and packaging

**The question.** Options: (A) the library is one place for view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates, forms, plus the plugin directory; each item has a page with title, description, pictures, author, version, what it needs and Add; where an item can be a real file, adding copies files into the workspace (D-13, D-69), and app data items are added as app data; nothing carries keys, logins or personal data (D-169); a starter workspace is a bundle of folders, notes, views, workflows, helpers and templates with a small sample size (exact size **Proposal**, ties to Account D-47); labels: "Community" by default, and a reviewed badge with the same checklist as official plugins for items that pass (**Proposal**); (B) only plugins live in the library, and templates stay local; (C) every item stays in the library account and is not copied into the workspace.

**Example to check (A):** Maya adds the "Client project" starter. `clients/acme/` appears with a project note, a board, a workflow and a helper inside her workspace.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-183.

#### Q-176 — Sharing library: updates, removal, reports, paid items

**The question.** Options: (A) installed copies update only when a person chooses, and changed local files are never overwritten silently (D-52); a person can remove an item in one click and keeps the files already copied; every item has a report button; workspace owners and admins can block an item or plugin for their workspace; all items are free in the base product, and paid items stay **Idea** with Billing (Q-68); (B) updates replace installed copies automatically; (C) items can be paid now, with a revenue share.

**Example to check (A):** Sam publishes a new version of "Weekly planning". Maya sees "New version" and clicks Update. The workflow she changed is kept, and the new step is shown for her to accept.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-184.

#### Q-177 — Public API and access keys

**The question.** Options: (A) keep the D-81 split: the public API, access keys and the plugin developer kit stay outside the base product (**Later**) for now; when built, a key belongs to a person or a workspace, never has more access than its maker (D-23, D-37), can be limited in scope and time, and can be turned off; every call goes in the activity record (D-66); a key can start a workspace agent run only if its maker can, and the run keeps the agent's scope and approvals; how keys are stored and checked is Stage 2; (B) move the public API and access keys into the base product now; (C) keys have full workspace access with no limit.

**Example to check (A):** a script uses Maya's key with scope "add notes in `inbox/`". It adds a note, and the record shows which key did it. A call outside that folder fails.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-185.

#### Q-178 — Webhooks

**The question.** Options: (A) owners, admins or a role with the permission set outgoing webhooks: choose the events (for example a task change, a new comment, a finished agent run) and a web address; incoming webhooks give a web address and secret that start a workflow or an agent run (D-51, D-71); a failed delivery shows in the activity record (D-66); the exact events, retry rules and signing are Stage 2; (B) webhooks only send from workflows, and there are no incoming webhooks; (C) no webhooks beyond workflow steps.

**Example to check (A):** the weekly plan workflow calls an outside project tool through a webhook. When the call fails, the run shows it as failed in the activity record.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-186.

#### Q-179 — Command-line tools and developer kit

**The question.** Options: (A) the command-line helper for local folders and agents (D-42) stays the command-line tool in the base product; a separate command-line tool for the public API and the plugin developer kit stay outside the base product for now (**Later**, D-81), and what the kit holds is **Proposal** for its design; plugin rate limits follow plan limits (D-61), and exact numbers stay with Billing (Q-68); (B) ship the API command-line tool and the developer kit in the base product now; (C) no developer kit; plugins are written by hand only.

**Example to check (A):** a developer writes a plugin by hand today. A starter kit and test tools come later, with the public API.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-187.

### Round 24 — Agents (answered 2026-12-24)

#### Q-158 — Boundary of this domain

**The question.** Confirm the boundary. Agents owns what an agent is and how it is set up (kinds, helpers, instructions, model, tools, scope and limits), how runs start, agent chats and their history, memory and context, outside agent connections, schedules and triggers for agents, where models and keys connect, and agent rules for comments. It does not own roles and permissions (Permissions and sharing), the approval screen and activity record (Approvals and audit), the workflow builder (Workflows), the plugin directory and connection setup (Connections and plugins), the shell around chat (App shell), or tool details for tasks, events and views (their domains).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-166.

#### Q-159 — How an outside agent connects

**The question.** Options: (A) the helper app starts the outside agent tool (for example Claude Code) on the person's computer against chosen local folders, and Agent OS shows its session (messages, actions, diffs, command output, approvals) in an Agent OS chat tab; the tool keeps its own model, login and own tools; when it uses Agent OS tools, they follow the agent's scope and approvals; it runs when the helper app is on, from web or desktop; (B) hand-off only: Agent OS opens the outside tool in its own window on the folder and the session stays there; (C) cloud only: outside agents connect from the cloud to the workspace without the helper app.

**Example to check (A):** Maya connects Claude Code, picks local folder `pricing-site`, and asks for a change in an Agent OS chat tab. Claude Code runs on her Mac with her own login and shows its plan, diffs and command output there.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-167.

#### Q-160 — Who uses a workspace agent, who approves, who sees chats

**The question.** Options: (A) any workspace member can chat with a workspace agent; the agent still acts only with its own role and scope; approvals outside scope go to people who can manage agents (owners, admins and custom roles with that permission); workspace agent chats belong to the workspace and are visible to members who can see the activity record (D-70); personal agent chats are private to their owner; people can delete their own chats; deleting an agent keeps its activity record; (B) only owners and admins can use workspace agents; (C) each member's use of a workspace agent is private to that member.

**Example to check (A):** Sam, an editor, asks the `notes` workspace agent to sort `inbox/`. It works inside its scope. When it asks to edit outside its folder, Maya (an admin) gets the request. Later Sam sees that chat in the workspace.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-168.

#### Q-161 — Agent setup, helpers and shared templates

**The question.** Options: (A) the built-in agent helpers are notes, research, coding and writing; each agent is Agent OS app data with a name, instructions, model, tools, skills and context (a skill is an optional pack of extra instructions and adds no access by itself); people edit helpers or make new agents, and can reset a helper to its default; sharing an agent helper through the sharing library copies its setup as a template a person can add, without models, keys or logins, so the receiver's copy uses the receiver's own model and login; (B) agent definitions are real files in the workspace folder; (C) fixed built-in helpers only, no custom agents.

**Example to check (A):** Maya edits the `notes` helper to always use her launch template and shares it with Sam. Sam adds it, connects his own model, and gets the same instructions with his own login.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-169.

#### Q-162 — Agent memory and context

**The question.** Options: (A) no hidden long-term memory: each new chat starts with the agent's instructions and the context a person gives it (chosen folders, notes, views in context D-150, templates); within a chat the agent remembers the thread; lasting memory across chats is ordinary workspace files the agent reads and writes inside its scope, so people can see, edit and export it; (B) a private memory store per agent in app data that people can read and edit; (C) the agent remembers everything across chats automatically with no control.

**Example to check (A):** the `notes` helper keeps a `agent-memory.md` file in its folder. It reads it on Monday runs, and Maya can read and correct it any time.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-170.

#### Q-163 — Tools and MCP design

**The question.** Options: (A) one Agent OS MCP server gives agents the same actions people have (D-98), grouped by area (files, search, tasks, events, views and rows, comments, templates, notifications and sharing); Agent OS's own agents and connected outside agents use it; every call checks permissions, field rules and scope, and goes in the activity record; plugins add tools; people add and remove tools per agent; exact tool names and parameters stay **Proposal** for design; (B) a separate MCP server per area; (C) a fixed internal tool list with no MCP.

**Example to check (A):** the `notes` helper uses the tasks tool to make a task and the files tool to edit `Weekly plan.md`, inside its folder. A comment tool call outside scope asks for approval first.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-171.

#### Q-164 — Schedules, triggers and run controls

**The question.** Options: (A) a schedule or trigger belongs to the agent: a personal agent's owner sets them; a workspace agent's schedules and triggers are set and changed by owners, admins and custom roles with the manage agents permission (D-29), and follow its scope and approvals; an unattended run that needs approval pauses and asks through the notification channels (D-43), then waits; people with permission can pause or turn off a schedule or trigger and stop a waiting or running run; each run goes in the activity record; cloud agent time follows the plan (D-61), and exact limits stay with Billing (Q-68); (B) any workspace member can add schedules and triggers; (C) owners only, for both kinds of agent.

**Example to check (A):** Maya adds a Monday 8 schedule to the `notes` helper. On a Monday the run stops for approval outside its folder; it waits, Maya gets a notification, and she stops it.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-172.

#### Q-165 — Agents, comments and the activity record

**The question.** Options: (A) agents read comments, reply in threads and resolve them inside scope, like people (D-33, D-98); an agent's reply shows it came from an agent; agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope; every reply and resolve goes in the activity record; (B) agents read comments only, with no replies, resolve or activity record access; (C) agents reply but cannot resolve and cannot read the record.

**Example to check (A):** a comments helper drafts and posts a reply on `Pricing` and resolves the thread. The record shows "notes helper replied (approved by Maya)". Sam, who can see the record for that workspace, can ask a helper what changed last week.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-173.

#### Q-166 — Local agents offline

**The question.** Options: (A) a local agent through the helper app works offline against local folders when its model runs on the computer (for example Ollama or LM Studio); with a cloud model it needs a connection and waits; cloud agents need the internet; offline runs and edits sync later under D-59, D-52 and D-120; (B) local agents never work offline; (C) local agents may queue runs for a cloud model and run them when online.

**Example to check (A):** Sam edits notes on a train with a local model. The helper app runs the `notes` helper offline on his local folder. Back online, the edits sync.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-174.

#### Q-167 — Keys, sign-in and removing connections

**The question.** Options: (A) agents never sign in as a person and never get a person's login session; each agent uses model connections and tool connections owned by the person or the workspace; keys are stored as secrets and never show in chats, files, exports or the activity record; a person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once; workspace connections are managed by owners, admins and custom roles with the connection permission (D-138); (B) agents keep keys in their instructions or workspace files; (C) an agent may use its owner's sign-in session.

**Example to check (A):** Maya removes her OpenAI connection from the `notes` helper. Its next run says the model is not connected and asks her to connect one. Her key text never appears in the chat or the export.

**Recommendation:** Yes to A.

**Answer:** Option A. See D-175.

### Round 23 — App shell (answered 2026-12-24)

#### Q-147 — Boundary of this domain

**The question.** Confirm the boundary. App shell owns the frame around every screen, the workspace home layout, the workspace switcher, tabs, split panes, the right panel, menus, the command bar, the status strip, appearance and layout settings, custom CSS, shortcuts, and the phone layout. It does not own the content shown, notification channels, workspace access, or plugins themselves.

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-153.

#### Q-148 — The shell frame

**The question.** Options: (A) settle the frame as described: top bar, left sidebar, tabs with split panes, right panel, menus, dialogs and command bar, status strip, phone layout with bottom tabs and sheets, and empty, loading, error, offline and no-permission states; panel sizes, tab details, animations and screen structure stay builder freedom; (B) keep it as **Proposal**; (C) fix one exact layout with no builder freedom.

**Example to check (A):** Maya opens `Launch plan.md` in a tab, splits the pane to see the `Launch work` board, and keeps the agent chat in the right panel.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-154.

#### Q-149 — Where settings live

**The question.** Options: (A) settings are Agent OS app data; appearance and shortcuts belong to the person across all their workspaces; home layout, saved layouts and open tabs belong to the person per workspace; device-level choices belong to the device; a workspace default theme stays **Idea**; (B) everything belongs to the person across all workspaces; (C) everything belongs to the workspace and applies to all members.

**Example to check (A):** Maya picks a dark theme and her own shortcuts, and uses them in both `Work` and `Personal`. Her `Work` home shows the `Launch` board; her `Personal` home shows a journal view. Sam's `Work` home is unchanged.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-155.

#### Q-150 — Tabs, panes and layouts, and the phone

**The question.** Options: (A) on web and desktop, tabs stay open after reload unless closed, split panes show two or more items side by side, and named layouts switch quickly or reset to default; on a phone, one screen at a time, bottom tabs switch tools, right-panel content opens as a sheet, and there are no split panes; exact limits and drag behaviour stay **Proposal**; (B) saved layouts on desktop only; (C) split panes on phones too, stacked.

**Example to check (A):** Maya switches from her "Writing" layout to her "Planning" layout in two clicks. On her phone she opens the same workspace, reads a note, and opens comments in a sheet.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-156.

#### Q-151 — The command bar

**The question.** Options: (A) one command bar, opened from the keyboard, holds app actions and commands from plugins; opening items by name and content search stay in the search bar (D-74, D-117); each action shows its keyboard shortcut; (B) the command bar also replaces the search bar for opening items; (C) no command bar; menus only.

**Example to check (A):** Maya presses the shortcut, types "new event", and the event form opens. To open `Launch plan.md`, she types in the search bar.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-157.

#### Q-152 — Offline and sync in the shell

**The question.** Options: (A) the shell stays fully usable offline from the local copy; the status strip shows offline state, sync in progress, and pending changes; conflicted items show a marker, and the conflict screen opens from the status strip or the item; nothing is lost or overwritten; (B) offline mode is read-only; (C) the shell hides views and home content offline.

**Example to check (A):** Maya edits a note on a train. The status strip shows "Offline, 2 changes waiting". Back online, it syncs; the other note she and Sam both changed shows a conflict marker and opens the conflict screen.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-158.

#### Q-153 — Custom CSS and themes

**The question.** Options: (A) custom CSS belongs to one person, changes how their own app looks, and does not run scripts or reach other people's data; themes and layouts that people share are plugins and follow the plugin rules and review (D-44, D-50, D-80); a theme gallery and marketplace themes stay **Idea**; (B) custom CSS applies to the whole workspace; (C) remove custom CSS.

**Example to check (A):** Maya adds CSS to round her tabs and make her sidebar narrower. Sam sees his own look unchanged. Maya shares her theme as a community plugin; it carries its permissions and review label.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-159.

#### Q-154 — Plugins in the shell

**The question.** Options: (A) Agent OS defines shell slots where plugins can place UI pieces: panels, tabs, views, commands and status items; a plugin cannot change the core shell layout or other plugins; before install, the plugin lists which slots and permissions it uses, and a person approves them; plugin rules follow D-80, D-44, D-50; (B) plugins can change any part of the shell freely; (C) plugins add commands only.

**Example to check (A):** a community plugin adds a "Budget" panel to the right panel and a "Start invoice run" command. Its install page says it uses the right panel and reads files in `projects/`.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-160.

#### Q-155 — Agents and the shell

**The question.** Options: (A) agents do not control a person's screen, layout, theme or shortcuts; agents act on content through tools (D-45, D-98); a chat answer can include links or an "Open" button a person clicks; opening items, switching views and changing layouts stay with the person; (B) an agent may open notes and switch views for the person when asked in chat; (C) agents can change a person's layout or theme through tools.

**Example to check (A):** Maya asks her helper to find last week's pricing note. The helper replies with a link. Maya clicks it, and the note opens in a new tab.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-161.

#### Q-156 — Agent chat and runs in the shell

**The question.** Options: (A) settle both: an agent chat can sit in the right panel, a tab or its own screen and stays open while a person moves between notes and views; on a phone it opens as a sheet or full screen; the shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests; approvals also arrive in the four channels (D-43); (B) agent chat opens only as its own screen; (C) keep both as **Proposal**.

**Example to check (A):** Maya keeps her chat in the right panel while she edits `Launch plan.md`; the run shows a file diff and an approval button.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-162.

#### Q-157 — Accessibility

**The question.** Options: (A) base quality for every screen: full keyboard reach, clear focus order, screen reader labels, readable contrast, and respect for the system "reduce motion" setting; a fully keyboard-driven mode and compact density modes stay **Idea**; exact details stay **Proposal**; (B) add a complete keyboard-only mode now; (C) leave accessibility to the builder with no rules.

**Example to check (A):** Sam uses only a keyboard to open the home, move to the `Launch work` board and open a card; the focus ring shows where he is. Maya turns on "reduce motion" and tab changes stop animating.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-163.

### Round 22 — Views and databases (answered 2026-12-24)

#### Q-136 — Boundary of this domain

**The question.** Confirm the boundary. Views and databases owns saved views, both database modes, field types, formulas and rollups, board, table, list and calendar layouts, and forms. It does not own note files and the editor (Editor), tasks (Tasks), events (Calendar), public link levels and roles (Permissions and sharing), notification channels (Comments and notifications), connections, or import and export.

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-142.

#### Q-137 — Converting database modes and storing settings

**The question.** Options: (A) a files-only database can become a full database, and existing note rows stay notes; a full database can become files-only only when every row is a note with fields; database settings (which folder, which fields) live in Agent OS data per workspace, not in the note files; (B) modes are fixed at creation; (C) settings live in a special note file in the folder.

**Example to check (A):** `Projects` is files-only over `projects/`. Maya adds an integration data row. The database becomes full; the note rows stay Markdown files. She later removes the data row and can switch back to files-only.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-143.

#### Q-138 — Filter, sort and group rules

**The question.** Options: (A) filters have conditions that match each field type (for example equals or not equals for choice fields, contains for text, before or after for dates, empty or not empty), and conditions join with AND or OR groups; a view can sort by more than one field; grouping works by a single-choice field, a person field, a checkbox or a date bucket; exact wording and the filter screen stay **Proposal**; (B) one simple filter and one sort field only; (C) write filter rules as text.

**Example to check (A):** a view shows `Projects` where (`status` is `doing` or `todo`) AND `due` is not empty, sorted by `due` first and `status` second, grouped by `status`.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-144.

#### Q-139 — Sharing a view

**The question.** Options: (A) views follow the permissions of the items they show: a view can be placed on the home, in a folder or as a database tab, and people see only the rows they can open; sharing a view with someone uses the folder or workspace role that holds it; public views stay an **Idea**; (B) a view can be shared with a person or by public link on its own, like a note (D-28); (C) put public views in the base product.

**Example to check (A):** Maya puts the `Launch work` board in `notes/launch`. A contractor with access to `notes/launch` sees the board, and only the rows their access allows.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-145.

#### Q-140 — Form page and building

**The question.** Options: (A) settle the clean-page proposal as one decision: a form is a clean page that anyone with the link can open, inside or outside the workspace, with no access to the rest of the workspace, and no sign-in; the builder lets a person pick fields in order, set labels and help text, mark required fields, pick choice options from the field, write the message after sending, and show the workspace name and a short description; a form can be closed by turning the link off or by a close date; an old link then shows "This form is closed", and answers already sent stay; (B) the same, but people must sign in to fill in a form; (C) keep the page and builder as **Proposal**.

**Example to check (A):** Maya makes a "Request" form. Sam opens the link without an account, fills it in, and sees her thank-you message. A new row appears in `Requests`. After Friday the link says "This form is closed".

**Recommendation:** Yes to A.

**Answer:** Yes. See D-146.

#### Q-141 — Who can build, share and close a form

**The question.** Options: (A) a person needs edit rights on the database or view to build or change a form, and share rights on it to share or close the link; in a database made from a view with both note rows and app rows, the builder must pick at build time where answers land: a note in a folder, or an app row; (B) anyone who can open the database can build a form; (C) only owners and admins can build, share or close forms.

**Example to check (A):** `Feedback` can take note rows in `feedback/`. A form built from a view of mixed rows asks Maya to pick "note in `feedback/`". An editor on that database can build a form; a viewer cannot.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-147.

#### Q-142 — Form answers as a trigger

**The question.** D-51 lists triggers and does not name form answers. Options: (A) a new form answer is a trigger that can start an agent run or workflow, inside the normal scope and approvals (D-51); (B) form answers cannot start runs in the base product; (C) keep it as an **Idea**.

**Example to check (A):** "When a new `Requests` answer arrives, classify it and notify Maya." A workflow starts on the new row.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-148.

#### Q-143 — Can someone change an answer after sending

**The question.** Options: (A) people outside the workspace cannot edit or delete their answer after sending; they add a new form entry if needed; inside the workspace the answer is a row, so editing and deleting follow the database's roles and permissions (D-37), and an editor can also delete the row; (B) every sender gets a private link to edit or delete their own answer; (C) answers are locked for everyone once sent.

**Example to check (A):** Sam sends a request and spots a typo. He sends another answer, and Maya deletes the first row from `Requests`.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-149.

#### Q-144 — Agents, views, rows and field rules

**The question.** Options: (A) agents use the same views, rows and fields as people through Agent OS tools, inside their scope; custom roles and per-field rules apply to agents the same as to people (D-37, D-98); a person can put a view in an agent's context; agents can draft a form from a database's fields, read, summarise and turn answers into tasks inside their scope, and a person checks and shares any form; the exact tools stay **Open**; (B) agents read rows but cannot edit app-data rows; (C) agents use a separate API with its own permissions.

**Example to check (A):** A role lets a helper see the `budget` field but not edit it. The helper reads `budget` in a view and cannot change it; it can edit `status`.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-150.

#### Q-145 — Custom field types, formulas and rollups

**The question.** Options: (A) custom field types build on the same field rules as built-in types (name, value, display); formulas and rollups are computed from the row's fields and links when the row is read or changed; people and agents, including agents through tools, get the computed value and cannot write to it directly; the exact formula language and builder stay **Open**; (B) custom field types are plugins with their own storage; (C) formulas and rollups are stored values that update on a schedule.

**Example to check (A):** a rollup counts linked tasks where `status` is not `done`. The helper reads the count as a number and cannot change it.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-151.

#### Q-146 — Limits, spam and abuse

**The question.** Options: (A) file upload size and plan limits belong to NFR-07 and Billing (Q-68); spam and abuse controls for public form links belong to Security, privacy and compliance; answer limits, "form is full" and "send me a copy" stay **Idea**, while close dates are settled in D-146; (B) set all form limits now; (C) set no limits.

**Example to check (A):** a public form gets 200 spam answers; rate limiting and abuse controls are decided with the Security domain, not here.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-152.

### Round 21 — Calendar (answered 2026-12-24)

#### Q-128 — Boundary of this domain

**The question.** Confirm the boundary. Calendar owns `.ics` event files, the event form, reminders in the event file, repeat rules, time zones and outside calendar connections. It does not own views and calendar layouts (Views and databases), task due dates (Tasks), notification channels (Comments and notifications), or plugins that connect outside calendars (Connections, Plugins).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-134.

#### Q-129 — Reminders in detail

**The question.** D-75 settles that reminders live in the event file and go through notification channels. Options: (A) an event form shows a list of reminders with presets and a custom value; a person adds or removes any number; a workspace sets a default reminder for new events; snooze and task reminders stay **Proposal**; (B) same, plus snooze in the base product; (C) one reminder per event, edited as plain text in the `.ics` file.

**Example to check (A):** "Dentist, 3pm" has reminders at 1 day before and 1 hour before. The event form lists both; the workspace default of 10 minutes does not apply because the person set their own.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-135.

#### Q-130 — Editing a repeating event

**The question.** Options: (A) editing a repeating event asks this event, this and following events, or all events; the choice is stored so outside calendars read it the same way; the exact `.ics` mechanics wait for Stage 2; (B) only this event or all events; (C) every edit changes the whole series until a new event is made.

**Example to check (A):** "Dentist, repeats every 6 months" has four upcoming times. Maya moves the second one to Thursday and picks "this event". The series keeps its other times. She changes the 6-month rule to 12 months and picks "all events".

**Recommendation:** Yes to A.

**Answer:** Yes. See D-136.

#### Q-131 — Time zones and all-day events

**The question.** Options: (A) each timed event stores its own named time zone in the `.ics` file (for example `Europe/Berlin`); Agent OS shows events in the person's current time zone and the event form shows the zone the event was set in; all-day events have a date and no time zone; (B) all events use the workspace time zone only; (C) times are saved in UTC only, with no named zone.

**Example to check (A):** Maya in Berlin makes "Call Sam, 3pm" for Sam in New York. Sam sees it at 9am their time. Maya travels to Tokyo and sees it at 11pm. The file still says 3pm `Europe/Berlin`.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-137.

#### Q-132 — Who connects a shared calendar account, and sync conflicts

**The question.** Options: (A) two-way account sync connects for one person (their own account, seen only by them) or for a workspace; a workspace connection is added by an owner, admin or a custom role with the connection permission (D-29), and members with calendar access see it; when the same event changes in Agent OS and an outside calendar between syncs, Agent OS stops that event and asks which version to keep, like D-52; (B) every person connects their own accounts only; outside wins conflicts; (C) only owners and admins connect workspace accounts; newest edit wins conflicts.

**Example to check (A):** Sam connects the team Google calendar to `Work`; everyone in `Work` sees it. Maya edits "Pricing review" in Agent OS while Sam moves it in Google Calendar. The next sync stops that event and asks which time to keep.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-138.

#### Q-133 — Task due dates on calendars

**The question.** Options: (A) settle it: a calendar view can show tasks with a `due` date next to `.ics` events as due items, not timed events; clicking one opens the task; (B) tasks show only if the view adds task sources itself (D-36); (C) keep it as a **Proposal**.

**Example to check (A):** A calendar view over `events/` and tasks shows "Pricing review" at 3pm and "Send invoice" on its due date in the all-day row.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-139.

#### Q-134 — Event invitations

**The question.** D-53 says invitations work with two-way account sync. Options: (A) invitations go through the connected Google, Apple or Microsoft account; Agent OS sends no email invitations; to invite a workspace member, share the event file or its note by the normal sharing rules (D-22, D-28); (B) Agent OS also sends its own email invitations to workspace accounts; (C) Agent OS sends email invitations to any address.

**Example to check (A):** Maya adds Sam as an attendee to "Pricing review" from her connected Google account. Google sends the invitation. To show the event to a teammate in `Work`, she shares the event file or links it in a note.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-140.

#### Q-135 — Agents and calendar events

**The question.** Options: (A) agents create and edit `.ics` events, including repeat rules and reminders, like a person and inside their scope; the exact tools stay part of the MCP and tool design (**Open**); every change goes in the activity record (D-66); (B) agents read events only; (C) agents may draft events, but a person must confirm each one.

**Example to check (A):** Maya asks her notes helper to add "Pricing review" on Friday at 3pm with a 1-hour reminder. The helper writes `events/Pricing review.ics` inside its scope; the change shows in the activity record.

**Recommendation:** Yes to A.

**Answer:** Yes. See D-141.

### Round 20 — Tasks follow-ups (answered 2026-12-24)

#### Q-126 — Tasks as app records with lossless round trips

**The question.** Q-119 left where tasks live open. Options: (A) app-managed folder of real Markdown files; (B) tasks are records in Agent OS data, not files; (C) regular notes where the person works. Under B, a task is edited in its own task view in the app, and agents reach tasks through tools.

**Example to check:** a workspace has 3 tasks, `Book venue` with `status: doing`, `due: 2026-12-22`, two comments, and a `parent` link to `Launch plan.md`. Export, delete the workspace, import the export: all 3 tasks are back with the same fields, comments and link.

**Recommendation:** Yes to A. It keeps D-20 and D-13, gives no visible task folder, and still lets every task be reached and edited.

**Answer:** B confirmed, with the round-trip rule: export writes tasks as open Markdown notes with front matter and as CSV; import rebuilds the same tasks with no loss of fields, values, comments or links; each task stays editable in its own task view in the app. See D-132. D-20 is **Superseded**; D-13, D-103 and D-129 are amended.

#### Q-127 — How a quick checkbox line links to an app task

**The question.** With tasks as records, a quick line like `- [ ] Call Sam` in a Markdown note has no task file to link to.

- **A.** The line stays plain Markdown `- [ ] Call Sam`, and Agent OS stores the line-to-task link in its own data.
- **B.** The line becomes a standard Markdown link to an Agent OS task address, for example `- [ ] [Call Sam](agent-os://tasks/abc123)`. The link opens in Agent OS; other editors show link text and the link does not open.
- **C.** A standard Markdown link plus a hidden marker inside the file.

**Recommendation:** Yes to A. It keeps the Markdown file clean and readable in any editor.

**Answer:** B, with export carrying the task links with the tasks. Exported notes rewrite task links to the exported task file path, and import maps them back to the task address. See D-133. D-127 is **Superseded**.

### Round 19 — Tasks (answered 2026-12-24)

#### Q-118 — Boundary of this domain

**The question.** Confirm the boundary. Tasks owns task notes, the quick checkbox line in any note, and the link between the line and its task note. It does not own the note editor and fields in general (Editor), boards and saved views over tasks (Views and databases), calendar layouts of due dates (Calendar), reminders through notification channels (Comments and notifications), or history (History and Restore).

**Recommendation:** Yes. Keep this boundary.

**Answer:** Yes. See D-126.

#### Q-119 — Where task notes live

**The question.** The doc leaves this **Open**. A task note needs a home in the workspace, and new notes now follow the default folder rule (D-119). Options: (A) a standard `tasks/` folder; (B) beside the parent note; (C) ask each time or use the default folder.

**Recommendation:** Yes to A.

**Answer (not settled):** The owner said tasks do not live in a separate location. They want tasks to live inside the app itself, with no visible task folder, and still be reachable and editable. This may touch D-20 and D-13 (tasks are real notes and files), so it stays **Open**. Follow-up question is Q-126.

#### Q-120 — How the quick line links to its task note

**The question.** The doc leaves the syntax **Open**. Options: (A) the task text is a standard Markdown link to the task note, for example `- [ ] [Book venue](tasks/Book%20venue.md)` or the relative path from the note; (B) a wiki link `- [ ] [[Book venue]]`; (C) plain text plus a hidden ID comment.

**Example to check (A):** `Launch plan.md` holds `- [ ] [Book venue](../tasks/Book%20venue.md)`. VS Code shows "Book venue"; clicking opens the task note. Ticking the box in Agent OS sets `status: done` at the top of `Book venue.md`.

**Recommendation:** Yes to A. It matches D-62's lean toward standard Markdown links and works in any editor.

**Answer:** A. See D-127.

#### Q-121 — Default status values

**The question.** The doc leaves the default list **Open**. Options: (A) `todo`, `doing` and `done`, and a workspace can change the list; ticking sets `done`, unticking sets `todo`; (B) add `blocked`; (C) no default list.

**Recommendation:** Yes to A.

**Answer:** A. See D-128.

#### Q-122 — Rename and delete

**The question.** The doc leaves this **Open**. Options: (A) renaming updates links; deleting a task note leaves the line text and a broken link, and restore fixes it (D-103); deleting the parent note does not delete its task notes; deleting a task note does not touch the parent note. (B) Deleting a parent note also deletes the task notes of its quick lines. (C) Deleting a task note also removes the checkbox line.

**Recommendation:** Yes to A. It follows D-94 and D-103.

**Answer:** A. See D-129.

#### Q-123 — Subtasks

**The question.** The doc has "subtasks as a checklist in the task note body" as a **Proposal**. Options: (A) settle it as a Markdown checklist in the task note body; a subtask can itself link to a full task note; (B) subtasks are always separate task notes with a parent field; (C) leave subtasks as a **Proposal**, not settled.

**Recommendation:** Yes to A.

**Answer:** C. Subtasks stay a **Proposal**. No decision.

#### Q-124 — Recurring tasks and reminders

**The question.** Both are **Idea** today; calendar reminders are decided in D-75. Options: (A) keep both as **Idea** for now; (B) put recurring tasks in the base product; (C) put task reminders in the base product through the same notification channels.

**Recommendation:** Yes to A.

**Answer:** A. See D-130.

#### Q-125 — Agents and task lines

**The question.** The doc says agents can create and edit task notes as files inside tools and scope (D-23, D-45). The exact tools are **Open**. Options: (A) agents do everything a person can do with tasks inside their scope, including ticking a quick line or the task note (D-25, D-98); (B) agents edit task notes only; (C) agents may not tick tasks.

**Recommendation:** Yes to A. It matches agent and user parity (D-98).

**Answer:** A. See D-131.

### Round 18 — Editor, second pass (partly answered 2026-12-23)

#### Q-109 — Non-Markdown files in the Editor

**The question.** D-91 says the Editor opens any text or code file. It does not say how each file opens or where the edge sits. Broken into parts after the owner asked to explore the options further.

**109a — How other text and code files open:**

- **A. Source editor.** The file opens as raw text, with colors by file type. No rich formatting and no hidden changes.
- **B. Preview first.** The file opens read-only; the person clicks Edit for the raw text.
- **C. Rich editor for all files.** Risk: changes code indentation, YAML quotes and JSON layout.
- **D. No built-in editor.** Text and code files open in an outside app or download in the browser. This would change D-91.

**109b — Which area opens each kind of file:**

- **A. Each file goes to the area that fits it.** Markdown notes: rich editor (D-64). Other text and code files: source editor. `.ics` calendar events: Calendar event form (D-26), with the raw `.ics` file in the source editor. Images: viewer (D-76). Other non-text files: a file card with download or preview. CSV: text now; a table grid is an **Idea**.
- **B. The Editor opens all text, including `.ics` and CSV raw.**
- **C. Calendar events only in the Calendar, never in the source editor.**

**109c — Source editor features in the base product:**

- **A. Base only.** Raw text, colors by file type, line numbers, find, undo and redo, and auto-save. Code help (autocomplete, error marks, jump-to-definition) is an **Idea** for later or a plugin (D-80).
- **B. Code help from the start.** Includes autocomplete and error marks for common languages. Large work, and it grows the Editor into an IDE.
- **C. Base now, code help through plugins first.**

**109d — Read-only, very large and unknown files:**

- **A. Safe defaults.** View-only access shows a read-only editor. Very large text files open read-only with a warning (size limit **Open** in NFR). Files Agent OS cannot read as text show the file card.
- **B. Block very large files.** No open; download only.
- **C. Open everything normally.**

**109e — What stays a Proposal for design:**

- **A. Look and layout stay Proposals.** For example: line number style, word wrap, the find bar, the file card and the Read only banner.
- **B. Decide all look details now.**

**Example:** Maya opens `pricing-site/app.py` in the source editor and edits it. She clicks `events/Dentist.ics` and the calendar form opens. A screenshot opens in the viewer. A 200 MB log file opens read-only with a warning.

**➡️ Recommendation:** A for each part, except 109c: C.

**Answer:** 109a A, 109b A, 109c C (with a note to make the code-help plugin one of the first plugins), 109d A, 109e A. See D-109.

**Why it matters:** it sets how each file type opens, where the edge sits with other areas, and how code help enters the product.

**All Round 18 questions are answered.**

#### Q-110 — Note title vs file name

**The question.** D-92 says a note's name is its file name without `.md`. It does not say how a person renames a note, or what a `# Heading` at the top does.

- **A. The note title is the file name.** The editor shows the title at the top; changing it renames the file, and links follow (D-94). A `# Heading` in the body is just a heading and does not rename the file.
- **B. The first `# Heading` is the title.** Changing it renames the file.
- **C. The title and the file name are separate.** The editor has no title field; renaming happens in the file tree.

**Example:** Maya changes the title of `Launch plan.md` to `Launch plan 2027`. The file becomes `Launch plan 2027.md`, and links still work. If she changes `# Pricing` in the body, the file name stays.

**➡️ Recommendation:** A. The name lives in one place, and links stay stable (D-94).

**Answer:** A. See D-110.

**Why it matters:** it keeps the title and the file name in one place.

#### Q-111 — Editing front matter in the Editor

**The question.** Fields sit at the top of a note as front matter (D-38). How does the rich editor show them?

- **A. Front matter stays in the note at the top and is always editable as raw `key: value` lines.** A simple fields panel can also show and change the same values (its look is a **Proposal**). No field data lives anywhere else.
- **B. Fields show only as a form above the body;** raw front matter shows only in source mode.
- **C. Fields show only in a side panel;** the front matter block is hidden in the rich editor.

**Example:** Maya opens `Call Sam.md`. Under A she sees `status: todo` and `due: 2026-12-22` at the top as text and can edit them there, or in the fields panel; both change the same lines.

**➡️ Recommendation:** A. The file stays the single source (D-13, D-38).

**Answer:** A, with fields like Notion page properties: a properties panel at the top of the note with one row per field, a value control for each field and **Add a property**. The file still holds the same values as front matter, and raw front matter stays in the source toggle. See D-111.

**Why it matters:** it sets how people see and change fields in the rich editor.

#### Q-112 — When edits save to the file

**The question.** D-19 and D-59 say files and apps sync. D-64 does not say when an edit becomes a change in the file.

- **A. Auto-save.** Agent OS saves after a short pause and when leaving the note. Ctrl+S saves at once. There is no separate draft and no Save prompt. Online edits merge live (D-105); offline edits save to the local copy and sync later (D-59). Versions follow D-58 and D-106.
- **B. Manual save only.** Edits stay unsaved until Ctrl+S; closing asks.
- **C. Drafts until the person saves;** closing asks.

**Example:** Maya types a sentence in `Launch plan.md` and switches to another note. The file is already saved. Sam sees the change live (D-105).

**➡️ Recommendation:** A. It fits real files and live collaboration.

**Answer:** A. See D-112.

**Why it matters:** it sets when an edit reaches the file and other people.

#### Q-113 — Make a new note and file name rules

**The question.** D-94 covers a clash with a name in the same folder. It does not say how a new note starts or which names are allowed.

- **A. A new note starts with a default name such as `Untitled.md` in the current folder,** with the title ready to type over. The `.md` extension is added for you. A name with characters a file system does not allow (for example `/`, `\`, `:` or `?`) is refused, and Agent OS asks for another name. A clash in the same folder follows D-94. Where a new note lands when a workspace has several folders follows the default folder rule (Q-83).
- **B. Agent OS asks for a name first, then makes the file.**
- **C. The first heading typed in the body becomes the file name.**

**Example:** Maya clicks New note and sees `Untitled.md` with the name selected. She types `Launch plan` and presses Enter. `Launch plan.md` is made in that folder.

**➡️ Recommendation:** A. It is quick, and the file name is always valid.

**Answer:** A. See D-113.

**Why it matters:** it sets how people make notes and which names files can have.

#### Q-114 — Front matter that is not valid YAML

**The question.** A person can break the front matter by hand, in Agent OS or another editor. What happens then?

- **A. The note opens and stays editable as text.** Agent OS does not rewrite it. A small warning shows on the note, and its fields are not used by tasks, views or agents until someone fixes the front matter.
- **B. Agent OS tries to fix it on its own and rewrites the block.**
- **C. The note is locked until the front matter is fixed.**

**Example:** Maya deletes the colon in `due: 2026-12-22`. The note still opens. The task no longer shows its due date. A warning explains why.

**➡️ Recommendation:** A. No text is lost, and Agent OS never guesses field values.

**Answer:** A. See D-114.

**Why it matters:** it protects text and keeps fields honest when the file is broken.

#### Q-115 — Links inside other text and code files

**The question.** D-93 says backlinks list every note that links to a note. D-91 adds that the Editor opens other text and code files.

- **A. Backlinks and link fixes cover links in notes (`.md` files) only.** A Markdown link or wiki link inside another text or code file stays plain text; backlinks do not show it, and renames do not change it.
- **B. Links in every text and code file count for backlinks and follow renames.**
- **C. Links in `.md` and `.txt` files count;** other code files do not.

**Example:** `README.md` links to `Launch plan.md`; a rename fixes it and the backlink shows. A number in `app.py` that looks like a link is never touched under A; under B it is tracked like any link.

**➡️ Recommendation:** A. It matches D-93 and avoids changing code files.

**Answer:** B. See D-115. This amends D-93: backlinks and link fixes cover every text and code file.

**Why it matters:** it sets where links are tracked across the workspace.

#### Q-116 — What quick open finds

**The question.** D-65 puts quick open in the Editor; D-74 puts one search bar over everything. Search says quick open jumps to a note by name.

- **A. Quick open finds notes and any other file the Editor can open, by file name.** Notes show first. It does not look inside files; the Search bar does that (D-74).
- **B. Quick open finds notes only;** other files open from the file tree.
- **C. Quick open also searches inside files.**

**➡️ Recommendation:** A. The owner asked why quick open was decided (Q-54, D-65) and did not see a need for it.

**Answer:** A. Remove quick open as its own feature. The Search bar (D-74) covers jump by name and content search and shows note names first. See D-117. This amends D-65 and D-91.

**Why it matters:** one way to find items, not two.

#### Q-117 — Close the Open item: cost of live collaboration

**The question.** The only remaining Open item in Editor is the cost of live collaboration.

- **A. Defer the cost to the NFR and Version 0.1 planning rounds,** with live collaboration still in the base product (D-96). Keep "the cost is Open" in the doc.
- **B. Decide limits now** (for example, a cap on people per live session).
- **C. Remove live collaboration from the base product.**

**Example:** the cost question waits with the other NFR targets (speed, size, plan limits), so answers use one set of numbers.

**➡️ Recommendation:** A. The product choice is settled; the cost needs NFR work.

**Answer:** A. See D-116.

**Why it matters:** it closes the open item with a clear home for the cost.

### Round 17 — Editor follow-ups (answered 2026-12-23)

#### Q-100 — Rename the Notes domain to Editor?

**The question.** Q-91 said the editor opens any text or code file, not only Markdown. Should the domain name say that?

- **A. Rename to Editor.** Keep **Note** for a Markdown file. The domain is where people edit any text or code file.
- **B. Keep Notes.** Say the notes editor also opens text and code files.
- **C. Rename to Editor and notes.**

**➡️ Recommendation:** A. Your Q-91 answer says the editor covers all text and code files, and the domain should match.

**Answer:** A. See D-101.

**Why it matters:** the domain name matches what the domain does.

#### Q-101 — How does a name-only wiki link work when two notes share a name in different folders?

- **A. Name while unique; path when shared.** `[[Pricing]]` works while `Pricing` is unique in the workspace. If a second note takes the same name, existing name-only links get fixed to a relative path (`[[Shared/Pricing]]`), and new links use a path. Renames and moves keep links fixed (D-94).
- **B. Look in the same folder first, then parent folders.** A path is needed only when both notes are equally near.
- **C. Always use a path.** Wiki links never use a plain name.

**Example:** Maya links `Pricing.md` in the cloud root as `[[Pricing]]`. Sam later adds `Shared/Pricing.md`. Under A, Maya's link is fixed to `[[Pricing]]` or a path that still finds her note, with no manual edit.

**➡️ Recommendation:** A. Links stay short and still follow your "links get fixed" rule.

**Answer:** C, with the path in the background and the link shown in the text and editor. See D-102.

**Why it matters:** links keep the right target even when names repeat.

#### Q-102 — What happens to a link when its target is deleted?

- **A. Keep the text; show the link as broken.** A restore from history (D-58) makes it work again.
- **B. Remove or unlink the text** that points to the deleted note.
- **C. Show broken and offer a one-click relink or remove.** The text stays until a person picks.

**➡️ Recommendation:** A. No text is lost, and broken links are easy to see.

**Answer:** A. See D-103.

**Why it matters:** it protects people's text.

#### Q-103 — Which items get live updates?

- **A. Every shared item with an editor.** Notes and other text/code files, comments, chats, boards and views (lists, tables, boards, calendars), tasks and events. One live model for all.
- **B. Notes and text/code files first.** Other items follow area by area before public launch.
- **C. Notes only.**

**➡️ Recommendation:** A. People expect boards, comments and chats to update live too, like notes.

**Answer:** A. See D-104.

**Why it matters:** it sets the reach of live collaboration.

#### Q-104 — Do live edits change D-52 (conflicts stop and wait) and D-59 (offline)?

- **A. Live online edits merge in real time; D-52 still governs offline and sync conflicts.** While people are online and editing together, changes merge without stopping. When an offline copy syncs back, or two branches merge with overlapping changes, D-52 still stops and a person picks. **This amends D-52 for live sessions only.**
- **B. D-52 always applies.** Even online, overlapping edits stop and wait, so live editing stops at the first overlap.
- **C. Latest edit wins online.** The newest change overwrites the earlier one at the same spot; D-52 stays only for offline sync.

**Example:** Maya and Sam edit `Launch plan.md` online. Maya fixes line 2 while Sam adds a paragraph at the end; both changes show at once under A. If Maya was offline and both edited line 2, sync stops and waits (D-52).

**➡️ Recommendation:** A. Real-time editing needs online edits to merge, and D-52 still protects offline work.

**Answer:** A. See D-105.

**Why it matters:** it keeps live editing and D-52 both true.

#### Q-105 — How do live edits fit Git-like history and branches (D-58)?

- **A. Live edits build one working state; named versions, branches and merges work above it.** People edit the current state live. A person, schedule or agent saves a named version when they choose. A branch is a separate copy and is not live with the main state until merged; an overlapping merge stops and waits (D-52).
- **B. Auto-save a named version when a live session ends.**
- **C. Every live edit is its own version.**

**➡️ Recommendation:** A. History stays useful and does not fill with tiny versions.

**Answer:** Out of scope for this domain. Deferred to History and Restore. See D-106.

**Why it matters:** it keeps the history question with the domain that owns history.

#### Q-106 — Who can see presence, and can a person hide it?

- **A. Presence follows access; each person can hide.** Only people who can open the item see who is there. Each person can turn presence off for all items or per item. Agents show presence like people.
- **B. Always on** for anyone with access.
- **C. Only editors see presence;** viewers are not shown.

**➡️ Recommendation:** A. It keeps presence useful and gives people control.

**Answer:** A. See D-108.

**Why it matters:** it sets who sees who, and who controls it.

#### Q-107 — How do people see and follow an agent's live edits?

- **A. Same as a person: presence and live diffs follow the agent's scope and approvals.** An agent shows as present while it works; people who can open the item see its edits live and can open a live diff. Approvals still gate actions outside scope (D-23, D-46), and changes go in the activity record (D-66).
- **B. Agent changes show only when the run ends.**
- **C. Only the person who started the run sees the agent's live edits.**

**➡️ Recommendation:** A. People can watch and stop agent work early, and it matches agent and user parity (D-98).

**Answer:** A. See D-107.

**Why it matters:** it keeps agent work visible and safe.

### Round 16 — Notes (answered 2026-12-23)

#### Q-91 — Where does Notes end and the other domains begin?

**The question.** Notes is the writing domain, but notes touch views, tasks, calendar, capture, search, images, comments and history. Which of these belong to Notes?

- **A. Notes owns the note file and how people write in it.** Notes covers the Markdown file, its name, front matter fields on it, body, links, backlinks, tags, templates, outline, split panes, quick open for notes, and the links to attachments. Other domains own the rest: Views and databases own saved views, boards and tables over notes (D-36); Tasks owns task notes and checkbox lines (D-25); Calendar owns `.ics` events (D-26); Capture owns how captured notes land in `inbox/` (D-72); Search owns the index, filters and ranking (D-74); Images owns the image viewer and image tools (D-76); Comments owns comments (D-33); History and Restore owns versions and branches (D-58); Import and Export own conversion to and from other tools (D-56, D-57).
- **B. Notes owns more.** Notes also owns saved views over notes, comments on notes, and note versions.
- **C. Notes owns less.** Notes covers only writing, links, tags and templates; attachments, backlinks and split panes move to other domains.

**Example to check:** `Launch plan.md` with `tags: [launch]` and `status: doing` is a Note. A board that groups notes by `status` is a View. A `- [ ] Book venue` line in it is a Task line (D-25). A note's history is History and Restore.

**➡️ Recommendation:** A. The boundaries stay clean, and each item has one owner.

**Answer:** A, with one change: the editor opens and edits any text or code file, not only Markdown. Markdown stays the standard note format. The owner also asked whether the domain name Notes should change to Editor. See D-91.

**Why it matters:** it sets what future rounds edit, and stops two docs from deciding the same thing.

#### Q-92 — What does "Note" mean in the glossary?

**The question.** `GLOSSARY.md` has Cloud notes, Front matter, Tag, Wiki link, Attachment and Template, but no entry for **Note** itself. It also does not say what a note's name is. The question set the pattern: a note's name is its file name. A `# heading` at the top is only text.

- **A. Add Note, and make the file name the note's name.** **Note:** a single Markdown file in a workspace folder. The note's name is its file name without `.md` (for example `Launch plan.md` is "Launch plan"). Fields sit at the top as front matter (D-38); links (D-62), tags (D-63) and attachments (D-68) live in or beside the file. A task is a note with fields. *Avoid:* doc, document.
- **B. Add Note, but the first heading in the file is the note's title.** The file name is only storage.
- **C. Do not add the term.** Keep the current glossary as it is.

**Example to check:** `Launch plan.md` shows as "Launch plan" in the file tree, links, backlinks and search. A `# Launch plan` heading in the note body is just a heading. Under B, a `# Meeting notes` heading would change the note's name while the file name stays the same.

**➡️ Recommendation:** A. Links, file tree and other editors all use the file name, so the name stays true.

**Answer:** A. See D-92.

**Why it matters:** links, backlinks, search and agents use the note's name. The docs need one meaning for it.

#### Q-93 — How do links resolve, and what counts as a backlink?

**The question.** D-62 says both link kinds work and update on rename or move. The detail is open: where a link points, how it resolves across folders, and which notes appear as backlinks.

- **A. Relative paths across the whole workspace.** A standard Markdown link is a path from the note that holds it (for example `Pricing.md` or `../Shared/Pricing.md`). A wiki link holds the note name (`[[Pricing]]`), or a relative path when two notes share a name. Links resolve across all workspace folders, cloud and connected (D-19, D-30). The backlinks panel of a note lists every note in the workspace that links to it, from any folder. A plain link to something outside the workspace is not tracked or updated.
- **B. Wiki links by name only.** Wiki links always match on the note name across the workspace. Two notes with the same name make the link ambiguous. Standard links use relative paths.
- **C. Cloud folder only.** Update links and backlinks within the cloud folder only. Connected folders count as outside.

**Example to check:** `Launch plan.md` in the cloud root links to a note in a connected folder as `../Shared/Pricing.md` or `[[Shared/Pricing]]`. The backlinks panel of `Pricing.md` shows `Launch plan` even though the files are in different folders.

**➡️ Recommendation:** A. It keeps standard links working in any editor and makes backlinks work across all workspace folders.

**Answer:** A. See D-93.

**Why it matters:** it sets how notes connect across folders, and what people see in backlinks.

#### Q-94 — What happens on rename, move, duplicate names and deleted targets?

**The question.** D-62 covers renames and moves in general. Three edge cases are open: two notes with the same name, a link whose target moves, and a link whose target is deleted.

- **A. Keep names simple; keep broken links.** Rename or move updates both link kinds in every note in the workspace (D-62). If two notes share a name, a new wiki link uses a relative path (`[[Shared/Pricing]]`), and an old name-only link shows a warning. If a target is deleted, the link text stays in the note and the link shows as broken. After a restore (D-58), the link works again.
- **B. No duplicate names in a workspace.** When a new, copied or moved note has the same name as another note in the workspace, Agent OS asks the person to rename one. Wiki links can then always use only the name.
- **C. Remove links when the target is deleted.** Agent OS removes or unlinks the text that points to a deleted note.

**Example to check:** `Launch plan.md` links to `Shared/Pricing.md` as `[[Shared/Pricing]]`. Maya deletes `Pricing.md`. The text in `Launch plan.md` stays and shows as broken. She restores the file from history; the link works again.

**➡️ Recommendation:** A. Broken links are visible and fixable, and no note is renamed behind a person's back.

**Answer:** B, but only in the same folder. Same-name notes can exist in a workspace. Links get fixed and follow renames. See D-94.

**Why it matters:** it protects people's text and keeps links safe in shared folders.

#### Q-95 — Do we defer the public-link view and the image details to their domains?

**The question.** Notes lists two open items that belong to other domains: how a public link shows a note and its comments (D-28, D-33), and the image details (viewer controls, when compression offers a copy, and which image tools agents get, D-76).

- **A. Defer both.** The public-link view goes to Permissions and sharing and to Comments and notifications. The image details go to Images, which owns D-76. Notes keeps its open question only as a link to those domains.
- **B. Decide basic rules now.** A public link shows the note body and its images, hides front matter fields, and shows comments only when the link allows comment (D-28, D-33). Image details still go to Images.

**Example to check:** under A, the exact look of a public link to `Launch plan.md` is settled when we map Permissions and sharing and Comments. Nothing in Notes waits on it.

**➡️ Recommendation:** A. Each item is decided once, in the domain that owns it.

**Answer:** A. See D-95.

**Why it matters:** it keeps sharing and image rules in one place.

#### Q-96 — Does live collaboration stay a Later Idea?

**The question.** Notes has an Idea and Open area for real-time editing: presence, cursors, live views, live agent diffs. It also lists questions: build it at all, when, which items, how it fits D-52, D-59 and D-58, who sees presence, how to follow an agent's live edits. D-81 marks Live collaboration as Later. D-90 folded it into Notes as an Idea.

- **A. Keep it as a Later Idea, open for later.** The base product has no real-time editing, cursors, presence or live views. After the base product, we revisit whether to build it. Until then the decided base stands: sharing through workspaces and shares (D-14, D-22, D-27, D-28); overlapping changes stop and wait (D-52); apps work offline (D-59); history is Git-like (D-58). Any later real-time design must fit these, or change them by a new decision. D-81 stays as written.
- **B. Build real-time editing in the base product.** This changes D-81: Live collaboration moves from Later to Core, and its open questions get decided now.
- **C. Drop live collaboration.** Remove the Idea; Agent OS will not build it. This also changes D-81.

**Example to check:** under A, Maya and Sam edit `Launch plan.md` today. Changes sync. If their edits overlap, Agent OS stops and a person picks a version (D-52). They do not see each other's cursors. Live editing waits.

**➡️ Recommendation:** A. It keeps the base product simpler and leaves the option open.

**Answer:** B. See D-96. This amends D-81: Live collaboration moves from Later to Core. The details are asked in the next round.

**Why it matters:** it closes the live collaboration questions for now, and keeps D-52 and D-59 safe.

#### Q-97 — How do templates work in detail?

**The question.** D-69 says templates are plain files, with a template folder or any file picked as a template. Notes lists these as Proposals: template placeholders, how a template is picked (menu, command or button), and whether agents can use templates through tools.

- **A. Menu or command; simple placeholders; agents use files.** A person picks a template from a note menu or a command; a button can be added. Placeholders are simple text like `{{title}}`, `{{date}}` and `{{time}}`, filled when the note is made. Unknown placeholders stay as written. Agents use templates as plain files with their normal file tools inside their scope (D-23, D-45). No special template tool from the start. Changes go in the activity record (D-66).
- **B. Same picker and placeholders, but agents get a dedicated template tool from the start.** Agents call a `template` tool to make a note from a chosen template.
- **C. No placeholders.** Agent OS copies the template file as-is. Picker and agent tools stay Proposals.

**Example to check:** Maya picks `templates/meeting.md`. `{{title}}` becomes `Sync`, `{{date}}` becomes `2026-12-23`, and `{{owner}}` stays as written. Her notes agent does the same into `Meetings/Sync.md` using its file tools, and the change shows in the activity record.

**➡️ Recommendation:** A. Templates stay plain files, people get just enough help, and agents need no extra tool.

**Answer:** B, with a note: the template tool is part of the whole MCP and tool design. Agent and user parity is a hard requirement for the repo. See D-97 and D-98.

**Why it matters:** it settles how templates feel and how agents use them.

#### Q-98 — Where do pasted images and attachments go by default?

**The question.** D-68 says attachments are copied into the workspace folder (for example `attachments/` or beside the note) and linked with a standard Markdown link. The exact place is still open.

- **A. One `attachments/` folder at the top of the workspace folder that holds the note.** For a note in the cloud folder, it sits at the cloud folder's root (or at the root of its connected folder). The link is relative from the note (for example `attachments/launch-plan-1.png` or `../attachments/launch-plan-1.png`). A person can pick another folder in settings.
- **B. Beside the note.** Each folder has its own `attachments/` folder next to the notes (link `attachments/launch-plan-1.png`).
- **C. Ask each time.** Agent OS asks where to save on every insert and remembers the choice per workspace.

**Example to check:** under A, Maya pastes a screenshot into `Launch plan.md` at the cloud root. Agent OS saves `attachments/launch-plan-1.png` and writes `![Screenshot](attachments/launch-plan-1.png)`. If the note sits in `Projects/`, the link is `../attachments/launch-plan-1.png`.

**➡️ Recommendation:** A. One place keeps folders clean, and moving a note keeps the relative link safe.

**Answer:** A, plus a standard folder can be set, or the option to save beside the note. See D-99.

**Why it matters:** it sets where files land, which people see in their folders and in other editors.

#### Q-99 — Do the remaining UI details stay as Proposals for design?

**The question.** Notes lists these as Proposals with no owner choice yet: where the backlinks panel sits and how it looks; split pane layouts and how they are saved with layouts (D-55); how the rich editor handles tables, code blocks and images (D-64).

- **A. Keep them as Proposals for design.** The UI design stage settles them. No owner choice now.
- **B. Decide them now.** Ask me about these three items in the next round.

**Example to check:** under A, the Notes doc keeps these in "What is proposed" and they do not block the domain.

**➡️ Recommendation:** A. They are visual and layout details, not product direction.

**Answer:** A. See D-100.

**Why it matters:** it tells us which items are truly open and which wait for design.

### Round 15 — Workspace and folders (asked 2026-12-23, answered 2026-12-24)

Asked first on 2026-12-23 and set aside while the Editor domain was grilled. Re-issued with the same Q numbers on 2026-12-24; Q-84 adds D-105 for online live edits.

#### Q-82 — Boundary of this domain

**The question.** Confirm the boundary. Workspace and folders owns the workspace container, the cloud folder, local folders, the two-layer file rule (D-13), the folder tree, the default folder, sync, offline copies, conflicts and where files live. It does not own note editing and links (Editor), versions and branches (History and Restore), export (Export), role rules and subfolder permission detail (Permissions and sharing), plan limits and usage numbers (Billing and Usage), or the workspace home UI (App shell).

**Recommendation:** Yes. Keep this boundary. The Files and sync merge (D-90) puts sync, offline and conflicts here.

**Answer:** Yes, 2026-12-24. See D-118.

#### Q-83 — Where new notes and events go

**The question.** A workspace has a cloud folder plus optional local folders (D-30). Where does a new note or event land when there is more than one folder?

- **A. Default folder.** Each workspace has a default folder set in settings, and each person can pick their own default folder for new notes and events. It starts at the cloud folder root. "New note here" in a folder overrides it for that action. Capture always goes to `inbox/` (D-72). Task notes follow the rule chosen in the Tasks domain.
- **B. Always the cloud folder root.**
- **C. The last folder the person used.**

**Example to check (A):** Maya sets `notes/` as her default. Sam keeps the cloud root. Maya creates a note with `New note` and it goes to `notes/`. She runs `New note here` in `notes/launch/` and it goes there. Quick capture still writes `inbox/2026-12-23-recipe.md`.

**Recommendation:** Yes to A.

**Answer:** A, plus a note can be created directly into whichever place a person wants to make it in at that moment. See D-119 and D-125.

#### Q-84 — Changes that do not overlap

**The question.** D-52 says an overlapping change stops and waits for a person. D-105 says online live edits merge in real time. What happens when two offline or sync changes touch the same file but different lines?

- **A. Non-overlapping text changes merge on their own.** Overlapping changes stop and wait for a person. A conflicting binary file (image, recording) stops and waits.
- **B. Any change to the same file stops and waits.** This would tighten D-52.
- **C. Text changes merge on their own; a binary conflict keeps the newer file.** This would weaken D-52.

**Example to check (A):** You add a section at the end of `Launch plan.md` while an agent edits the title. Both changes stay. You and the agent both edit the price line: sync stops, and a person picks a version.

**Recommendation:** Yes to A.

**Answer:** A, 2026-12-24. See D-120.

#### Q-85 — Last owner leaves, archive and delete

**The question.** What happens when the last owner leaves, or a workspace is archived or deleted?

- **A.** A workspace always keeps at least one owner. Ownership transfer is a guided action. An owner can archive a workspace (read-only, can restore it) or delete it by typing the workspace name. Delete removes the cloud folder, app data (views, chats, comments, roles, activity record) and file history. Local folders stay on their own drive; Agent OS only disconnects them.
- **B.** An owner can delete with one click and no typed check.
- **C.** An owner can archive but never delete.

**Example to check (A):** Maya transfers ownership to Sam, then leaves and loses access. When the team deletes `Work`, the cloud notes and the activity record are gone; the local GitHub repo `pricing-site` stays on GitHub.

**Recommendation:** Yes to A.

**Answer:** A, 2026-12-24. See D-121.

#### Q-86 — Sync mechanics and Git repos

**The question.** The doc lists sync rate, conflict order across three copies, and Git branches and pushes as **Open**.

- **A.** Defer the mechanics to Stage 2 (architecture research). Keep the user-facing rules as decided: D-52 for conflicts and D-59 for offline. The D-52 rule applies to a local Git repo too, and Agent OS never force-pushes.
- **B.** Decide the mechanics now.
- **C.** Do not allow Git repos as local folders.

**Recommendation:** Yes to A. It is technical, and the behavior is already fixed.

**Answer:** A, 2026-12-24. See D-122.

#### Q-87 — Subfolders inherit access and scope

**The question.** Does a share or agent scope on a folder cover its subfolders?

- **A.** Yes. A share or scope on `notes/launch` covers `notes/launch/` and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise (D-37). The full rules belong to the Permissions and sharing domain.
- **B.** No. Each folder is separate.
- **C.** Decide the full inheritance rules now.

**Example to check (A):** Maya shares `notes/launch` with a contractor. The contractor can open `notes/launch/pricing/plan.md`, but not `notes/archive/old.md`. A field rule "no edit on `budget`" still applies inside `notes/launch`.

**Recommendation:** Yes to A. The detail belongs to the Permissions and sharing round.

**Answer:** A, 2026-12-24. See D-123.

#### Q-88 — Limits and retention

**The question.** The doc lists folder count, file size, storage limits and history version retention as **Open**.

- **A.** Plan limits (folder count, file size, storage) belong to the NFR-07 and Billing rounds (Q-68). History version retention belongs to the NFR-03 retention round. No fixed numbers until then.
- **B.** Settle the numbers now.
- **C.** Set no limits.

**Recommendation:** Yes to A. D-61 sets the kinds of limits, not the numbers.

**Answer:** A, 2026-12-24. See D-124.

#### Q-89 — Glossary terms

**The question.** Every domain doc uses "cloud folder" and "connected folder", but [GLOSSARY.md](../GLOSSARY.md) only has **Cloud notes**. Add **Cloud folder** (the folder in Agent OS cloud storage that every workspace has) and **Connected folder** (a folder from an outside drive, repo or computer that a workspace connects and syncs), and add **Default folder** if Q-83 says yes. Keep implementation detail out.

**Recommendation:** Yes. I will add the terms when I apply your answers.

**Answer:** Yes, and rename connected folder to local folder, 2026-12-24. See D-125.

#### Q-90 — Success statements

**The question.** Stage 1 asks for a **What success looks like** statement for each feature and behaviour. Workflows have "What good looks like", but the features in "What it is" do not. Add a short "What success looks like" block to each domain doc, with one line per feature and behaviour (for example cloud folder, local folder, file layer, sync and offline, conflict, folder scope). Fill gaps as each domain is settled.

**Example to check:** cloud folder success: "A person creates a note in the browser and sees the same Markdown file in the desktop folder and in VS Code."

**Recommendation:** Yes. I will add it to Workspace and folders with the answers.

**Answer:** Deferred on 2026-12-24. Stays **Open** in the Next rounds list.

### Round 14 — project-level grill round (answered 2026-12-22)

#### Q-75 — Who is the first paid customer?

**The question.** D-18 says the main users are people who work with agents (writers, researchers, students, founders, developers), and also teams and companies. D-48 and D-61 set personal and team plans. Who should the paid hosted service aim for first?

- **A. Individuals first.** Solo people on personal plans are the first paid target. Team plans arrive after the base product works well for one person. Sharing and teams stay in the base product, but team buying is not the first aim.
- **B. Teams first.** Small teams and companies are the first paid target. Team controls, roles and shared workspaces lead.
- **C. Both together.** Personal and team plans launch side by side with equal weight.

**Example to check:** under A, the first sign-up and pricing page leads with "your personal workspace with agents"; team plans come into focus once teams can join and pay.

**➡️ Recommendation:** A. It fits D-02 (a personal workspace with an ADE side) and D-14 (a workspace can start with one person).

**Answer:** A. See D-83.

**Why it matters:** it sets which plan and which audience lead the paid offer.

#### Q-76 — Who can use the hosted service before public launch?

**The question.** D-79 says Core items ship before public launch, and Version 0.1 is the smallest working slice. It does not say who can sign up while the milestones are under way.

- **A. Invited testers from Version 0.1.** A small group of invited testers uses the hosted service while milestones are built. Public sign-up opens at public launch. Anyone can self-host the open code whenever they want.
- **B. Open early access from Version 0.1.** Anyone can sign up as soon as Version 0.1 works. Later milestones ship in public. "Public launch" marks when the base product is complete.
- **C. Inside the project only until launch.** No outside users on the hosted service before public launch.

**Example to check:** under A, the owner invites a small group of testers at Version 0.1. The sign-up page opens to everyone at public launch.

**➡️ Recommendation:** A. It gives real feedback early without promising a finished product.

**Answer:** A. See D-84.

**Why it matters:** it sets who can sign up while the milestones are built, and what "public launch" means.

#### Q-77 — Which languages at launch?

**The question.** People's own notes and content can be in any language. The question is the app's own text (buttons, menus, messages) and docs.

- **A. English only at launch.** Translations come after public launch.
- **B. English plus one or two languages at launch** (for example English and Dutch).
- **C. Many languages at launch**, with a translation system built from the start.

**Example to check:** under A, a person in Japan uses the app in English with Japanese notes. The menus are English.

**➡️ Recommendation:** A. It keeps the base small and lets the builder focus on the product.

**Answer:** A. See D-85.

**Why it matters:** it sets the language of every screen, message and doc at launch.

#### Q-78 — What accessibility bar must the base product meet?

**The question.** [Non-functional requirements](Master%20PRD.md#non-functional-requirements) leaves the target **Open**. WCAG is the common accessibility standard for apps; level AA is the middle level that most public rules use; AAA is the highest.

- **A. WCAG 2.2 level AA.** Every core task works by keyboard and with a screen reader. Text contrast and size meet AA in light and dark themes. Motion can be reduced. Focus is always visible.
- **B. Basic.** Keyboard use and good contrast, with a formal WCAG level set later.
- **C. WCAG 2.2 level AAA**, the highest level. Most strict and costly.

**Example to check:** under A, a person completes "write a note, add a task, ask an agent" with only the keyboard, and a screen reader reads each screen.

**➡️ Recommendation:** A. It is the usual legal and practical bar, and it can be checked.

**Answer:** A. See D-86.

**Why it matters:** it sets the accessibility bar for every screen and check.

#### Q-79 — Which systems must work at public launch?

**The question.** D-54 gives desktop and mobile full parity with the web app, plus platform extras. D-05 says web first, then desktop and mobile. The exact systems are not set.

- **A. All main systems.** Web on recent Chrome, Edge, Firefox and Safari; desktop on Windows, macOS and Linux; phones on iOS and Android.
- **B. Web and desktop first.** Web and desktop (Windows, macOS, Linux) at launch; phones right after.
- **C. Common systems first.** Web plus desktop on Windows and macOS, and phones on iOS and Android; Linux desktop later.

**Example to check:** under A, a Linux desktop user and an iPhone user both get the full app at launch.

**➡️ Recommendation:** A. It matches D-54 and leaves no common system out.

**Answer:** A. See D-87.

**Why it matters:** it sets which computers, phones and browsers the base product must support.

#### Q-80 — Is self-hosting officially supported at public launch?

**The question.** D-16 and D-48 make self-hosting free under AGPL 3.0. The code is open. An official install path and docs are not yet promised.

- **A. Yes, first-class at launch.** Official install docs and a short install path (for example a container or one command). Same full app, no paid gate. Hosted and self-host both supported.
- **B. Best effort at launch.** The code is open from the start. An official install guide comes after launch.
- **C. Self-host first.** Official install path first; hosted service after.

**Example to check:** under A, a person installs Agent OS on a home server from the docs, gets the full app and pays nothing.

**➡️ Recommendation:** A. D-48 promises free self-hosting; an official path makes that real.

**Answer:** A. See D-88.

**Why it matters:** it sets whether self-hosters get an official install path at launch.

#### Q-81 — What is the privacy promise on data collection and training?

**The question.** [Non-functional requirements](Master%20PRD.md#non-functional-requirements) leaves this **Open**: whether Agent OS collects usage or error data, and how people turn it off. D-22 and D-59 keep content private and local-first.

- **A. Strict promise.** Agent OS never trains models on people's content, and never sells data. A self-hosted install sends nothing to Agent OS's hosted service. The hosted service collects usage and error data only if a person turns it on (off by default).
- **B. Opt-out usage data.** Never train on content or sell data. The hosted service collects anonymous usage data by default; people can turn it off. Self-host sends only error reports by default.
- **C. No usage data at all.** No usage or error data is collected; people report problems by hand.

**Example to check:** under A, a self-hosted install makes no call to Agent OS; a hosted workspace sends a crash report only after a person clicks Allow.

**➡️ Recommendation:** A. It fits private by default (D-22) and the open-source, self-host stance (D-16, D-48).

**Answer:** A. See D-89.

**Why it matters:** it sets the trust promise for people's data and what the hosted service may collect.

### Round 13 — grill round (answered 2026-12-22)

#### Q-72 — What is the Version 0.1 slice?

**The question.** Core has 30 rows (D-81). Version 0.1 is the smallest working slice of the base product (D-79). It should prove the product promise (D-01, D-02): notes, workspace tools and agents in one place, on real files. Three choices:

- **A. Notes and agent core.** Web only, one person. Sign-in and guided start; one workspace with a cloud folder of real files; Markdown notes with file tree, links, backlinks, quick open, tags and templates; quick checkbox tasks; search; one personal built-in agent chat that edits files with approvals. No task board, calendar view or saved views yet.
- **B. Personal day.** Everything in A, plus task notes with a board/list, `.ics` calendar events with a calendar view, and saved views over notes, tasks and calendar. Still web only and one person. Proves all three tool families (D-01) and the normal-day story.
- **C. Personal day plus sharing.** Everything in B, plus shared workspaces, invites, roles, public links and comments in Version 0.1. Larger, and the roles session (Q-50) must come first.

Under B, these stay in Core and come in later milestones before public launch (D-79): connected folders beyond the cloud folder; desktop, mobile and helper apps; local agents; offline copies; conflicts; Git-like history; export; workflows, schedules, triggers, plugins, connections and outside agents; the other two chat depths; deep customisation; capture; guided importers; full field types and full databases; sharing, roles, public links, comments and notifications; meetings, forms, canvas, marketplace, billing, public API, security details and image editing.

**➡️ Recommendation:** B. Small enough to build first and complete enough for a real work day.

**Answer:** Deferred. The owner wants to check each domain doc first and have a full picture of the app before deciding what Version 0.1 is. No decision yet.

**Why it matters:** it sets the first working slice and the first things people can do.

#### Q-73 — Which agent do people use in Version 0.1?

**The question.** D-34 says Agent OS supports outside agent tools and its own agent. D-15 says personal agents are built first. D-18 says connecting an agent and a model must be simple enough for a non-engineer. D-60 sets three chat depths. D-35 says agents run in the cloud or on a computer.

- **A. Built-in cloud agent, middle chat depth.** A person connects a model from a short built-in list (for example OpenAI, Anthropic, Google or OpenRouter) with a key or provider login. Start from a ready-made helper (for example the notes helper, D-49). The chat shows the plan, each tool action, file diffs, command output and approvals. Runs start from the person only. The personal agent acts inside its limits, asks outside them, and basic actions go in the activity record (D-23, D-46, D-66). Outside agents, local agents, schedules, triggers, simple chat and full IDE chat come later.
- **B. Built-in cloud agent, simple chat.** Same model setup, but the chat shows messages, tool actions and approvals; files change and you open them to see the result. Smaller, but less ADE depth in the first version.
- **C. Outside agent tools first.** Connect Claude Code, Codex CLI, Gemini CLI or similar with their own login and run them on the workspace folder. Strong for developers, but more setup for non-engineers and a larger runtime bridge; the built-in agent comes later.

**➡️ Recommendation:** A. It proves the ADE side (D-03) and still works for a non-engineer.

**Answer:** A, plus external agent connections, for example Claude Code running on a person's desktop. See D-82.

**Why it matters:** it sets how people use agents in the first working version.

#### Q-74 — Build order after Version 0.1

**The question.** Every Core row must ship before public launch (D-79, D-81). The proposed order was:

1. **Version 0.1 — Personal core (web, one person).** Account and sign-in; guided start; one workspace with a cloud folder of real files; app shell and workspace home; Notes; Tasks; Calendar; saved views; search; the agent chat from Q-73, approvals and a basic activity record.
2. **0.2 — Sharing, teams and export.** Shared workspaces, invites, roles and custom roles (after Q-50), public links, comments; notifications in the app and by email; workspace agents; activity record visibility and retention; one-click export of everything as open files.
3. **0.3 — Sync, desktop and history.** Connected folders (cloud drives, GitHub, local folders); desktop app with the helper app (desktop and command-line faces); local agents; offline copies on web and desktop; conflict screens; Git-like file history, branches and restore; outside calendars (`.ics` links and two-way sync) and reminders.
4. **0.4 — Agents and automation.** Outside agent tools; the other two chat depths; schedules and triggers; workflow builder; plugin directory; connections through open standards (MCP and open APIs); webhooks. Search extends to chats and the activity record.
5. **0.5 — Knowledge extras and customisation.** Capture all three ways; guided importers for major tools; full field types and full databases; image edits and generation; Meetings; Forms; deep customisation (themes, colours, fonts, icons, shortcuts, layout editor, custom CSS); search covers everything.
6. **0.6 — Apps and launch readiness.** Mobile apps with full parity (capture, push notifications, reading, comments, approvals, chat with cloud agents); full desktop parity; push and desktop notification channels; Canvas; Marketplace; Billing and Usage (after Q-68); security and privacy details; public API, access keys and plugin developer kit; final checks, then public launch.

Later rows wait until after launch: Live collaboration, Publishing, Admin and Security, Analytics, Backups and Transfers.

- **A. Accept this order.**
- **B. Change this order.** The owner moves milestones or items.

**➡️ Recommendation:** A. Every Core row appears once before launch.

**Answer:** Deferred. The owner will decide the build order after rechecking all domains. No decision yet.

**Why it matters:** it sets the order of milestones from the first working version to public launch.

### Round 12 — grill round (answered 2026-12-22)

#### Q-69 — What does "from the start" mean?

**The question.** Many decisions say an item comes "from the start": full field types (D-39), all four notification channels (D-43), deep customisation (D-55), guided importers (D-56), core note features (D-65), a separate workflow builder (D-67) and all three capture ways (D-72). D-54 says desktop and mobile have full parity with the web app, while D-05 says web comes first. Stage 1 of the process asks for "the smallest first working version". These cannot all be literally in Version 0.1 without a very large first release.

- **A. Base product, built in milestones.** "From the start" means the item belongs to the agreed base product, not a later optional extra. Version 0.1 is the smallest working slice. Every such item gets a place in the build order and ships before public launch. Decisions stay as written.
- **B. Literally in Version 0.1.** Every decided "from the start" item, plus full desktop and mobile parity and full offline use on every app, ships in Version 0.1. The first version is large and slow to arrive.
- **C. Complete each area at its first release.** "From the start" means from the first version of that area. For example, all four channels arrive when notifications ship; full parity arrives when desktop and mobile ship. Version 0.1 can start with a few areas and grow area by area.

**Example to check:** under A, "paste a screenshot and compress it" (D-76) and "two reminders on one event" (D-75) are base items with named milestones before launch, but not necessarily in Version 0.1. Under B, both must be in Version 0.1.

**➡️ Recommendation:** A. It keeps the decisions and still lets a small first version reach people early.

**Answer:** A. See D-79.

**Why it matters:** it sets how to read every "from the start" decision in the plan and build order.

#### Q-70 — Are Extensions and Plugins one kind of add-on or two?

**The question.** The glossary defines a plugin as a small add-on that teaches Agent OS to talk to an agent, model or tool. The Domain Map had a second row, Extensions: "code add-ons that extend the app. Scope is open." Old research describes extensions as code add-ons like VS Code or Raycast extensions. The plugin decisions (D-44, D-50) already set one open directory, Community and Official labels, safety notes and review. Scenario: a developer writes code that adds a command and a side panel to Agent OS. Which is it?

- **A. One thing: fold Extensions into Plugins.** A plugin can connect a tool, add agent tools, or add code and UI pieces. One directory, one set of labels, permissions and review rules (D-44, D-50). Remove the Extensions row.
- **B. Two things.** Plugins connect outside tools, agents and models. Extensions are code add-ons that change app screens and behaviour. Each gets its own directory, permission and review rules.
- **C. Plugins only, with no app-changing add-ons.** Add-ons may not change app screens or behaviour. Customisation stays themes, layout and custom CSS (D-55).

**➡️ Recommendation:** A. One trust label and one permission model to explain, build and review.

**Answer:** A. See D-80.

**Why it matters:** it sets whether Agent OS has one add-on system or two.

#### Q-71 — Domain triage: core, later, outside tool or drop?

**The question.** Stage 1 asks to mark every Domain Map row as core (part of the base product, built before public launch), later (planned after the base), outside tool (Agent OS does not build it; people use another tool and connect it) or drop (not in Agent OS). Core does not mean Version 0.1; the first version is picked from the core rows later.

- **A. Accept the recommended table as written.** Core: all mapped domains except Live collaboration, with Developer access split (webhooks and the CLI helper core; public API, access keys and developer kit later), plus App shell, Search, Images, Meetings, Forms, Import and Migration, Export, History and Restore and Billing and Usage. Later: Live collaboration, Marketplace, Publishing, Canvas, Admin and Security, Analytics, Backups and Transfers. Outside tools: Browser, Instances, Support and Feedback. Drop as its own row: Storage, folded into Files and Sync and Billing and Usage. Extensions follows Q-70.
- **B. Accept the table with changes.** The owner moves rows between core, later, outside tool and drop.
- **C. Give a different triage.** The owner lists a different set.

**➡️ Recommendation:** A, with the table in the grill round.

**Answer:** B, with two changes: Canvas and Marketplace are core, not later. See D-81.

**Why it matters:** it sets what Agent OS builds as the base product and what it leaves to outside tools.

### Round 11 (answered 2026-12-22)

#### Q-63 — How should search work?

**The question.** People need to find notes, tasks, events, views, comments and chats. Should search cover everything, and where does it run?

- **A. One search across everything.** Search notes, files, tasks, events, database rows, comments, chats and the activity record from one bar. A local index keeps results fast and works offline (D-59). Results respect permissions: you see only what you can open. Filters: folder, tag, kind, date.
- **B. Notes and files only at first.** Search files and notes; app data comes later.
- **C. Outside search plugin only.** Agent OS does not build search; a plugin brings a search engine.

**Example to check (choice A).** You type "pricing". Results show `Pricing.md`, the task "Update pricing page", Sam's comment on `Pricing`, and the event "Pricing review". Sam's private chat does not appear because you cannot open it.

**➡️ Recommendation:** A. Finding things is core to a workspace, and a local index works offline.

**Answer:** A. See D-74.

**Why it matters:** it sets what search covers, where the index lives and how permissions filter results.

#### Q-64 — How should calendar reminders work?

**The question.** Events are `.ics` files with time, repeat rule and reminder (D-26). How should reminders reach people?

- **A. Reminders in the `.ics` file, sent through Agent OS.** Each event can have one or more reminders (for example 10 minutes before and 1 day before). When a reminder is due, Agent OS sends it through the person's notification channels (D-43). A workspace can set a default reminder for new events.
- **B. One fixed reminder.** Every event reminds 15 minutes before; no per-event change.
- **C. Only outside calendars remind.** Agent OS shows the event but sends no reminders.

**Example to check (choice A).** You add "Dentist, 3pm" with reminders at 1 day before and 1 hour before. Agent OS notifies you in the app and on your phone at both times. In Apple Calendar, the reminders open as normal alerts.

**➡️ Recommendation:** A. It keeps reminders in the event file and works in outside calendars too.

**Answer:** A. See D-75.

**Why it matters:** it sets where reminders live and how they are delivered.

#### Q-65 — What should Images do?

**The question.** People paste images into notes (Q-57) and agents make screenshots or generated pictures. What image tools should Agent OS have?

- **A. View, attach and basic edits; generation through agents.** Show images in notes and a viewer (zoom, full screen); resize, crop and compress on insert; agents and plugins can generate or edit images, with results saved as files in the workspace.
- **B. Full image studio built in.** A built-in editor with layers, filters and an image generator panel.
- **C. Attachments only.** Show images; no resize, crop or generation help.

**Example to check (choice A).** You paste a 4 MB screenshot into a note. Agent OS keeps the file in `attachments/` and offers "compress" (D-68). Later a design agent generates a banner and saves `attachments/launch-banner.png` next to the note.

**➡️ Recommendation:** A. It covers normal note use and lets agents or plugins do the specialist work.

**Answer:** A. See D-76.

**Why it matters:** it sets how far built-in image tools go.

#### Q-66 — What should Meetings do?

**The question.** Meetings means recording calls, transcripts and notes (old map). Should Agent OS record and transcribe meetings?

- **A. Transcript to notes through an agent.** Bring a meeting transcript or recording from an outside call tool (through a connection or plugin); an agent turns it into notes, tasks and decisions in the workspace, with a summary. Agent OS does not join calls itself.
- **B. Built-in meeting recorder.** Agent OS joins or records calls, transcribes speech and writes notes, all in the app.
- **C. No meetings feature.** People paste notes by hand; remove Meetings from the map.

**Example to check (choice A).** After a call, Maya drops the transcript file into `meetings/` and asks the notes helper to write `meetings/2026-12-21-weekly.md` with summary, decisions and three tasks.

**➡️ Recommendation:** A. It fits the shared workspace and agents without building call recording at the same time.

**Answer:** A. See D-77.

**Why it matters:** it sets whether Agent OS records calls or works from outside transcripts.

#### Q-67 — Should Agent OS build forms?

**The question.** Forms means a form that collects answers into a database or view. Old map idea. Should Agent OS have forms?

- **A. Forms from a database, shared by link.** Pick a full database or view, choose fields and share a form link (like a public link, D-28). Answers become rows (notes or app data, D-40). Good for intake, surveys and requests.
- **B. Outside forms only.** People use an outside form tool and connect answers through a plugin or connection.
- **C. Not planned.** Remove Forms from the domain map.

**Example to check (choice A).** Maya makes a "Request" form from the `Requests` database with fields name, type and details. She shares the link. Sam fills it in; a new row appears in `Requests`.

**➡️ Recommendation:** A. It reuses databases, views and public links, so it is not a large new system.

**Answer:** A. See D-78.

**Why it matters:** it sets whether forms are in Agent OS or come through outside tools.

#### Q-68 — How do payments and usage work on the hosted service?

**The question.** Hosted plans differ by limits (D-61). People pay for cloud storage, cloud agent time and team features. How should billing work?

- **A. Card payments and a usage page.** Pay online with a card (through a payment provider); monthly or yearly; a usage page shows storage, cloud agent time and members against plan limits; bring your own model keys has no extra model charge; self-hosting stays free (D-48).
- **B. Invoices and contact sales.** No online checkout; people contact support or sales to pay.
- **C. No billing yet.** Hosted service is free while early; add billing later.

**Example to check (choice A).** Maya opens Settings → Plan. She sees storage at 2 GB of 5 GB and cloud agent time at 3 of 10 hours this month. She upgrades to a personal plan with a card and the limits change at once.

**➡️ Recommendation:** A. People can start free, see what they use and upgrade without a sales call.

**Answer:** Deferred. The owner is unsure and will plan the product first. No decision yet.

**Why it matters:** it sets how people pay and how usage is shown.

### Round 10 (answered 2026-12-21)

#### Q-57 — How should attachments and images be kept?

**The question.** Notes can hold images and files (for example a screenshot or a PDF). Notes are real files (D-13). How should an attachment live?

- **A. Copy into the workspace folder.** Agent OS copies the file into the workspace folder (for example `attachments/` or beside the note) and links it with a standard Markdown link like `![Car](car.jpg)`. Any editor shows it, and moving the workspace keeps it.
- **B. Link to the outside file or web address only.** No copy. Saves space, but the link breaks if the outside file moves or goes away.
- **C. Store in Agent OS data.** Easy previews and image tools, but attachments leave the file layer.

**Example to check (choice A).** You paste a screenshot into `Launch plan.md`. Agent OS saves `attachments/launch-plan-1.png` and writes `![Screenshot](attachments/launch-plan-1.png)`. Opening the folder in VS Code shows the image.

**➡️ Recommendation:** A. It keeps notes portable and works in any editor.

**Answer:** A. See D-68.

**Why it matters:** it sets where attachments live and whether links stay safe.

#### Q-58 — Where do note templates and daily notes live?

**The question.** The core note set includes note templates and daily notes (D-65). How should they be stored?

- **A. Plain files in workspace folders.** Templates are notes in a `templates/` folder; daily notes go to a `daily/` folder (or a folder chosen in settings). Placeholders like `{{date}}` and `{{title}}` fill in on use. Any editor can change them.
- **B. Managed in Agent OS data.** Templates and daily note settings live in the app, with a form to edit them. Easy for non-engineers; not plain files.
- **C. Through plugins only.** The core has a simple "new daily note" button; templates and daily note rules come from plugins.

**Example to check (choice A).** `templates/meeting.md` has `date: {{date}}` and `tags: [meeting]` at the top. You press "Today" and get `daily/2026-12-21.md`; you pick the meeting template and get a new note with today's date filled in.

**➡️ Recommendation:** A. Templates and daily notes stay editable in any editor and work with agents.

**Answer:** People can set a template folder or select a file when they want to use a template, and use it whenever. Daily notes are not a built-in feature; the owner creates them with Agent OS features. See D-69.

**Why it matters:** it sets where templates and daily notes live and how people change them.

#### Q-59 — Who can see the activity record, and how long is it kept?

**The question.** Each workspace keeps a full activity record (D-66). Who can see it, and how long should it stay?

- **A. A permission, with plan-based retention.** A "view activity" permission lets people see the record; owners and admins have it by default, and custom roles can add it. Each workspace picks how long to keep the record (for example 30 days on the free plan, longer on paid plans). The record can be exported.
- **B. Owners and admins only, fixed retention.** Only owners and admins see it; retention is fixed by plan and cannot be changed.
- **C. Everyone in the workspace, kept forever.** All members see the record; nothing is deleted.

**Example to check (choice A).** Maya opens `Pricing` → Activity and sees "Claude Code changed the price line (approved by Maya, 10:12)". Sam has a custom role with "view activity" and sees the same record. The workspace keeps records for 90 days.

**➡️ Recommendation:** A. It gives control over who sees the record and how long it stays, without a new role system.

**Answer:** Custom set per workspace: each workspace sets who can see the record and how long it is kept. See D-70.

**Why it matters:** it sets who can read the record and how long it is kept.

#### Q-60 — What can a workflow do at the start?

**The question.** Agent OS has a separate workflow builder from the start, alongside agents (D-67). What steps and actions should it have at the start?

- **A. Agent steps plus simple workspace actions.** Steps can start an agent (with its scope and approvals), create or edit a note, add a comment, send a notification, wait or delay, and branch on a condition. Outside tools connect through plugins and webhooks.
- **B. Only start agents.** A workflow is a visual map of triggers that start agents; everything else happens inside the agent chat.
- **C. Full outside action library.** Hundreds of outside connectors and code steps from the start, like n8n.

**Example to check (choice A).** Every Monday at 8 → start the notes helper on `notes/` → wait for the run → if it changed files, send a notification to Maya; if not, add a comment on `Weekly plan.md`.

**➡️ Recommendation:** A. It covers common automations without building a large connector library at the same time.

**Answer:** A. See D-71.

**Why it matters:** it sets how much the workflow builder can do at the start.

#### Q-61 — What should Capture include first?

**The question.** Capture is fast entry into notes from outside the app. The owner named it as a core part of the knowledge side (D-01), and mobile adds quick capture (D-54). What comes first?

- **A. Quick capture everywhere.** A quick capture box from desktop, mobile, a browser right-click or share sheet, and a global shortcut. Text, a link or an image lands in an `inbox/` folder as a note with a `captured` date.
- **B. A full web clipper first.** A browser extension that saves a whole page or a selection as Markdown, with templates and tags.
- **C. Voice and scan first.** Record voice notes and scan paper documents, with text turned into notes.

**Example to check (choice A).** On her phone, Maya shares a link to a recipe; Agent OS saves `inbox/2026-12-21-recipe.md` with the link and a `captured: 2026-12-21` field. Later she opens it on her laptop and moves it into a project folder.

**➡️ Recommendation:** A. It covers the common case on every device and keeps capture simple.

**Answer:** all three (A, B and C). See D-72.

**Why it matters:** it sets the first capture tools and where captured notes land.

#### Q-62 — How should outside tools connect?

**The question.** Connections bring outside tools and accounts into Agent OS, and people and agents share them (D-01). How should connections work?

- **A. Open standards first, plus plugins.** Connect outside tools through open standards (for example MCP for agent tools and data, and open APIs) and plugins for tools that need extra setup. Connected content shows in Agent OS, and people and agents use the same connection inside permissions.
- **B. Native connectors first.** Build a fixed list of built-in connectors (for example Gmail, Google Drive, GitHub, Slack) before open standards.
- **C. No in-app connections.** People connect tools inside each agent; Agent OS only stores links.

**Example to check (choice A).** Maya connects her Gmail account through a plugin. A new mail trigger can start an agent (D-51), and the agent reads the mail inside its scope. Sam cannot use that connection unless Maya shares it or an admin connects a workspace account.

**➡️ Recommendation:** A. It matches the open-standard approach for agents and models (D-41) and avoids building many connectors one by one.

**Answer:** A. See D-73.

**Why it matters:** it sets how outside tools connect and who can use each connection.

### Round 9 (answered 2026-12-21)

#### Q-51 — How do links between notes work?

**The question.** Notes are Markdown files (D-13). People link notes to each other. Which link style should Agent OS use?

- **A. Standard Markdown links that update with the file.** A link like `[Pricing](Pricing.md)` is normal Markdown; any editor opens it. Agent OS updates the link when a file is renamed or moved.
- **B. Wiki links.** A link like `[[Pricing]]` uses the note name, as in Obsidian and many wikis. Short to type; other editors need support to show it. Agent OS updates it when a note is renamed.
- **C. Both.** Standard Markdown links and wiki links both work; Agent OS understands and updates both.

**Example to check (choice A).** You type `[Pricing]` and pick `Pricing.md`; the file contains `[Pricing](Pricing.md)`. Renaming it to `Prices.md` updates the link. Opening the folder in VS Code shows a working link.

**➡️ Recommendation:** A. It keeps links working in any editor, and agents read them without special rules.

**Answer:** C, with a lean toward standard Markdown links when a person creates a new link. See D-62.

**Why it matters:** it sets how notes connect and how renames stay safe.

#### Q-52 — What are tags and how are they stored?

**The question.** People group notes across folders. Where should a tag live in a note file?

- **A. A field in front matter.** `tags: [launch, pricing]` at the top of the note, in the same place as other fields (D-38). Structured; views and agents read it easily. Obsidian reads it too.
- **B. Inline hashtags in the text.** `#launch` written in a sentence. Fast to type; the tag is part of the note text.
- **C. Both.** Front matter tags and inline `#tags` both count; views read both.

**Example to check (choice A).** `Launch plan.md` has `tags: [launch]` at the top. A saved view picks notes with tag `launch` (D-36). The tag is visible in any editor.

**➡️ Recommendation:** A. Tags stay structured like other fields and easy for views and agents.

**Answer:** A. See D-63.

**Why it matters:** it sets how tags are stored and read.

#### Q-53 — How do people edit Markdown?

**The question.** Notes are Markdown files. How should the editor feel?

- **A. A rich editor that keeps plain Markdown.** Type and format like a normal document (headings, lists, tables, links); the file stays plain Markdown. A source toggle shows the raw text.
- **B. Source mode first.** You edit Markdown text directly, with a preview beside it or on a toggle.
- **C. A block editor like Notion.** Content is blocks shown as a rich page; files are kept as Markdown, with limits on what maps cleanly.

**Example to check (choice A).** You type `# Launch plan`, press Enter, write a list and paste an image. The file contains normal Markdown. Toggle to source shows the same text.

**➡️ Recommendation:** A. It is smooth for non-engineers and keeps the files plain.

**Answer:** A. See D-64.

**Why it matters:** it sets the main writing screen and how other editors see the same files.

#### Q-54 — Which note features come from the start?

**The question.** The knowledge side (PKM) has many common note features. Which ones should the first version include?

- **A. Core set.** Backlinks, outline, split panes, note templates, daily notes, file tree and quick open search.
- **B. Lean set.** Editor, links, backlinks and search only; templates, daily notes and split panes later.
- **C. Full PKM set.** Also graph view, canvas, spaced repetition and note plugins from the start.

**Example to check (choice A).** You open a note beside the calendar, see backlinks under a note, press "Today" for a daily note, and make a template with `status` and `tags` fields.

**➡️ Recommendation:** A. It covers normal knowledge work without the long tail of specialist tools.

**Answer:** A. See D-65. (Updated by D-69: daily notes are not a built-in feature.)

**Why it matters:** it sets the first notes release and keeps the start smaller.

#### Q-55 — What should the audit record keep?

**The question.** Agents act, approvals happen, and people share items (D-23, D-28, D-46). Should Agent OS keep a record of what was done?

- **A. A full activity record for each workspace.** Every agent run, tool action, approval, file change and sharing change is recorded, with who or what did it, and filters per item.
- **B. Only approvals and security changes.** Record approvals, scope changes, sharing and sign-ins; other agent actions are not kept.
- **C. No record at first.** Logs stay technical and are not shown to people.

**Example to check (choice A).** On `Pricing` you see "Claude Code changed the price line (approved by Maya, 10:12)" and "Sam turned off the public link". You can filter by agent or by person.

**➡️ Recommendation:** A. It builds trust between people and agents and makes mistakes easy to trace.

**Answer:** A. See D-66.

**Why it matters:** it sets what is recorded, who can see it and how much history is kept.

#### Q-56 — What should workflows be?

**The question.** Agent runs can start from a schedule or a trigger (D-51). The old map had separate user-built workflows with triggers and actions (like n8n). Should Agent OS have its own workflow builder?

- **A. Agents cover automations first.** Schedules and triggers start agents; a setup screen picks the trigger, agent and scope. A separate drag-and-drop workflow builder comes later if needed.
- **B. A separate workflow builder from the start.** A canvas-like builder with triggers, steps and actions, separate from agents.
- **C. Workflows through plugins only.** Agent OS has no builder; outside tools like n8n connect through plugins.

**Example to check (choice A).** You make a weekly planning run: every Monday at 8 → the notes helper → folder `notes/` → writes `Weekly plan.md`. A multi-step workflow with branches is not in the app; connect n8n through a plugin if needed.

**➡️ Recommendation:** A. One automation model is easier to explain, and agents can call tools.

**Answer:** A and B. See D-67.

**Why it matters:** it sets whether automations are agents, a separate builder or outside tools.

### Round 8 (answered 2026-12-20)

#### Q-45 — What must export cover?

**The question.** You chose guided importers for major tools (D-56). That choice did not say what export covers. People must be able to take their work out (D-04). What must export cover?

- **A. Everything, as open files.** Folders and databases as Markdown, CSV, `.ics` and zip. App data (chats, views, comments, roles) as readable files in the zip too. A full workspace download in one click.
- **B. Content files only.** Export folders and files; app data stays in Agent OS.
- **C. Per item only.** Export one note, database or event at a time. No whole-workspace download.

**Example to check (choice A).** You download `Work.zip`. It holds your cloud folder (notes, `.ics` events, attachments), each database as CSV and Markdown, and a folder with your chats, views and comments as readable files. You can reopen the folder in any editor.

**➡️ Recommendation:** A. Leaving stays as easy as joining, with no lock-in.

**Answer:** A, with the option of content files only (B) or single items (C). See D-57.

**Why it matters:** it sets what "your data" includes and what leaving looks like.

#### Q-46 — How much file history and restore should Agent OS keep?

**The question.** Files, notes and `.ics` events change from people, agents and sync. When a bad change happens, people need a way back. What file history should exist?

- **A. No history at first.** Keep current files only; backups are the owner's job.
- **B. Automatic versions for a limited time.** Agent OS keeps past versions of changed files automatically (for example for 30 days), so a person can view and restore one. Older versions can be cleaned up later.
- **C. Full history like Git.** Every change has a named version with a message; people can branch and merge. Most power, most work.

**Example to check (choice B).** An agent overwrites part of `Launch plan.md`. You open the note's History, see the version from 10 minutes ago and restore it. The restore is itself a new version.

**➡️ Recommendation:** B. It protects work from people and agents without a version-control learning curve.

**Answer:** C. See D-58.

**Why it matters:** it sets how much safety and storage the app adds around files.

#### Q-47 — Should Agent OS work offline?

**The question.** Web pages need the internet, but desktop and mobile apps can keep a copy. A person may edit on a plane or with no signal. What should offline use cover?

- **A. Online only.** Every app needs a connection. Simple; no offline copy.
- **B. Desktop offline for folders; mobile online.** The desktop app keeps folders in sync and lets people read and edit them offline. Changes sync when back online; conflicts wait for a person (D-52). Mobile and web stay online.
- **C. Every app offline.** Desktop, mobile and web all keep a full offline copy, including agents where possible. Most power, most work.

**Example to check (choice B).** On a flight you edit `Launch plan.md` in the desktop app. Back online, the file syncs. If an agent changed the same lines, Agent OS stops and asks you to pick a version.

**➡️ Recommendation:** B. It covers the common offline case, and the desktop app already runs the helper app.

**Answer:** C. See D-59.

**Why it matters:** it sets what each device keeps and what the first versions build.

#### Q-48 — What does an agent chat show?

**The question.** People can use outside coding agents and Agent OS's own agent (D-34). What does a chat with an agent show?

- **A. A simple chat with approvals.** Messages, tool actions and approval prompts. Files change quietly; you open them to see the result.
- **B. An ADE-level chat.** Messages, a plan, each tool action, changed files with diffs, command output, and approval prompts across the chat. You can review and accept or reject changes.
- **C. A full IDE.** Chat plus a code editor, terminal, file tree and Git tools built into the agent workspace.

**Example to check (choice B).** You ask Claude Code to update the pricing page. The chat shows the plan, the files it will change, the diff and the test output. It asks approval before touching files outside `pricing-site`. You accept the diff or ask for changes.

**➡️ Recommendation:** B. It matches the ADE promise (D-03) without building a full IDE at the same time; C can grow from it.

**Answer:** all three (A, B and C), depending on the user. See D-60.

**Why it matters:** it sets the main agent work screen and how much ADE depth comes first.

#### Q-49 — How do free and paid plans differ?

**The question.** The hosted service has a free plan and paid personal and team plans (D-48). What limits separate free from paid?

- **A. Storage only.** Free has a storage cap; paid adds storage. There is no limit on cloud agent time.
- **B. A mix of limits.** Free has caps on storage, cloud agent time and members per workspace. Personal plans raise storage and cloud agent time. Team plans add more members, shared controls and support.
- **C. Features, not limits.** Free has the core tools; paid unlocks extras like more connected folders, custom roles, triggers and priority support.

**Example to check (choice B).** A free workspace has one cloud folder up to a set size, a monthly cloud agent allowance and two members. Personal adds storage and agent time. Team adds unlimited members (fair use) and admin controls.

**➡️ Recommendation:** B. Limits stay easy to understand, and heavy use pays its way.

**Answer:** B. See D-61.

**Why it matters:** it sets what billing counts, what usage meters exist and what the plans promise.

#### Q-50 — What can each built-in role do by default?

**The question.** Every workspace starts with four role templates: owner, admin, editor and viewer (D-27). Custom roles pick permissions (D-37). What are the default templates?

- **A. Simple steps.** Owner: everything, including billing and deleting the workspace. Admin: everything except billing, ownership and deleting the workspace. Editor: view, comment, edit, share items. Viewer: view and comment.
- **B. Admin equals owner.** Owner and admin do the same; only one owner exists for billing. Editor edits; viewer reads only.
- **C. Viewer reads only; commenting is separate.** Owner: everything. Admin: everything except billing and deleting. Editor: view, edit, share, comment. Viewer: read only. Commenting is an extra permission given by custom roles.

**Example to check (choice A).** A client with Viewer can read shared notes and leave comments but not edit. A contractor with Editor edits shared notes. An Admin runs people and agents. Only the Owner changes the plan and deletes the workspace.

**➡️ Recommendation:** A. It matches what most tools do, and custom roles can change it.

**Answer:** Deferred. The owner will discuss this later, when working on roles in depth. No decision yet.

**Why it matters:** it sets the starting point for every workspace and how custom roles extend it.

### Round 7 (answered 2026-12-20)

#### Q-38 — What does official plugin mean?

**The question.** Plugins live in an open directory: anyone can publish and list one (D-44). A plugin can also be submitted for review to become an "official plugin". What does official status mean?

- **A. A reviewed badge, same directory.** Official plugins pass a review for safety and quality. They show an "Official" badge and are listed first. Community plugins stay listed with a "Community" label and a safety note. Updates to official plugins are reviewed before release.
- **B. Official plugins are the only ones shown by default.** Community plugins exist but stay hidden behind a setting.
- **C. Official plugins become built-in.** Reviewed plugins are added to Agent OS itself; the open directory is only for unreviewed plugins.

**Example to check (choice A).** An email plugin is listed as "Community". The author submits it for review. After review it gets the "Official" badge and appears first in search. New versions are reviewed before they replace the official one.

**➡️ Recommendation:** A. It keeps the directory open and gives people a clear sign of trust.

**Answer:** A. See D-50.

**Why it matters:** it sets what review adds, how plugins are labelled and how their updates work.

#### Q-39 — What starts an agent run?

**The question.** People chat with agents and can run them from a note or folder. What can start an agent run?

- **A. A person only.** Agents run when a person sends a message or presses Run. Simple and predictable.
- **B. A person or a schedule.** Also run on a schedule, for example every Monday at 8 or every morning.
- **C. A person, a schedule or a trigger.** Also run when something happens: a new comment, a new file in a folder, a new mail, or an outside event through a plugin. Each run still follows the agent's scope and approvals.

**Example to check (choice C).** A weekly planner agent runs every Monday at 8 in the cloud and writes a plan note. A comments helper runs when a comment is added to `Pricing` and drafts a reply. A coding agent runs when you press Run in a chat.

**➡️ Recommendation:** C. The three ways cover routines, reactions and hands-on work.

**Answer:** C. See D-51.

**Why it matters:** it sets whether agents work without a person watching, and what the cloud must support.

#### Q-40 — What happens when the same file changes in two places?

**The question.** A folder can change in several places at once: your computer, the cloud, a connected drive and an agent. What happens when two changes touch the same file?

- **A. Last change wins.** The newest save replaces the older one. Older versions stay in file history for a while.
- **B. Conflicts become copies.** When changes do not overlap, Agent OS merges them. When they do overlap, Agent OS keeps both: the main file and a conflict copy (for example `Launch plan (conflict 1).md`), and tells the person to merge.
- **C. Ask before any overwrite.** Every conflict stops and waits for a person to pick a version. Nothing is overwritten, but work waits.

**Example to check (choice B).** You edit `Launch plan.md` offline on your laptop. An agent edits the same file in the cloud. When sync runs, Agent OS keeps one version as the main file and saves the other as `Launch plan (conflict 1).md`. A notice shows both so you can pick or merge.

**➡️ Recommendation:** B. Nothing is silently lost, and work does not stop.

**Answer:** C. See D-52.

**Why it matters:** it sets how sync protects work when two people or agents edit at once.

#### Q-41 — How do outside calendars connect?

**The question.** Calendar events are `.ics` files in the workspace folder (D-21, D-26). How do outside calendars, like Google Calendar, Apple Calendar or Outlook, connect?

- **A. Import and export only.** Put an `.ics` file in the folder to bring events in. Export event files to open them in other calendars. No live links.
- **B. Live links by web address.** Add an outside calendar's secret `.ics` address to Agent OS to see it (usually read-only). Add your Agent OS calendar link to an outside calendar to see your events there. It refreshes on a schedule.
- **C. Two-way account sync.** Connect a Google, Apple or Microsoft account. Edits flow both ways, and invitations work.

**Example to check (choice B).** In Google Calendar you add your Agent OS calendar web address; your events show there. In Agent OS you add your Google Calendar's secret `.ics` address as a read-only calendar. You edit events in Agent OS, which owns its `.ics` files.

**➡️ Recommendation:** B. It fits `.ics` files and works with many calendars; two-way account sync can come later as a connection or plugin.

**Answer:** B and C. See D-53.

**Why it matters:** it sets how Agent OS calendars talk to the calendars people already use.

#### Q-42 — What do desktop and mobile apps add?

**The question.** Agent OS is a web app first, then desktop and mobile (D-05). What should the desktop and mobile apps add beyond the web app?

- **A. Desktop adds local power; mobile adds capture and review.** Desktop: local folders, local agents and the helper app. Mobile: quick capture, notifications, reading, comments, approvals and chatting with cloud agents. Everything else stays in the browser.
- **B. Full parity everywhere.** Desktop and mobile can do everything the web app does, plus local access on desktop.
- **C. Desktop only.** Build the desktop app for local folders and agents; skip mobile for now.

**Example to check (choice A).** On your laptop, the desktop app gives Claude Code your local repo and folder. On your phone, you capture a note, approve an agent request and answer a comment. Big editing and building happen in the browser or on desktop.

**➡️ Recommendation:** A. Each platform does what it is good at, and the web app stays the full workspace.

**Answer:** A and B. See D-54.

**Why it matters:** it sets what each app must build and how much work follows the web app.

#### Q-43 — How much can people customise Agent OS?

**The question.** The workspace home can already be changed (D-17). How far should customisation go?

- **A. Arrangement first, look later.** Choose what the home shows, saved views, tabs and layouts. Themes, fonts and keyboard shortcuts come later.
- **B. Deep look and feel from the start.** Themes, colours, fonts, icons, keyboard shortcuts, a layout editor and custom CSS.
- **C. Fixed look, editable content only.** One layout and one look; people change only their content and views.

**Example to check (choice A).** You choose which views, notes and chats sit on your home and drag them into place. A dark theme and your own keyboard shortcuts arrive in a later update.

**➡️ Recommendation:** A. People get a workspace that fits their work without a wall of settings.

**Answer:** B. See D-55.

**Why it matters:** it sets how much design work goes into themes and layout tools early.

#### Q-44 — What can people import and export?

**The question.** People bring their own folders (D-04, D-19) and move from other tools. What must come in and go out?

- **A. Open formats, easy paths.** Bring in Markdown folders and Obsidian vaults, Notion exports, Git repos, CSV and `.ics` files. Take out any folder, database or workspace as files (Markdown, CSV, `.ics`, zip). App data like chats and views can be exported as files too.
- **B. Files only.** Bring in a folder of Markdown; no import from Notion or other apps. Export is always just the folder.
- **C. Every major tool with its own importer.** Obsidian, Notion, Evernote, Apple Notes, Google Docs and more, each with a guided importer from the start.

**Example to check (choice A).** You point Agent OS at your Obsidian vault: notes, attachments and front matter fields come in as real files. Later you export a full database as a CSV and its notes as Markdown. Your chats and saved views can be downloaded as a zip of files.

**➡️ Recommendation:** A. It honours "bring your own folders" and avoids lock-in.

**Answer:** C. See D-56.

**Why it matters:** it sets what onboarding and leaving look like, and how much migration work comes first.

### Round 6 (answered 2026-12-20)

#### Q-32 — How do plugins work?

- **A. A reviewed catalog in the app.** Agent OS has a catalog of plugins. Anyone can submit one. The Agent OS team reviews each plugin for safety and quality before it is listed. People install it with one click in Settings → Plugins.
- **B. An open community directory.** Anyone can publish a plugin and list it. People install by link or from the directory. Safety notes are shown, but no one reviews plugins first.
- **C. Local plugin files only.** Advanced people add plugin files themselves. There is no catalog in the app.

**Answer:** B, plus plugins can be submitted for review to become "official plugins". See D-44.

#### Q-33 — What tools can agents use?

- **A. Fixed tool groups, plus connected apps.** Groups: files (read, write, search), commands in a folder (terminal), the web (search and open pages), Agent OS itself (notes, tasks, views, calendar, comments), and connected apps (through integrations and plugins). Each agent gets only the groups a person allows.
- **B. Files and commands only.** Agents work on files and run commands, like a coding agent. Everything else needs a person or a plugin.
- **C. No fixed list.** Plugins and models define whatever tools an agent has; people allow them one by one.

**Answer:** C, and a person can add and remove tools for an agent. See D-45.

#### Q-34 — Can an approval be repeated or remembered?

- **A. One time only, with no relief.** Every request outside the scope asks again. Nothing is remembered.
- **B. One time, or "always allow this step".** Each approval can be a single time or a lasting allow for that one action.
- **C. One time, or widen the scope.** Each approval is one time. To stop the asking, an owner, an admin or the person changes the agent's scope (for workspace agents) or limits (for personal agents).

**Answer:** B, and the agent's scope can also be updated. See D-46.

#### Q-35 — What happens when a new person joins?

- **A. A guided start with a ready workspace.** Pick what you mostly do (notes, writing, code, team). Connect an agent or model, or skip. Land in a workspace with a welcome note, a sample task and a quick tour you can delete.
- **B. An empty workspace.** Make a workspace and see a few buttons: create a note, import a folder, connect an agent. No sample content.
- **C. Import first.** Start by importing an Obsidian vault, Notion export, Markdown folder or Git repo. The workspace is built from what you bring.

**Answer:** A. See D-47.

#### Q-36 — How is the hosted service paid for?

- **A. A free tier, paid plans for more.** The hosted service has a free plan with limits (for example storage and cloud agent time). Paid personal and team plans add more. Self-hosting stays free under AGPL 3.0.
- **B. Paid from the start.** Every hosted account needs a paid plan. Self-hosting stays free.
- **C. No charge for now.** The hosted service is free while it is early; pricing comes later.

**Answer:** A. See D-48.

#### Q-37 — What can you set up for an agent?

- **A. Ready-made helpers you can change.** Built-in helpers (notes, research, coding, writing) work out of the box. You can edit their instructions, pick a model and choose allowed tools. Advanced people can make new agents and share them as templates.
- **B. Fixed helpers only.** Pick from a short built-in list and change only the model. Simple; no custom behaviour.
- **C. Start from blank.** Every agent is defined by you: name, instructions, model, tools and skills. Most control; more work for new people.

**Answer:** A. See D-49.

### Round 5 (answered 2026-12-20)

#### Q-26 — How are fields stored in a note?

- **A. At the top of the note (front matter).** A short block at the top with `key: value` lines. This is the common way in Obsidian and other Markdown tools. Any editor or IDE shows it.
- **B. Inline in the note text.** Fields are lines in the text or special tags (for example `#todo`). Fast to type; harder to read and edit as fields.
- **C. Only in Agent OS data.** The note file holds text only, and fields live in app data. Not visible in other editors.

**Answer:** A. See D-38.

#### Q-27 — What field types exist?

- **A. A fixed set of common types.** Text, number, date and time, checkbox, single choice, multiple choice, person, link to another item, and file. Formulas and rollups come later.
- **B. Text only.** Every field is plain text; views read the text as needed. Simple; no typed editing or checks.
- **C. Everything from the start.** Also formulas, rollups, two-way links and custom types. Most power, most work at the start.

**Answer:** C. See D-39.

#### Q-28 — How does a full database hold notes?

- **A. Rows can be notes or app data.** A full database includes note rows (files, with fields at the top) and data rows (app data, for example from an integration). Each row shows which it is. A note row opens the same file.
- **B. Rows are app data; notes are links.** A full database keeps every row in app data. A row can link to a note, but the note stays outside. Files-only databases hold notes.
- **C. A full database copies notes in.** Adding a note copies it into app data. The file and the row can drift apart.

**Answer:** A. See D-40.

#### Q-29 — How do people add agents and models?

- **A. A short built-in list, plus open standards.** One-click connectors for common agents (Claude Code, Codex CLI, Gemini CLI and more) and model providers (OpenAI, Anthropic, Google, OpenRouter, local models like Ollama and LM Studio). More tools join through open standards and plugins.
- **B. Open standards only.** Connect anything that uses shared agent and model standards. No named connectors at first. More setup for people.
- **C. Every tool with its own connector.** Each agent and provider gets its own connector, built on request. Most work for each new tool.

**Answer:** A. The owner asked what open standards and plugins mean; see Q-32. See D-41.

#### Q-30 — What is the helper app for local agents and folders?

- **A. The desktop app is the helper.** Local folders and local agents work when the desktop app is open. No separate install.
- **B. One helper, two faces.** A small background helper does the work. The desktop app includes it. A command-line version exists for servers and people who want it.
- **C. A separate command-line helper only.** People install a small command-line helper. The desktop app is just a window and is not needed.

**Answer:** B. See D-42.

#### Q-31 — How does Agent OS tell people something needs them?

- **A. In the app only.** A bell and an inbox inside Agent OS. Nothing leaves the app.
- **B. In the app and by email.** An inbox plus email for important things (mentions, approvals, invites), with controls for each person. Push and desktop notices come later.
- **C. In the app, by email, by push and on the desktop.** All channels from the start, each switchable.

**Answer:** C. See D-43.

### Round 4 (answered 2026-12-20)

#### Q-20 — How do the two database kinds work?

- **A. Pick the kind when you create it.** "From notes" builds a database of notes with fields (files). "App database" keeps its rows in Agent OS data. The kind is shown at creation. Conversion comes later if people need it.
- **B. Pick the kind, and convert at any time.** Same two kinds, plus a "convert" action that moves rows between files and app data.
- **C. Mix rows in one database.** A database can hold note rows and app rows side by side. Each row is a note file or an app row.

**Answer:** two options: a files-only database (notes with fields, visible and editable in any editor or IDE) and a full database (can hold anything, from integration data to notes). See D-32.

#### Q-21 — Where do comments live?

- **A. In Agent OS data, linked to the item.** Comments, threads and resolved state live in app data and point to a note, task, event, folder or database row. They do not change the file. Agents can read them through Agent OS.
- **B. Inside the file.** A comment is written into the Markdown note (for example as a special line or block). It travels with the file and any editor can see it.
- **C. In a separate comment file next to the item.** For example `Launch plan.comments.md` sits next to `Launch plan.md`. The note stays clean, and comments still travel as files in the folder.

**Answer:** A. See D-33.

#### Q-22 — What does bring your own agent mean?

- **A. Connect outside agent tools.** You connect an agent you already use (for example Claude Code, Codex CLI, Gemini CLI or Cursor Agent) with its account or local install. Agent OS shows its chat and runs it on your folder. The agent uses its own models and login.
- **B. Agent OS runs the agent.** You connect a model (an API key, a local model or a provider login) and pick an agent recipe: instructions, tools and skills. Agent OS runs the agent and gives it tools to read, edit, search and run commands.
- **C. Both.** Connect outside agent tools, and also run Agent OS's own agent with any model you bring.

**Answer:** C. See D-34.

#### Q-23 — Where do agents run?

- **A. In Agent OS's cloud only.** Agents run on Agent OS servers against workspace cloud folders. They work from any browser, even when your computer is off. Local folders need a helper app later.
- **B. On your computer only.** Agents run through a small helper app on your computer, and the web app controls them. They can use local folders, tools and your logins. Your computer must be on.
- **C. Both.** Cloud agents run in Agent OS's cloud against cloud folders. Local agents run on your computer through a helper app against local folders. You pick per agent or per chat.

**Answer:** C. See D-35.

#### Q-24 — What is a view?

- **A. A saved set of rules over your things.** Pick sources (folders, tags, a database, tasks), filters, sort and a layout: list, table, board or calendar. The view stores only the rules. It can sit on the home, in a folder or as a tab in a database.
- **B. A view inside one database.** Each database has its own tabs (table, board, calendar) for its rows only. Separate lists are just folders or databases.
- **C. A view owns its items.** A view holds its own cards and columns, like a Trello board. An item must be added to a view to appear in it.

**Answer:** A. See D-36.

#### Q-25 — What can a custom role control?

- **A. Actions only.** A custom role is a named list of actions: view, comment, edit, share, invite people, manage agents, manage settings and so on. Notes and folders are shared with a role (built-in or custom) per item.
- **B. Actions plus folder scopes.** For each action, pick the folders it applies to (for example "edit notes only in `notes/launch`"). More precise, more to set up.
- **C. Actions, folders and per-item rules.** The most control: also rules per note or field (for example "can see the budget field but not edit it"). Complex.

**Answer:** C. See D-37.

### Round 3 (answered 2026-12-20)

#### Q-13 — How does a quick task connect to its task note?

- **A. The task note is the source.** A quick checkbox line in any note links to its task note. The board, the calendar and the checkbox all read status from the task note. Ticking the line marks the task done; ticking it in the task note updates the line.
- **B. The checkbox line is the source.** The checkbox line in the note is the real task. The task note holds details and fields, but status is the line's checkbox.
- **C. Plain lines until clicked.** A `- [ ]` line is a plain Markdown checkbox. When you click it to open details, Agent OS makes a task note and links the line to it. Lines you never open do not go on boards.

**Answer:** A. See D-25.

#### Q-14 — How are calendar `.ics` files laid out?

- **A. One `.ics` file per event.** Each event is its own file, for example `events/Dentist.ics`. The file holds the time, repeat rule and reminder. A calendar view gathers all event files. A note can link to the event.
- **B. One `.ics` file per calendar.** A calendar is one file with many events inside, for example `work.ics`. Import and export of the whole calendar are simple. Sharing or linking one event is harder.
- **C. Both.** The calendar reads any `.ics` file in the folder, with one event or many.

**Answer:** A. See D-26.

#### Q-15 — What roles does a workspace have?

- **A. Two roles: owner and member.** Owners manage people, settings and agents. Members edit content. View-only sharing happens per note or folder.
- **B. Three roles: owner, editor, viewer.** Owners manage the workspace, people and agents. Editors change content. Viewers can only read. Note and folder sharing uses the same viewer or editor choice.
- **C. Five roles: owner, admin, editor, commenter, viewer.** More control; more to explain.

**Answer:** custom roles and custom permissions with templates: owner, admin, editor and viewer. See D-27.

#### Q-16 — What can a public link allow?

- **A. View only.** Anyone with the link can read the note or folder. No changes.
- **B. View or edit, chosen per link.** The sharer picks "can view" or "can edit". View is the first choice. The link can be turned off at any time.
- **C. View, comment or edit.** Three levels, including comment only.

**Answer:** C. See D-28.

#### Q-17 — Who can add a workspace agent and choose its scope?

- **A. Owners only.** Only workspace owners add workspace agents and choose their roles and scopes. Members can use those agents, within their own access.
- **B. Owners and editors.** Both can add workspace agents, but an agent's scope cannot exceed the access of the person who adds it.
- **C. Any member.** Any member can connect an agent to the workspace; it acts only with that member's access and stops when they leave.

**Answer:** owner, admin and custom roles with the right permission. See D-29.

#### Q-18 — How many folders does a workspace have?

- **A. One folder per workspace.** A workspace has one folder. It is an Agent OS cloud folder, or you swap it for a connected drive (Google Drive, Dropbox, GitHub) or a local folder on desktop. All content in the workspace lives in that folder.
- **B. One cloud folder plus extra connected folders.** Every workspace starts with a cloud folder. You can add folders from Google Drive, Dropbox, GitHub or your computer. Notes, files and events from all folders show together. Sharing and agent scopes can apply per folder.

**Answer:** B. See D-30.

#### Q-19 — What is a database?

- **A. A set of notes with fields, shown in views.** A database is a group of notes that have fields, such as status, owner or due date. A table, board, list or calendar shows the same notes in different ways. Notes stay Markdown files.
- **B. Its own app item.** A database and its rows live in Agent OS data, like Notion. Files can attach to rows. Rows are not notes.
- **C. Both.** A database can be built from notes, or live only in app data.

**Answer:** C. See D-31 (refined by D-32).

### Round 2 (answered 2026-12-20)

#### Q-07 — What does cloud notes mean?

- **A. Agent OS hosts a cloud folder for each workspace.** A new workspace gets a folder in Agent OS's cloud storage. The web app reads and writes real files there. A person can also bring their own folder when they want one (for example a local folder in the desktop app, or a Git repo).
- **B. Cloud notes are app data, not files.** Notes written in the browser live in Agent OS's data. They become Markdown files only when exported or synced to a folder.
- **C. You connect an outside cloud drive.** A person links a folder from Google Drive, Dropbox or GitHub. Agent OS syncs with it and does not store notes itself.

**Answer:** A and C. See D-19.

#### Q-08 — What is a task?

- **A. A task is a note with fields.** Each task is its own Markdown note with fields (properties) at the top, such as status (`todo`, `doing`, `done`) and a due date. A board or list shows these notes as cards or rows. The note body holds details and links.
- **B. A task is a checkbox line inside a note.** A line like `- [ ] Call Sam` in any note. A board gathers open checkbox lines from notes. Fast and familiar from Markdown and Obsidian. A task has no page of its own; details live in the parent note.
- **C. A task is an app item.** Tasks live in Agent OS's data and are not files. Good for teamwork and reminders. Tasks leave the file layer.

**Answer:** A and B. B is quick access; clicking it opens the A version where details live. See D-20 (refined by D-25).

#### Q-09 — What is a calendar event?

- **A. An event is an Agent OS record.** Events live in Agent OS's data, like saved views and chats. An event can link to notes. Repeating events, reminders and syncing with outside calendars fit well. A meeting note is a normal Markdown file linked to the event.
- **B. An event is a file.** Each event is a file in the folder (for example a Markdown note with date fields, or an `.ics` file). The calendar is a view over the folder. Portable; repeating events, invites and outside sync are harder.
- **C. Both.** Imported `.ics` files stay files. Events made in Agent OS are records.

**Answer:** `.ics` files. See D-21 (refined by D-26).

#### Q-10 — What can be shared?

- **A. Share the whole workspace only.** People are invited to a workspace and see all content in it, as their role allows.
- **B. Share single notes or folders only.** Workspace content stays private; a person can share a note or a folder with another person or by link.
- **C. Both.** Invite people to a workspace with a role, and also share a note or folder with a person or a public link. Everything is private by default. Nothing is public unless someone chooses it.

**Answer:** C. See D-22.

#### Q-11 — How do agents get access?

- **A. A role.** A workspace agent gets a role like a member (for example viewer or editor). It can do what the role allows everywhere in the workspace. Simple and predictable.
- **B. Ask, then act.** An agent starts with no access. It asks a person when it needs something, and the person approves or denies. Each approval is narrow. Safer, with more steps.
- **C. A role with a scope, plus asking.** A workspace agent gets a base role and a scope (for example "can edit notes in folder `Project A`"). Inside that scope it works without asking. Outside it, it must ask. Each approval covers only the thing asked. A person can also set limits for their own personal agents.

**Answer:** C. See D-23.

#### Q-12 — How do people sign in?

- **A. Email and password.**
- **B. Email magic link.** Enter your email; click a link in your inbox; no password to remember.
- **C. Email and password, plus Google and GitHub sign-in.** Teams can add single sign-on (SSO) later under Admin and Security.

**Answer:** C, plus Apple and other common methods. See D-24.

### Round 1 (answered 2026-12-20)

#### Q-01 — Where does your content live?

- **A. Folder first (like Obsidian).** Everything in a workspace is a real file in your folder: notes, tasks, saved views and settings. You can open the whole workspace in other apps. Live sharing, chat history, permissions and calendars are hard to keep in plain files.
- **B. App first (like Notion).** The app keeps all content in its own store. Files are imports, exports and attachments. Sharing and live views are easier. Your content is not a set of plain files you own.
- **C. Two layers.** Notes and files are real files in your own folder. Markdown is the default, and any file opens as it is. Things that are not files live in Agent OS's own data: saved views, agent chats, calendar events, sharing rules and accounts. Each of these links to the workspace.

**Answer:** C (two layers), plus a cloud notes option. See D-13 (refined by D-19 and amended by D-21).

#### Q-02 — Who owns a workspace?

- **A. One person per workspace.** Every workspace belongs to one account. Teams come later or never.
- **B. A group owns every workspace.** Every workspace belongs to a group of people. A personal workspace is a group of one.
- **C. Both, in the model from the start.** A workspace belongs to one or more people. One person can be in several workspaces. Roles and sharing use the same model for one member or ten. The first usable version can still start with one person.

**Answer:** C. See D-14.

#### Q-03 — Whose agents are they?

- **A. Personal.** The connection belongs to your account and uses your access. In a shared workspace it acts for you, not for the team. Other people cannot use it unless you share it.
- **B. Workspace.** The connection belongs to the workspace. Any member with the right permission can use it. It has its own access, set by the owner.
- **C. Both kinds.** You can connect an agent for yourself, and an owner can also add an agent to a workspace for the team. Each one has its own access. A personal agent acts with its owner's access. A workspace agent acts with the access the owner gives it.

**Answer:** C, with personal connections built first. See D-15.

#### Q-04 — What does open source cover?

- **A. Whole app, permissive license (MIT or Apache 2.0).** Anyone can use, change and host the code, including a competitor who keeps their changes private.
- **B. Whole app, share-alike license (AGPL 3.0).** Anyone can use, change and host the code. If they run a changed version as a service, they must publish their changes under the same license.
- **C. Open core.** The app and local parts are open. Some parts of the hosted service stay closed.

**Answer:** B (AGPL 3.0). See D-16.

#### Q-05 — Where is the centre of the app?

- **A. Chat first.** You land in a chat with an agent, like a coding tool. Notes, views and calendar open beside it.
- **B. Notes first.** You land in your files and notes, like Obsidian. Agents open in a panel or tab.
- **C. A workspace home.** You land on a home page with today's calendar, recent notes and files, saved views and open agent chats. From there you open any tool in the main area. You can change what the home shows.
- **D. No fixed centre.** The app opens in your last layout or a saved layout you pick.

**Answer:** C (workspace home), with saved layouts later as customisation. See D-17. (Updated by D-55: saved layouts and a layout editor are from the start.)

#### Q-06 — Who is the main user?

- **A. Technical people.** Developers and people who already use coding agents and command-line tools. Notes and workspace are extras.
- **B. Anyone who works with an agent.** Writers, researchers, students, founders and developers. Connecting an agent and a model must be simple enough for a non-engineer. The ADE depth is there for people who want it.
- **C. Teams and companies.**

**Answer:** B and C. See D-18.
