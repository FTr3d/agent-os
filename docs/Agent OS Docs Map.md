# Agent OS Docs Map

This is the index for every doc in `docs/`. Read this file first. Each doc has
one line that says what it is for.

## Start here

| Doc                                    | What it is                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [Vision.md](Vision.md)                 | What Agent OS is, the long-term goals, the v0.1.0 milestone, who it is for, what v0.0.2 is, and the status labels.              |
| [Domains.md](Domains.md)               | Surface-level map of the six current domains, the future domains and deferrals, how they relate, and links to feature research. |
| [Decisions.md](Decisions.md)           | Owner decisions, agent-written implementation facts, and the decision record rule.                                              |
| [Open-Questions.md](Open-Questions.md) | The central list of open questions, why each matters, and what it blocks.                                                       |
| [Deferrals.md](Deferrals.md)           | Features parked for later, rejected earlier, or removed by breaking commits.                                                    |

## Domains

| Doc                                                                                                                          | What it is                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Domains/Notes/Notes.md](Domains/Notes/Notes.md)                                                                             | Notes scope rule and capability areas, UX gap and quality-of-life checklist, file and link rules, data, split panes, current code state.         |
| [Domains/Notes/Feature Research.md](Domains/Notes/Feature%20Research.md)                                                     | Researched Notes feature catalogue from Word, Notion, Obsidian (core and plugins), Google Docs, Apple Notes and Craft, by capability area.       |
| [Domains/Notes/Spec Sheet.md](Domains/Notes/Spec%20Sheet.md)                                                                 | Notes surface spec by capability area: what the user can do, keyboard/mouse/touch behaviour, current state and open points.                      |
| [Domains/Views/Views.md](Domains/Views/Views.md)                                                                             | Views scope: user-made views such as Kanban; no hardcoded Task Board.                                                                            |
| [Domains/Views/Feature Research.md](Domains/Views/Feature%20Research.md)                                                     | Feature catalogue for Views: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                    |
| [Domains/Calendar/Calendar.md](Domains/Calendar/Calendar.md)                                                                 | Calendar scope, what exists today, open questions.                                                                                               |
| [Domains/Calendar/Feature Research.md](Domains/Calendar/Feature%20Research.md)                                               | Feature catalogue for Calendar: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                 |
| [Domains/Agents/Agents.md](Domains/Agents/Agents.md)                                                                         | Agent scope: bring-your-own harness, roles, chat, sessions, tools; current code.                                                                 |
| [Domains/Agents/Feature Research.md](Domains/Agents/Feature%20Research.md)                                                   | Feature catalogue for Agents: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                   |
| [Domains/Agents/Agent Runtime Landscape.md](Domains/Agents/Agent%20Runtime%20Landscape.md)                                   | Research brief on agent runtimes and history ownership (moved as is).                                                                            |
| [Domains/Agents/Chat UI UX Patterns.md](Domains/Agents/Chat%20UI%20UX%20Patterns.md)                                         | Research brief on chat UI patterns in current products (moved as is).                                                                            |
| [Domains/Workspace/Workspace.md](Domains/Workspace/Workspace.md)                                                             | Workspace scope, files, utilities, current code and links.                                                                                       |
| [Domains/Workspace/API.md](Domains/Workspace/API.md)                                                                         | Factual app API table, with auth and agent policy flagged as open.                                                                               |
| [Domains/Workspace/Ingestion Contract.md](Domains/Workspace/Ingestion%20Contract.md)                                         | Session history ingestion contract and open confirmations.                                                                                       |
| [Domains/Permissions/Permissions.md](Domains/Permissions/Permissions.md)                                                     | Multiuser workspaces, roles, per-note permissions, current state and open questions.                                                             |
| [Domains/Permissions/Feature Research.md](Domains/Permissions/Feature%20Research.md)                                         | Feature catalogue for Permissions: features, behaviours, workflow examples, reference links and Agent OS fit notes.                              |
| [Domains/Connections/Connections.md](Domains/Connections/Connections.md)                                                     | Future domain stub: connect digital tools; users and agents share tools; connected content lives in Agent OS views.                              |
| [Domains/Connections/Feature Research.md](Domains/Connections/Feature%20Research.md)                                         | Feature catalogue for Connections: features, behaviours, workflow examples, reference links and Agent OS fit notes.                              |
| [Domains/Marketplace/Marketplace.md](Domains/Marketplace/Marketplace.md)                                                     | Future domain stub: share views, canvases, workflows, agent roles, starter workspaces, customisations and extensions.                            |
| [Domains/Marketplace/Feature Research.md](Domains/Marketplace/Feature%20Research.md)                                         | Feature catalogue for Marketplace: features, behaviours, workflow examples, reference links and Agent OS fit notes.                              |
| [Domains/Extensions/Extensions.md](Domains/Extensions/Extensions.md)                                                         | Future domain stub: code extensions; local ones fully custom; cloud ones open (OQ-43).                                                           |
| [Domains/Extensions/Feature Research.md](Domains/Extensions/Feature%20Research.md)                                           | Feature catalogue for Extensions: features, behaviours, workflow examples, reference links and Agent OS fit notes.                               |
| [Domains/Notifications/Notifications.md](Domains/Notifications/Notifications.md)                                             | Future domain stub: bubble and panel, channels to explore, one inbox for what waits on the user.                                                 |
| [Domains/Notifications/Feature Research.md](Domains/Notifications/Feature%20Research.md)                                     | Feature catalogue for Notifications: features, behaviours, workflow examples, reference links and Agent OS fit notes.                            |
| [Domains/Approvals and Audit/Approvals and Audit.md](Domains/Approvals%20and%20Audit/Approvals%20and%20Audit.md)             | Future domain stub: one approval per thing, agents earn permission, activity record for agents and workflows.                                    |
| [Domains/Approvals and Audit/Feature Research.md](Domains/Approvals%20and%20Audit/Feature%20Research.md)                     | Feature catalogue for Approvals and Audit: features, behaviours, workflow examples, reference links and Agent OS fit notes.                      |
| [Domains/Files and Sync/Files and Sync.md](Domains/Files%20and%20Sync/Files%20and%20Sync.md)                                 | Future domain stub: mix cloud and local files, sync across devices, offline mode if enabled.                                                     |
| [Domains/Files and Sync/Feature Research.md](Domains/Files%20and%20Sync/Feature%20Research.md)                               | Feature catalogue for Files and Sync: features, behaviours, workflow examples, reference links and Agent OS fit notes.                           |
| [Domains/Billing and Usage/Billing and Usage.md](Domains/Billing%20and%20Usage/Billing%20and%20Usage.md)                     | Future domain stub: plans and usage on one bill, plus bring-your-own keys or providers; detail open (OQ-45).                                     |
| [Domains/Billing and Usage/Feature Research.md](Domains/Billing%20and%20Usage/Feature%20Research.md)                         | Feature catalogue for Billing and Usage: features, behaviours, workflow examples, reference links and Agent OS fit notes.                        |
| [Domains/Onboarding and Lessons/Onboarding and Lessons.md](Domains/Onboarding%20and%20Lessons/Onboarding%20and%20Lessons.md) | Future domain stub: setup questions, templates, guided setup, small lessons unless disabled.                                                     |
| [Domains/Onboarding and Lessons/Feature Research.md](Domains/Onboarding%20and%20Lessons/Feature%20Research.md)               | Feature catalogue for Onboarding and Lessons: features, behaviours, workflow examples, reference links and Agent OS fit notes.                   |
| [Domains/Customisation/Customisation.md](Domains/Customisation/Customisation.md)                                             | Future domain stub: customise themes, layout, navigation, panels, saved layouts and shortcuts; shareable on the Marketplace; depth open (OQ-42). |
| [Domains/Customisation/Feature Research.md](Domains/Customisation/Feature%20Research.md)                                     | Feature catalogue for Customisation: features, behaviours, workflow examples, reference links and Agent OS fit notes.                            |
| [Domains/Search/Search.md](Domains/Search/Search.md)                                                                         | Future domain stub: global search across everything, called Search.                                                                              |
| [Domains/Search/Feature Research.md](Domains/Search/Feature%20Research.md)                                                   | Feature catalogue for Search: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                   |
| [Domains/Account and Profile/Account and Profile.md](Domains/Account%20and%20Profile/Account%20and%20Profile.md)             | Future domain stub: the user's account and profile.                                                                                              |
| [Domains/Account and Profile/Feature Research.md](Domains/Account%20and%20Profile/Feature%20Research.md)                     | Feature catalogue for Account and Profile: features, behaviours, workflow examples, reference links and Agent OS fit notes.                      |
| [Domains/Support and Feedback/Support and Feedback.md](Domains/Support%20and%20Feedback/Support%20and%20Feedback.md)         | Future domain stub: support and feedback for users.                                                                                              |
| [Domains/Support and Feedback/Feature Research.md](Domains/Support%20and%20Feedback/Feature%20Research.md)                   | Feature catalogue for Support and Feedback: features, behaviours, workflow examples, reference links and Agent OS fit notes.                     |
| [Domains/History and Restore/History and Restore.md](Domains/History%20and%20Restore/History%20and%20Restore.md)             | Future domain stub: version history and restore.                                                                                                 |
| [Domains/History and Restore/Feature Research.md](Domains/History%20and%20Restore/Feature%20Research.md)                     | Feature catalogue for History and Restore: features, behaviours, workflow examples, reference links and Agent OS fit notes.                      |
| [Domains/Publishing/Publishing.md](Domains/Publishing/Publishing.md)                                                         | Future domain stub: public pages and sites; publish docs to the web; scope open (OQ-51).                                                         |
| [Domains/Publishing/Feature Research.md](Domains/Publishing/Feature%20Research.md)                                           | Feature catalogue for Publishing: features, behaviours, workflow examples, reference links and Agent OS fit notes.                               |
| [Domains/Forms/Forms.md](Domains/Forms/Forms.md)                                                                             | Future domain stub: build a form and collect answers into a view.                                                                                |
| [Domains/Forms/Feature Research.md](Domains/Forms/Feature%20Research.md)                                                     | Feature catalogue for Forms: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                    |
| [Domains/Capture/Capture.md](Domains/Capture/Capture.md)                                                                     | Future domain stub: web clipper, quick capture from browser or phone, scan and voice into notes.                                                 |
| [Domains/Capture/Feature Research.md](Domains/Capture/Feature%20Research.md)                                                 | Feature catalogue for Capture: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                  |
| [Domains/Analytics/Analytics.md](Domains/Analytics/Analytics.md)                                                             | Future domain stub: page views, workspace usage stats and dashboards.                                                                            |
| [Domains/Analytics/Feature Research.md](Domains/Analytics/Feature%20Research.md)                                             | Feature catalogue for Analytics: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                |
| [Domains/Admin and Security/Admin and Security.md](Domains/Admin%20and%20Security/Admin%20and%20Security.md)                 | Future domain stub: admin layer above Permissions: SSO, user provisioning, domain claims, data controls.                                         |
| [Domains/Admin and Security/Feature Research.md](Domains/Admin%20and%20Security/Feature%20Research.md)                       | Feature catalogue for Admin and Security: features, behaviours, workflow examples, reference links and Agent OS fit notes.                       |
| [Domains/Import and Migration/Import and Migration.md](Domains/Import%20and%20Migration/Import%20and%20Migration.md)         | Future domain stub: bring a whole workspace in from tools like Notion, Obsidian, Evernote and Word.                                              |
| [Domains/Import and Migration/Feature Research.md](Domains/Import%20and%20Migration/Feature%20Research.md)                   | Feature catalogue for Import and Migration: features, behaviours, workflow examples, reference links and Agent OS fit notes.                     |
| [Domains/Meetings/Meetings.md](Domains/Meetings/Meetings.md)                                                                 | Future domain stub: recording, transcripts and AI meeting notes.                                                                                 |
| [Domains/Meetings/Feature Research.md](Domains/Meetings/Feature%20Research.md)                                               | Feature catalogue for Meetings: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                 |
| [Domains/Workflows/Workflows.md](Domains/Workflows/Workflows.md)                                                             | Future domain stub: n8n-style user-set automations (renamed from Flows); visual wiring on deferred Canvas.                                       |
| [Domains/Workflows/Feature Research.md](Domains/Workflows/Feature%20Research.md)                                             | Feature catalogue for Workflows: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                |
| [Domains/Canvas/Feature Research.md](Domains/Canvas/Feature%20Research.md)                                                   | Feature catalogue for deferred Canvas: canvas patterns, templates, embedding and facilitation from whiteboards.                                  |
| [Domains/Backups and Transfers/Backups and Transfers.md](Domains/Backups%20and%20Transfers/Backups%20and%20Transfers.md)     | Future domain stub: backups and transfers of data.                                                                                               |
| [Domains/Backups and Transfers/Feature Research.md](Domains/Backups%20and%20Transfers/Feature%20Research.md)                 | Feature catalogue for Backups and Transfers: features, behaviours, workflow examples, reference links and Agent OS fit notes.                    |
| [Domains/Export/Export.md](Domains/Export/Export.md)                                                                         | Future domain stub: export content out of Agent OS; separate from Import and Migration.                                                          |
| [Domains/Export/Feature Research.md](Domains/Export/Feature%20Research.md)                                                   | Feature catalogue for Export: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                   |
| [Domains/Browser/Browser.md](Domains/Browser/Browser.md)                                                                     | Future domain stub: internal browser for apps inside Agent OS; scope open (OQ-48).                                                               |
| [Domains/Browser/Feature Research.md](Domains/Browser/Feature%20Research.md)                                                 | Feature catalogue for Browser: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                  |
| [Domains/Images/Images.md](Domains/Images/Images.md)                                                                         | Future domain stub: image handling in Agent OS; scope open (OQ-49).                                                                              |
| [Domains/Images/Feature Research.md](Domains/Images/Feature%20Research.md)                                                   | Feature catalogue for Images: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                   |
| [Domains/Storage/Storage.md](Domains/Storage/Storage.md)                                                                     | Future domain stub: storage management; divide with Files and Sync open (OQ-47).                                                                 |
| [Domains/Storage/Feature Research.md](Domains/Storage/Feature%20Research.md)                                                 | Feature catalogue for Storage: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                  |
| [Domains/Instances/Instances.md](Domains/Instances/Instances.md)                                                             | Future domain stub: VPS management, servers and related hosting; scope open (OQ-50).                                                             |
| [Domains/Instances/Feature Research.md](Domains/Instances/Feature%20Research.md)                                             | Feature catalogue for Instances: features, behaviours, workflow examples, reference links and Agent OS fit notes.                                |

