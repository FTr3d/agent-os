# Open Questions

This is the central list of open questions. Each one is **open** until FTr3d
decides it. Do not treat any of these as settled. Each row says why it matters
and what it blocks. Existing numbers stay the same unless a question is
answered. When a question is answered, move the answer into
[Decisions.md](Decisions.md) and remove it from here.

## Permissions and multiuser

| ID    | Open question                                                                                              | Why it matters                                                                   | What it blocks                                                           |
| ----- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| OQ-01 | What is the role model? What roles exist by default, and what can each do?                                 | Roles decide who can read, edit, share and manage a workspace.                   | The Permissions data model, UI and API.                                  |
| OQ-02 | Who can create and edit custom roles? Every member, workspace owners, or a separate admin?                 | Custom roles are requested, but control over them sets the trust model.          | Role management screens and checks.                                      |
| OQ-03 | What does "fluid" mean on screen? What steps should sharing a note take, and how should it feel?           | The owner wants Notion control with a flow much friendlier than Google Admin.    | The Permissions UX, the Notes share control and the mockup.              |
| OQ-04 | Is sharing by link, by person, or both? Are public links allowed?                                          | A link changes exposure. A public link needs its own access rules.               | Per-note sharing design, auth, public routes.                            |
| OQ-05 | How do rules combine when a role and a per-note share disagree? (Most specific wins, deny wins, or union?) | People need to predict who can see a note.                                       | Effective-permission logic and audit.                                    |
| OQ-06 | How does auth move from the single password gate to real accounts? Passwords, magic links, OAuth, SSO?     | v0.0.2 has one password and one user. Multiuser needs accounts.                  | Login, members, sessions, API auth.                                      |
| OQ-07 | How do agent-write tiers and agent grants work under multiuser roles? Can a note owner limit an agent?     | Agent policy is per workspace today. Agents act on behalf of users or workspace. | Agent policy API, Permissions panel, default tier (currently `propose`). |
| OQ-08 | Can a workspace be public? Who can join: invite, domain, open?                                             | "Public workspace" in the vision needs a clear meaning.                          | Sign-up, workspace discovery and sharing.                                |

## Notes and the Notes mockup

| ID    | Open question                                                                                         | Why it matters                                                                                                             | What it blocks                                          |
| ----- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| OQ-09 | What is the new visual direction?                                                                     | A new direction is under discussion; v0.0.2 has its own look. The owner says the current build "feels and looks horrible". | The Notes mockup, all screens, the design system.       |
| OQ-10 | Which existing Notes code do we reuse, and which do we replace?                                       | The brief lists code state but says reuse/replace is a later decision per domain.                                          | The Notes build plan and the mockup scope.              |
| OQ-11 | How should split panes behave: is the tab strip global or per pane? Where can a pane split?           | `paneState.ts` exists but nothing renders it. The old note left this open.                                                 | Notes layout, the Notes mockup, and all later surfaces. |
| OQ-12 | Which deferred Notes features are in the next build? (canvas, raw HTML, database views, tags, etc.)   | The brief says Notes must do everything old docs list as working or intended, but timing is open.                          | Slice order and the Notes mockup scope.                 |
| OQ-13 | Does raw HTML rendering want a sanitizer pass, or does it stay plain text?                            | Raw HTML is an XSS and escaping risk.                                                                                      | Preview renderer and security review.                   |
| OQ-14 | What sample data ships with the Notes mockup, and how does "open your own folder" work for a visitor? | The mockup must work with built-in sample data and with the user's own folder.                                             | Mockup data model and folder picker.                    |
| OQ-15 | Do old "rejected outright" items come back? Which ones and when?                                      | They now sit in [Deferrals](Deferrals.md), and the scope rule reopens them for review (see OQ-37).                         | Notes and Views scope.                                  |

## Notes scope rule (2026-12-18)

The rule: "if i can do it in word, notion, obsidian or any other note/file/text
editor i want it to be able to do it in the app". The scope is everything.
These questions cover the new rules and the old rejected list.

