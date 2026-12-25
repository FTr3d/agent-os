# Non functional requirements

_Status: **Draft (Proposal)** for targets and checks; a few base facts are **Decided** (linked inside). Last updated: 2026-12-23._

These are the qualities Agent OS must have. Each item has a decided base, a target, a success statement and a check. A target marked **Open** needs the owner's answer. Stage 1 of [the process](Process.md) confirms the targets.

## NFR-01 — Offline, sync and conflicts

- **Decided:** every app keeps a full offline copy, including agents where possible (D-59). Overlapping changes stop and wait for a person; nothing is overwritten (D-52). Offline and sync changes to different lines of the same text file merge on their own; conflicting binary files stop and wait (D-120). Live collaboration is in the base product (D-96); online live edits merge in real time while D-52 still governs offline and sync conflicts (D-105).
- **Target (Proposal):** offline edits survive a restart and sync when online. A conflict names the file and both versions and lets a person pick; the other version stays in history (D-58). **Open:** offline agent limits, offline duration, local copy size and conflict speed; cost of live collaboration across shared screens.
- **What success looks like:** an offline edit survives a restart and syncs later. Two overlapping edits never overwrite each other; a person picks one and both stay in history.
- **How to check (Proposal):** offline edit and restart test on each app; sync retry test; conflict test with two people and an agent; history check after the pick.
- **Links:** D-19, D-52, D-58, D-59, D-96, D-105, D-120.

## NFR-02 — Speed

- **Decided:** no speed target is set yet.
- **Target (Proposal):** workspace home within 2 seconds; typing has no lag; a note opens within 300 ms; search shows results within 1 second. **Open:** confirm these numbers and set targets for slower phones and networks.
- **What success looks like:** common actions feel instant and meet these numbers on a normal laptop and phone; CI fails when a screen gets slower.
- **How to check (Proposal):** performance budgets in CI; note open and search timing tests; check on a slower laptop and phone.
- **Links:** D-17, D-74, D-191.

## NFR-03 — Data safety, reliability and recovery

- **Decided:** conflicts wait (D-52); file history works like Git with versions, branches and merges (D-58); every workspace keeps an activity record (D-66); export covers everything as open files (D-57). Notes, events and fields are real files (D-13, D-21, D-38). Tasks live in Agent OS data and export/import round-trips them (D-132). Agent runs and workflows follow scope and approvals and record in the activity record (D-51, D-66, D-67, D-71). History keeps versions of every change and works offline; each sync merge makes a version and overlapping changes wait for a person (D-58, D-242). Deleting a file keeps its history until workspace retention removes old versions (D-238). A full export includes history as a Git bundle (D-245).
- **Target (Proposal):** no crash, update, network loss or failed run loses saved work or leaves half-written files. Failed syncs and runs retry or stop cleanly with a record, never loop or repeat a finished action. Backups restore cleanly. **Open:** history retention (D-124), uptime, backup schedule, recovery time and point, maintenance windows, data region, retry counts and run limits.
- **What success looks like:** stop the app or network mid-edit or mid-run; saved work is there after restart, and failed work retries or shows an error. An export zip opens in other editors. A restore drill brings the service back within the agreed time.
- **How to check (Proposal):** crash, update-mid-edit, sync retry and restore-from-history tests; export content test; run-failure, timeout and retry tests for agent, workflow, plugin and webhook; backup restore drill; schedule timing test.
- **Links:** D-05, D-13, D-16, D-21, D-38, D-48, D-51, D-52, D-57, D-58, D-66, D-67, D-71, D-124, D-132, D-238, D-242, D-245.

## NFR-04 — Safety, permissions and security