## Screens

| Doc                                                              | What it is                                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [Screens/Screens Map.md](Screens/Screens%20Map.md)               | Index of screen docs, "Where is that?" phrase index, portal and CSS ownership. |
| [Screens/Shell.md](Screens/Shell.md)                             | Shell frame, overlays, menus, dialogs and phone layout.                        |
| [Screens/Notes/Screen.md](Screens/Notes/Screen.md)               | Map of the v0.0.2 Notes screen and the `Reference.png` slot.                   |
| [Screens/Kanban.md](Screens/Kanban.md)                           | Map of the v0.0.2 Kanban surface, including calendar views.                    |
| [Screens/Chat.md](Screens/Chat.md)                               | Map of the v0.0.2 Chat surface.                                                |
| [Screens/Utilities/Utilities.md](Screens/Utilities/Utilities.md) | The utilities in the workspace menu and their current state labels.            |
| [Screens/Calendar/Calendar.md](Screens/Calendar/Calendar.md)     | No separate Calendar screen exists yet; open items only.                       |

## User Journeys

| Doc                                                                                        | What it is                                                                                         |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| [User Journeys/User Journeys Map.md](User%20Journeys/User%20Journeys%20Map.md)             | Index of user journeys by domain folder. Journeys are separate from recurring flows.               |
| [User Journeys/Notes/Notes.md](User%20Journeys/Notes/Notes.md)                             | Draft Notes journey seed: type a note, link with `[`, open your own folder, edit with split panes. |
| [User Journeys/Calendar/Calendar.md](User%20Journeys/Calendar/Calendar.md)                 | Placeholder: no Calendar journey written yet.                                                      |
| [User Journeys/Agents/Agents.md](User%20Journeys/Agents/Agents.md)                         | Placeholder: no Agents journey written yet.                                                        |
| [User Journeys/Cross-Domain/Cross-Domain.md](User%20Journeys/Cross-Domain/Cross-Domain.md) | Placeholder: no cross-domain journey written yet.                                                  |