| ID    | Open question                                                                                                                                                                                                                    | Why it matters                                                                                                                                             | What it blocks                                                                     |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| OQ-34 | What does "links become path routes" mean in the app? What URL or route shape does a link use, and how does a `.txt` link store its pattern?                                                                                     | The owner settled that links point to the file path inside the workspace and open as a route. The exact form is not set.                                   | Link parser, router, `.txt` editing, Markdown export.                              |
| OQ-35 | One-time link notice: show it once per user, or once per file type? Where does the user see it (side popup or bubble), and where is the "seen" choice stored?                                                                    | The owner settled that the notice shows once for file types whose links do not resolve outside Agent OS. The frequency and storage are open.               | Notice component, user settings, link creation flow.                               |
| OQ-36 | Which file types besides `.txt` allow Agent OS links that do not resolve outside the app?                                                                                                                                        | The owner settled `.txt`. Other file types need their own rule.                                                                                            | Parser and editor coverage.                                                        |
| OQ-37 | The old rejected list now needs a revisit under the scope rule: synced blocks, columns, buttons and automations, forms, live link previews, multiple data sources per database, real-time co-editing. Which come back, and when? | The scope rule says everything in Word, Notion, Obsidian and other editors is in scope. These seven were rejected only because plain files made them hard. | Notes scope, Views, Permissions and Deferrals. Only revisit; none is approved yet. |
| OQ-38 | What is the build order for the Notes capability areas (writing, keyboard, links, structure, blocks and databases, files and embeds, search, import/export/print, people and history, phone/tablet and accessibility)?           | The scope is everything, so order decides the slices and the mockup scope.                                                                                 | The Notes build plan and the mockup scope.                                         |
| OQ-40 | File converter: which formats, which pairs, and what formatting loss is acceptable?                                                                                                                                              | The owner listed a converter as an open idea. Conversions lose formatting and need per-pair rules.                                                         | Whether a converter is built, and its format list.                                 |

## Interface customisation

| ID    | Open question                                                                                                                             | Why it matters                                                                                                        | What it blocks                                                  |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| OQ-42 | How deep does interface customisation go? Which parts can change (look, density, layout, type, colours, panes, tabs, menus), and how far? | The owner set full interface customisation as a direction, partly about Notes and partly app-wide. The depth is open. | The design system, the Notes mockup, settings and theming work. |

## Views and Calendar

| ID    | Open question                                                                                                                   | Why it matters                                                                                            | What it blocks                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| OQ-16 | What is a "view" in the new product? A saved query over notes, a stored layout, a note with frontmatter, or a workspace object? | The direction says no hardcoded Task Board; users create views such as Kanban. The data model is not set. | Views domain, Notes database views, Calendar shape. |
| OQ-17 | What can views be built over? Notes with frontmatter properties, tasks, calendar events, agents?                                | Sets the data substrate and what a Kanban view can show.                                                  | Views model, Notes properties, task model.          |
| OQ-18 | Does the Task Board/tasks model survive at all, or do tasks become notes with properties?                                       | v0.0.2 has fixture tasks and `/api/tasks`. The direction removes the hardcoded board.                     | Data migration, Calendar deadlines, APIs.           |
| OQ-19 | What is the Calendar's place? A separate surface, a view type, or part of Views?                                                | Today Calendar lives inside the Kanban surface.                                                           | Screen structure, navigation and Calendar UX pass.  |
| OQ-20 | Do we add live Google Calendar / CalDAV sync, or keep read-only ICS import?                                                     | Sync needs OAuth, a sync loop and conflict rules.                                                         | Calendar scope, auth, background jobs.              |
| OQ-21 | How do deadlines tie to views and tasks?                                                                                        | Today deadline rows come from tasks with due dates.                                                       | Calendar and Tasks/Views coupling.                  |

## Agents and workspace

| ID    | Open question                                                                                                                            | Why it matters                                                                                                      | What it blocks                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| OQ-22 | Which agent harnesses do we support first, and how does a user connect one?                                                              | Bring-your-own-harness is the core promise. Hermes is optional. The research brief covers many options.             | Agents domain, Chat, onboarding, agent API.         |
| OQ-23 | How do users bring models and credentials? (API keys, OAuth CLI, local models)                                                           | Auth differs per harness; "any subscription" is not a safe promise.                                                 | Agent connection UI, credential storage, security.  |
| OQ-24 | What is a user-defined agent role? What can it include?                                                                                  | The owner says users define agent roles. The shape is not set.                                                      | Agents domain, permissions for agents, Chat picker. |
| OQ-25 | What are "terminals" in Agent OS, and how deep does the agent/terminal talk go?                                                          | The Chat empty-state chooser already shows "Terminal — not yet". The brief says this needs a deeper talk later.     | Agents and terminal scope.                          |
| OQ-26 | How does MCP fit? The backend has an MCP client with no UI.                                                                              | Agents and users may want to connect tools.                                                                         | Agents tools, Workspace settings, MCP UI.           |
| OQ-27 | Is session history app-owned, imported, or both? What about the old ingestion contract?                                                  | Two models exist: app chat sessions and read-only imported sessions. The ingestion contract has open confirmations. | Sessions UI, storage, permissions on history.       |
| OQ-28 | What is the workspace/folder ownership model on hosted SaaS? Does a user bring a local folder, a cloud folder, a Git repo, or all three? | Notes mockup must open the user's own folder; hosted SaaS cannot read a local disk directly.                        | Workspace model, sync, native apps.                 |