- **Decided:** agents act inside their scope and ask outside it; approvals can be one-time or lasting for that step (D-23, D-46). A personal agent never has more access than its owner (D-23). Custom roles and public links limit access (D-27, D-28, D-37). People choose each agent's tools (D-45). Plugins list what they need before install and get only the permissions a person approved (D-178, D-180). The activity record keeps runs, tool actions, approvals and changes (D-66), is append-only, keeps entries after an item is deleted and syncs offline entries with the change (D-217). Nobody approves what they cannot do themselves, and a deny rule blocks an approval (D-215, D-216). Sign-in uses email, Google, GitHub and Apple; teams can add SSO later (D-24). Search results, previews and snippets check current permissions at search time (D-193). A visitor who comments or edits through a public link needs a free account (D-234), and notices never show content of items the receiver cannot open (D-205). Two-factor sign-in is optional for password accounts, and a person can end sessions (D-227, D-228). Keys are stored as secrets and content is encrypted at rest and in transit (D-230). A deny rule beats a grant, a narrower rule beats a wider one, and nobody can give more access than they have (D-207, D-210). A public link hides front matter, comments, history and other notes unless the sharer turns them on, and turning it off stops access at once (D-209).
- **Target (Proposal):** no action outside scope runs without approval; a revoked link, role or session stops access; every run, action, approval and change is recorded. Accounts resist password guessing and session theft; keys never appear in files, logs or exports; public endpoints have rate limits; dependencies and secrets are scanned. **Open:** effect time of revoked access, 2FA, device sessions, encryption, key storage and abuse controls.
- **What success looks like:** an agent scoped to `notes/launch` cannot edit `Pricing.md` without approval, and the approval is logged. A leaked password alone does not open an account with 2FA on. A key never appears in logs, files or an export.
- **How to check (Proposal):** permission matrix tests; agent-outside-scope test; link revoke test; activity record test; server endpoint permission check; sign-in and rate-limit tests; secret and dependency scans in CI; session end test; manual security review before release.
- **Links:** D-22, D-23, D-24, D-27, D-28, D-37, D-45, D-46, D-66, D-70, D-178, D-180, D-193, D-200, D-205, D-207, D-209, D-210, D-215, D-216, D-217, D-227, D-228, D-230, D-231, D-234.

## NFR-05 — Privacy and control of data

- **Decided:** private by default; nothing is public unless someone chooses it (D-22). Public links can be turned off (D-28). Export covers everything as open files (D-57). The whole app is AGPL 3.0 and self-hosting is free (D-16, D-48). Agent OS never trains on people's content and never sells data. A self-hosted install sends nothing to the hosted service. The hosted service collects usage and error data only if a person turns it on (off by default) (D-89). The hosted service provides privacy policy, terms and a data-processing agreement in plain language (D-232). Account deletion removes personal data and keeps workspace comments and record entries as "Deleted member" (D-225). The search index stays on each device and is never shared or exported (D-191).
- **Target (Proposal):** data leaves a workspace or device only through a chosen share, export, connection or plugin; self-host sends nothing to hosted. **Open:** what usage and error data is collected when turned on, and how to turn it off.
- **What success looks like:** a new workspace and note are private; a self-hosted install makes no call to the hosted service; a hosted workspace sends usage or error data only after a person turns it on; a person can export and delete their data.
- **How to check (Proposal):** privacy tests for new workspaces and notes; link reachability test; self-host network test; usage data off-by-default test; export completeness test.
- **Links:** D-16, D-22, D-28, D-48, D-57, D-89.

## NFR-06 — Accessibility

- **Decided:** the base product meets WCAG 2.2 level AA. Every core task works by keyboard and with a screen reader. Text contrast and size meet AA in light and dark themes. Motion can be reduced. Focus is always visible (D-86).
- **Target (Proposal):** every screen and core workflow passes the checks. **Open:** which screens are checked first.
- **What success looks like:** a person signs in, opens and edits a note, moves a task, comments and approves an agent request with the keyboard only; a screen reader reads labels and controls; contrast passes.
- **How to check (Proposal):** automated accessibility checks on each screen in CI; keyboard-only and screen-reader manual passes per workflow; contrast check for light and dark themes.
- **Links:** D-55, D-86, Stage 7 and Stage 9 of [the process](Process.md).

## NFR-07 — Capacity and limits

- **Decided:** hosted plans differ by limits: free caps storage, cloud agent time and members; personal raises storage and agent time; team adds members, shared controls and support (D-48, D-61). Plugin storage and cloud run time count toward plan limits, with no separate plugin quota (D-181). History storage counts toward plan storage (D-238). Self-hosting is free (D-48).
- **Target (Proposal):** the app stays usable with big folders, long notes, large attachments and big databases; limits show before a person reaches them; going over a limit stops with a clear message and no data loss; usage counts match the plan. **Open:** exact numbers for storage, agent time, members, item sizes, folder count and file size, and fair use, and the size limit for very large text files that open read-only in the source editor (D-109, D-124).
- **What success looks like:** a folder of 10,000 notes and a database of 10,000 rows open and search (numbers are **Proposal**); a limit message says which limit and what to do; a plan change updates limits at once.
- **How to check (Proposal):** load tests for a big folder, note and database; limit tests per plan; usage meter tests; no-data-loss test at a limit.
- **Links:** D-39, D-40, D-48, D-61, D-124, D-181.

## NFR-08 — Compatibility and platform parity