## Design

| Doc                                          | What it is                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| [Design/Design.md](Design/Design.md)         | Design system rules, current look, motion, responsive and accessibility.    |
| [Design/Components.md](Design/Components.md) | Component audit: Animate UI, then shadcn, then custom; component inventory. |

## Guides

| Doc                                                      | What it is                                             |
| -------------------------------------------------------- | ------------------------------------------------------ |
| [Guides/Testing.md](Guides/Testing.md)                   | What the test suites cover and where their limits are. |
| [Guides/Verification.md](Guides/Verification.md)         | The CI jobs, policy gates and local carve-out.         |
| [Guides/Rule Promotions.md](Guides/Rule%20Promotions.md) | Ledger of corrections that became checks.              |

## Mockups

| Doc                                                            | What it is                                                                                                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [Mockups/Notes/Readme.md](Mockups/Notes/Readme.md)             | The Notes mockup: comes before code changes, lives apart from production, scope, not built yet.                                              |
| [Mockups/Notes/Sample Data.md](Mockups/Notes/Sample%20Data.md) | Brief for the small beginner AI-engineering sample wiki: scope, counts, and how it shows links, backlinks, tags, properties and split panes. |

## The build loop

1. **Plan in detail.** Write the domain doc and the open questions first.
2. **Update docs.** Put the approved scope, examples and decisions in the docs.
3. **Build approved slices.** Build only the slices the owner approved.
4. **Refine the next slice.** Return to the docs, then build the next slice.
5. **Flag dependencies that could force rebuilds.** Say early when a later
   choice could force earlier work to be rebuilt.
6. **Once live, use GitHub issues.** After the first live build, track slices
   and bugs in GitHub issues instead of this file.

This map replaces the old roadmap. It is the index for every doc.

## Removed or folded

- The old `README`, `build-loop.md` and `security.md` do not exist as files.
- There is no `loops/` folder. Recurring flows live in each domain doc.
- There is no `reference/` folder. API and ingestion docs live in
  `Domains/Workspace/`.
- There is no `history/` folder. Git tracks history.
- The old `docs/notes/` folder is gone. Research briefs live in the domain
  folders they belong to.
- The old `docs/ui-map.md` was split into the `Screens/` docs.
