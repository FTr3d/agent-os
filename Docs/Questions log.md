# Questions log

_Last updated: 2026-12-22._

An **Open** question is for the owner. Do not build on it. When the owner answers, add the answer to [Decisions](Decisions.md) and mark the question **Answered** with the decision ID.

## Next rounds (not asked yet)

These wait for their turn:

- Roles: default powers of templates and the full permission list. Deferred to a later roles session (Q-50).
- Search details: filters, ranking and indexing connected drives (from Q-63).
- Calendar reminders and repeat edits in detail (from Q-64).
- Images details: compression, viewer and image tools through agents (from Q-65).
- Meetings details: transcript formats and call connections (from Q-66).
- Form details (now part of Views and databases): form fields, limits and notifications (from Q-67).
- Billing details: Q-68 is deferred until after product planning; prices, limits, usage metering and invoices wait.
- Domain docs review: all Core rows have base domain docs; after the merges on 2026-12-23 there are 26 mapped domain docs (D-90). The 11 newer core rows (App shell, Search, Images, Meetings, Forms, Import and Migration, Export, History and Restore, Billing and Usage, Canvas and Marketplace) got base docs on 2026-12-22. Detail rounds and open items wait for the owner's review.
- Later domains and details: Live collaboration (**Idea** and **Open** in Notes), Publishing, Admin and Security, Analytics, Backups and Transfers.
- Plugins details (includes Developer access and webhooks): permissions a plugin asks for, updates, review steps and limits, plus public API, access keys, webhooks, command-line tools and the plugin developer kit.
- Live collaboration details (now an **Idea** and **Open** area in Notes): whether and how real-time editing, presence and live views work alongside conflicts (D-52) and offline use (D-59).
- Security details: two-factor sign-in, device sessions, encryption, safe key storage, abuse and spam controls, privacy, terms and legal data rules.
- Team onboarding; sync of connected folders; offline sync details; workflow permissions and limits.
- What the first working version is and what order we build it in. Deferred until the owner rechecks all domain docs (Q-72, Q-74).
- Technical choices: app structure, storage, hosting, and what replaces the old prototype.

The ground to cover is listed in the [Domain Map](Domain-map.md).

## Answered

Each answered question shows the full options that were available, then the choice the owner made.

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

**The question.** `Docs/Non functional requirements.md` leaves the target **Open**. WCAG is the common accessibility standard for apps; level AA is the middle level that most public rules use; AAA is the highest.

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

**The question.** `Docs/Non functional requirements.md` leaves this **Open**: whether Agent OS collects usage or error data, and how people turn it off. D-22 and D-59 keep content private and local-first.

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