- **Decided:** web comes first, then desktop and mobile (D-05). Desktop and mobile have full parity with web, plus platform extras (D-54). At public launch: web on recent Chrome, Edge, Firefox and Safari; desktop on Windows, macOS and Linux; phones on iOS and Android (D-87). Content files are real Markdown, `.ics` and so on and open in other apps (D-13, D-21, D-38).
- **Target (Proposal):** the web app works in the current and previous major versions of the four browsers on all main systems. Desktop and mobile do everything web does. Files open without errors in common editors and calendar apps. **Open:** exact oldest browser and OS versions.
- **What success looks like:** a note, task, database row and event made in Agent OS opens in an outside editor or calendar app with the same content and fields; a feature on web also works on desktop and mobile, except platform extras.
- **How to check (Proposal):** browser test matrix in CI or before release; parity checklist per workflow; file round-trip tests in outside tools; list of known platform differences.
- **Links:** D-05, D-13, D-21, D-38, D-54, D-87.

## NFR-09 — Self-host, openness and leaving

- **Decided:** whole app is open source under AGPL 3.0; self-hosting is free (D-16, D-48). Self-hosting is first-class at public launch: official install docs and a short install path, the same full app, no paid gate; hosted and self-host are both supported (D-88). Export covers everything as open files with one-click download, plus content-only and single-item choices (D-57). Open formats include Markdown, CSV, `.ics` and zip (D-57). The person chooses the format for each kind of data where more than one way is possible (D-251). A full export includes app data filtered to what the exporter can see and history as a Git bundle (D-245, D-249, D-250). Base importers cover Obsidian, Notion, Evernote, Apple Notes, Google Docs, CSV, JSON and Markdown folders (D-253).
- **Target (Proposal):** self-host runs the same full app with no paid gate; a person can leave with one click and reopen the export without Agent OS; hosted has no hidden closed part; self-hosters can upgrade without data loss.
- **What success looks like:** a person downloads `Work.zip`, unzips it and opens all notes, events and databases in other tools; a self-hoster installs from the docs and gets the full app; the export includes notes, files, events, databases and app data.
- **How to check (Proposal):** clean-server install test; hosted vs self-host parity check; export content test; upgrade test; licence and closed-part review.
- **Links:** D-16, D-48, D-57, D-88, D-245, D-249, D-250, D-251, D-253.

## NFR-10 — Ease of use

- **Decided:** main users include non-technical people who work with agents; connecting an agent and model must be simple enough for a non-engineer; ADE depth stays for people who want it (D-18). Use plain names and sentences (D-08). First run is a guided start (D-47). Sign-in must be smooth (D-24).
- **Target (Proposal):** a new non-engineer finishes first run and connects an agent or model in 10 minutes or less without help; every core task works without the command line; error messages say what happened and what to do next. **Open:** confirm the time bar and which tasks are tested.
- **What success looks like:** a non-engineer signs up, picks a use, connects a model or skips it, and writes a shared note without docs; a test person does this with a facilitator only watching.
- **How to check (Proposal):** first-run tests with at least five non-engineers before release; task list with time and help count; plain-language review of screen text; no-command-line check for core tasks.
- **Links:** D-08, D-18, D-24, D-47.

## NFR-11 — Agent and user parity

- **Decided:** agent and user parity is a hard requirement for the repository: anything a person can do in the app, an agent can do through tools, inside its permissions and scope (D-23, D-45, D-98). People and agents share the same tools, files and pages (D-02).
- **Target (Proposal):** every action a person can take in the app has an agent tool that can do the same thing, with the same permissions, approvals and activity record. A new app action is not done until its agent tool exists or a reason is written.
- **What success looks like:** Maya can write a note, move a task, add a tag, share a folder and use a template herself; her agent can do the same inside its scope, and asks outside it.
- **How to check (Proposal):** a parity checklist per app action and workflow; a test for each tool against the action; review of new actions before release.
- **Links:** D-02, D-23, D-45, D-66, D-98, D-171, D-182.

## What is not set yet

These targets need the owner's answer at Stage 1:

- Speed numbers (NFR-02), size numbers (NFR-07), and the size limit for read-only large text files in the Editor (D-109).
- First screens for accessibility checks (NFR-06; WCAG 2.2 AA is decided, D-86).
- Security controls: 2FA, sessions, encryption and abuse controls (NFR-04). Model and connection keys are stored as secrets and never shown (D-175).
- Retention for history and the activity record (NFR-03; D-58, D-70), and deletion rules.
- Offline limits, local copy size and conflict rules (NFR-01).
- Oldest browser and OS versions (NFR-08; systems are decided, D-87).
- Usage and error data when turned on, and how to turn it off (NFR-05; off by default, D-89).
- Plan limit numbers and fair use (NFR-07; D-61 sets the kinds of limits, not the numbers).
- Uptime, backups, recovery time and point, and data region for the hosted service (NFR-03).
- Exact agent tool names and parameters (NFR-11; parity is D-98, one MCP server is D-171, and the exact tool list is **Proposal**).

At Stage 14, each target and success statement gets a check in `Docs/Quality.md`. Put the check in code, lint or CI when it can run there.