## Process, design and delivery

| ID    | Open question                                                                                                                        | Why it matters                                                                                                                                       | What it blocks                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| OQ-29 | Are the agent-written CI workflows (format, policy, test, build-e2e) kept as-is? The owner required CI and added only CodeQL so far. | The repo treats GitHub Actions as the only gate, but that pipeline is an agent fact.                                                                 | CI changes, verification rules, policy gates. |
| OQ-30 | What is the order of long-term goals: hosted SaaS, open-source code, native apps? Which platform first?                              | The owner lists browser and five native platforms; the first build is not chosen.                                                                    | Roadmap slices, stack choices.                |
| OQ-31 | What open-source licence and contribution model?                                                                                     | Maintained open-source code is a long-term goal.                                                                                                     | Repo setup, licence file, public docs.        |
| OQ-32 | Which architecture, stack and tooling choices from earlier agents stay?                                                              | Earlier agents chose architecture, tests and workflows. The owner has only chosen Impeccable, Animate UI, shadcn MCP, CI/CodeQL and Vercel previews. | Rebuild decisions and the build plan.         |
| OQ-33 | What does it take to go live, and what replaces Vercel previews?                                                                     | Previews use Vercel now; production hosting is open.                                                                                                 | Deploy setup, environment variables, backups. |

## Domain map (2026-12-19)

These gaps came from the surface-level domain map. They are open until FTr3d
decides them.

| ID    | Open question                                                                                                                                              | Why it matters                                                                                   | What it blocks                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| OQ-43 | Are cloud extensions realistic? Which providers and execution limits apply, and who reviews the code?                                                      | Local extensions are fully custom. Cloud extensions may not be safe or practical without limits. | Extensions scope, Marketplace rules, security review. |
| OQ-44 | How do agents earn permissions? What does an agent request, who approves it, how narrow is it, and does it expire?                                         | Agents share the user's tools and earn permissions. One approval covers one thing only.          | Permissions model, the approvals flow, agent UI.      |
| OQ-45 | What are the billing details? Which plans exist, what is metered, and how do bring-your-own keys or providers sit beside a plan?                           | The owner wants plans and usage on one bill, and bring-your-own keys or providers.               | Billing and Usage screens, limits and pricing text.   |
| OQ-46 | Are Workflows and Flows the same domain (rename Flows), or two different domains? For example, user-facing automation flows vs multi-step agent workflows. | FTr3d named Workflows separately from Flows and asked not to merge them yet.                     | Flows and Workflows docs and navigation.              |
| OQ-47 | How do Storage and Files and Sync divide? What does each own?                                                                                              | Both cover where workspace data lives and moves.                                                 | Storage scope, Files and Sync scope.                  |
| OQ-48 | What is the exact scope of Browser? Apps inside Agent OS only, general web browsing, or both?                                                              | The owner wants general web browsing only where needed, such as displaying builds.               | Browser scope, security.                              |
| OQ-49 | What is the exact scope of Images? Viewing, editing, generating or attaching images?                                                                       | The owner set image handling as a domain and left the scope open.                                | Images scope, file handling.                          |
| OQ-50 | What is the scope of Instances? VPS management, servers and related hosting?                                                                               | The owner set Instances as a domain and left the scope open.                                     | Instances scope and hosting model.                    |
| OQ-51 | Publishing: what can be published (pages, sites, selected notes), who can view it, and how do public links work?                                           | Publishing docs to the web needs view and link rules.                                            | Publishing scope and public routes.                   |

## Existing open confirmations from ingested docs

These were already open inside other docs and stay open:

- **Hermes REST ingestion:** exact list/detail parameters are assumed. Cloud
  ingestion says "unconfigured" until a base URL and token exist. See
  [Ingestion Contract](Domains/Workspace/Ingestion%20Contract.md).
- **Codex item columns:** a probe run on the owner's machine is pending. See
  [Ingestion Contract](Domains/Workspace/Ingestion%20Contract.md).
- **API auth and agent policy:** the single-user auth and per-workspace tiers
  will change with multiuser roles. See [API](Domains/Workspace/API.md).
- **Old deferrals:** many rows in [Deferrals](Deferrals.md) have a "Revisit
  when" trigger. None is approved for the next build.
