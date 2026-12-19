# Domains

A domain is a part of the product with its own rules, flows and code. Each
domain has its own folder and doc. This file is a **surface-level map** of every
future domain so the bulk is not forgotten.

The map is not a spec, a build order or a v0.1.0 cut. It records intent and
status only. Domain docs stay short until the owner plans that domain in
detail. Open questions live in [Open-Questions.md](Open-Questions.md).

Status values:

- **Current domain** — the product has it today, or a doc and code exist for
  it. Its next step is still **open**.
- **Future domain** — mapped now; no plan or build order yet.
- **Deferred** — parked in [Deferrals.md](Deferrals.md).

## Full map

### Current domains

| Domain                               | Status         | Intent (surface level)                                                                                                                                                                                      | Doc                                                                        |
| ------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Notes**                            | Current domain | Markdown editing, links, properties, previews, file tree, split panes, data and sample folders. The scope rule: everything people do in Word, Notion, Obsidian and other note/file/text editors. Unchanged. | [Domains/Notes/Notes.md](Domains/Notes/Notes.md)                           |
| **Views**                            | Current domain | Grows into the main stage. Content from any connected tool becomes a surface the user shapes. The user should never need to switch to the source app.                                                       | [Domains/Views/Views.md](Domains/Views/Views.md)                           |
| **Calendar**                         | Current domain | Events, recurrence, event types, saved calendar views, ICS import, deadlines. Unchanged.                                                                                                                    | [Domains/Calendar/Calendar.md](Domains/Calendar/Calendar.md)               |
| **Agents**                           | Current domain | Bring-your-own harness, model and credentials, agent roles, chat, sessions. Agents share the same tools as the user. Agents earn permissions.                                                               | [Domains/Agents/Agents.md](Domains/Agents/Agents.md)                       |
| **Workspace**                        | Current domain | A user's folder, files, repositories, providers, routes, recovery, app API. Solo or shared: several people can share a workspace, and a person can belong to several workspaces.                            | [Domains/Workspace/Workspace.md](Domains/Workspace/Workspace.md)           |
| **Permissions**                      | Current domain | Who can do what, set and fully customised by the user. One approval covers one thing only, even inside the same domain. Agents earn permissions, not have them outright.                                    | [Domains/Permissions/Permissions.md](Domains/Permissions/Permissions.md)   |
| **App shell / core building blocks** | Current domain | The app provides the core building blocks. The user shapes almost everything else. The shell is the frame every surface sits in.                                                                            | [Screens/Shell.md](Screens/Shell.md), [Design/Design.md](Design/Design.md) |

### Future domains

| Domain                     | Status        | Intent (surface level)                                                                                                                                                                                                                                    | Doc                                                                                                                                  |
| -------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Connections**            | Future domain | Integrate and connect digital tools, the way AI apps connect tools through Composio. Users and agents share the same tools. Connected content lives inside Agent OS in fully customisable views; the user should never need to switch to the main source. | [Domains/Connections/Connections.md](Domains/Connections/Connections.md)                                                             |
| **Marketplace**            | Future domain | Carries views, canvases, workflows, agent roles, starter workspaces, customisations and extensions.                                                                                                                                                       | [Domains/Marketplace/Marketplace.md](Domains/Marketplace/Marketplace.md)                                                             |
| **Extensions**             | Future domain | Code extensions. Local extensions are fully custom. Cloud extensions may not be realistic; this is **open** (OQ-43).                                                                                                                                      | [Domains/Extensions/Extensions.md](Domains/Extensions/Extensions.md)                                                                 |
| **Notifications**          | Future domain | A small bubble and panel like Freebuff: unread count, list, clear all. Phone push, email digests, desktop alerts, and more channels to explore. One inbox for things waiting on the user: agent questions, approvals, mentions, failed workflows.         | [Domains/Notifications/Notifications.md](Domains/Notifications/Notifications.md)                                                     |
| **Approvals and Audit**    | Future domain | One approval covers one thing only. Agents earn permission. An activity record for agents and workflows.                                                                                                                                                  | [Domains/Approvals%20and%20Audit/Approvals%20and%20Audit.md](Domains/Approvals%20and%20Audit/Approvals%20and%20Audit.md)             |
| **Files and Sync**         | Future domain | A workspace can mix cloud and local files, and the two can be separated. Sync across devices. Local files of an online device show if enabled. Offline mode if enabled.                                                                                   | [Domains/Files%20and%20Sync/Files%20and%20Sync.md](Domains/Files%20and%20Sync/Files%20and%20Sync.md)                                 |
| **Billing and Usage**      | Future domain | Both: plans and usage on one bill, and bring-your-own keys or providers. The billing detail is **open** (OQ-45).                                                                                                                                          | [Domains/Billing%20and%20Usage/Billing%20and%20Usage.md](Domains/Billing%20and%20Usage/Billing%20and%20Usage.md)                     |
| **Onboarding and Lessons** | Future domain | A few questions about who the user is and what they use Agent OS for, then templates and guided setup. Small lessons throughout the app unless disabled. The app itself does not teach subjects; the AI-engineering wiki is sample data only.             | [Domains/Onboarding%20and%20Lessons/Onboarding%20and%20Lessons.md](Domains/Onboarding%20and%20Lessons/Onboarding%20and%20Lessons.md) |
| **Customisation**          | Future domain | Just about everything. The app provides the core building blocks; users customise themes, layout, navigation, panels, saved layouts and keyboard shortcuts. Customisations are shareable on the Marketplace. Depth is **open** (OQ-42).                   | [Domains/Customisation/Customisation.md](Domains/Customisation/Customisation.md)                                                     |
| **Search**                 | Future domain | Global search across everything, called Search.                                                                                                                                                                                                           | [Domains/Search/Search.md](Domains/Search/Search.md)                                                                                 |
| **Account and Profile**    | Future domain | The user's account and profile.                                                                                                                                                                                                                           | [Domains/Account%20and%20Profile/Account%20and%20Profile.md](Domains/Account%20and%20Profile/Account%20and%20Profile.md)             |
| **Support and Feedback**   | Future domain | Support and feedback for users.                                                                                                                                                                                                                           | [Domains/Support%20and%20Feedback/Support%20and%20Feedback.md](Domains/Support%20and%20Feedback/Support%20and%20Feedback.md)         |
| **History and Restore**    | Future domain | Version history and restore.                                                                                                                                                                                                                              | [Domains/History%20and%20Restore/History%20and%20Restore.md](Domains/History%20and%20Restore/History%20and%20Restore.md)             |
| **Publishing**             | Future domain | Public pages and sites. Publish docs to the web. Open: what gets published and who can view it (OQ-51).                                                                                                                                                   | [Domains/Publishing/Publishing.md](Domains/Publishing/Publishing.md)                                                                 |
| **Forms**                  | Future domain | Build a form and collect answers into a view. Open: answers from people outside the workspace.                                                                                                                                                            | [Domains/Forms/Forms.md](Domains/Forms/Forms.md)                                                                                     |
| **Capture**                | Future domain | A web clipper and quick capture from the browser or phone. Scan and voice input go into notes.                                                                                                                                                            | [Domains/Capture/Capture.md](Domains/Capture/Capture.md)                                                                             |
| **Analytics**              | Future domain | Page views, workspace usage stats and dashboards.                                                                                                                                                                                                         | [Domains/Analytics/Analytics.md](Domains/Analytics/Analytics.md)                                                                     |
| **Admin and Security**     | Future domain | The admin layer above Permissions: SSO, user provisioning, domain claims and data controls. Its own domain, separate from Permissions.                                                                                                                    | [Domains/Admin%20and%20Security/Admin%20and%20Security.md](Domains/Admin%20and%20Security/Admin%20and%20Security.md)                 |
| **Import and Migration**   | Future domain | Bring a whole workspace in from other tools like Notion, Obsidian, Evernote and Word.                                                                                                                                                                     | [Domains/Import%20and%20Migration/Import%20and%20Migration.md](Domains/Import%20and%20Migration/Import%20and%20Migration.md)         |
| **Meetings**               | Future domain | Recording, transcripts and AI meeting notes.                                                                                                                                                                                                              | [Domains/Meetings/Meetings.md](Domains/Meetings/Meetings.md)                                                                         |
| **Workflows**              | Future domain | n8n-style user-set automations made of triggers and actions. Whatever the user sets. Visual wiring lives on the deferred Canvas feature and is accessible throughout the workspace. Renamed from Flows.                                                   | [Domains/Workflows/Workflows.md](Domains/Workflows/Workflows.md)                                                                     |
| **Backups and Transfers**  | Future domain | Backups and transfers of data.                                                                                                                                                                                                                            | [Domains/Backups%20and%20Transfers/Backups%20and%20Transfers.md](Domains/Backups%20and%20Transfers/Backups%20and%20Transfers.md)     |
| **Export**                 | Future domain | Exporting content out of Agent OS. Stays separate from Import and Migration.                                                                                                                                                                              | [Domains/Export/Export.md](Domains/Export/Export.md)                                                                                 |
| **Browser**                | Future domain | An internal browser for apps inside Agent OS. General web browsing only where needed, such as displaying builds. Exact scope is **open** (OQ-48).                                                                                                         | [Domains/Browser/Browser.md](Domains/Browser/Browser.md)                                                                             |
| **Images**                 | Future domain | Image handling in Agent OS. Exact scope is **open** (OQ-49).                                                                                                                                                                                              | [Domains/Images/Images.md](Domains/Images/Images.md)                                                                                 |
| **Storage**                | Future domain | Storage management. Open: how Storage and Files and Sync divide (OQ-47).                                                                                                                                                                                  | [Domains/Storage/Storage.md](Domains/Storage/Storage.md)                                                                             |
| **Instances**              | Future domain | VPS management, servers and related hosting. Scope is **open** (OQ-50).                                                                                                                                                                                   | [Domains/Instances/Instances.md](Domains/Instances/Instances.md)                                                                     |

### Deferred

| Feature    | Status   | Intent (surface level)                                                                                                                            | Doc                                    |
| ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| **Canvas** | Deferred | Visual wiring for Workflows. It is accessible throughout the workspace. Topology and cards as described before stay parked until it is revisited. | [Deferrals.md](Deferrals.md) §1 and §3 |

## Feature research

Each covered domain has a Feature Research doc. These are surface-level
catalogues of features and workflows from current products: what a feature
does, how it behaves, the workflow it shows, and a reference link. Research
does not set scope or build order; the owner decides.

Current domains:

- [Views Feature Research](Domains/Views/Feature%20Research.md)
- [Calendar Feature Research](Domains/Calendar/Feature%20Research.md)
- [Agents Feature Research](Domains/Agents/Feature%20Research.md)
- [Permissions Feature Research](Domains/Permissions/Feature%20Research.md)

Future domains:

- [Account and Profile Feature Research](Domains/Account%20and%20Profile/Feature%20Research.md)
- [Admin and Security Feature Research](Domains/Admin%20and%20Security/Feature%20Research.md)
- [Analytics Feature Research](Domains/Analytics/Feature%20Research.md)
- [Approvals and Audit Feature Research](Domains/Approvals%20and%20Audit/Feature%20Research.md)
- [Backups and Transfers Feature Research](Domains/Backups%20and%20Transfers/Feature%20Research.md)
- [Billing and Usage Feature Research](Domains/Billing%20and%20Usage/Feature%20Research.md)
- [Browser Feature Research](Domains/Browser/Feature%20Research.md)
- [Capture Feature Research](Domains/Capture/Feature%20Research.md)
- [Connections Feature Research](Domains/Connections/Feature%20Research.md)
- [Customisation Feature Research](Domains/Customisation/Feature%20Research.md)
- [Export Feature Research](Domains/Export/Feature%20Research.md)
- [Extensions Feature Research](Domains/Extensions/Feature%20Research.md)
- [Files and Sync Feature Research](Domains/Files%20and%20Sync/Feature%20Research.md)
- [Forms Feature Research](Domains/Forms/Feature%20Research.md)
- [History and Restore Feature Research](Domains/History%20and%20Restore/Feature%20Research.md)
- [Images Feature Research](Domains/Images/Feature%20Research.md)
- [Import and Migration Feature Research](Domains/Import%20and%20Migration/Feature%20Research.md)
- [Instances Feature Research](Domains/Instances/Feature%20Research.md)
- [Marketplace Feature Research](Domains/Marketplace/Feature%20Research.md)
- [Meetings Feature Research](Domains/Meetings/Feature%20Research.md)
- [Notes Feature Research](Domains/Notes/Feature%20Research.md)
- [Notifications Feature Research](Domains/Notifications/Feature%20Research.md)
- [Onboarding and Lessons Feature Research](Domains/Onboarding%20and%20Lessons/Feature%20Research.md)
- [Publishing Feature Research](Domains/Publishing/Feature%20Research.md)
- [Search Feature Research](Domains/Search/Feature%20Research.md)
- [Storage Feature Research](Domains/Storage/Feature%20Research.md)
- [Support and Feedback Feature Research](Domains/Support%20and%20Feedback/Feature%20Research.md)
- [Workflows Feature Research](Domains/Workflows/Feature%20Research.md)

Deferred:

- [Canvas Feature Research](Domains/Canvas/Feature%20Research.md)

Notes: [Notes Feature Research](Domains/Notes/Feature%20Research.md) (2026-12-18).

## How domains relate

- A **workspace** holds the user's folder and members. A workspace can be solo
  or shared, and a person can belong to several workspaces.
- **Permissions** control who can do what inside a workspace and in each note.
  The user sets them and fully customises them. One approval covers one thing
  only, even inside the same domain.
- **Notes** are the core content. **Views** grow into the main stage, where
  content from any connected tool becomes a surface the user shapes.
- **Agents** work inside the workspace. They share the user's tools and earn
  permissions, not have them outright.
- **Connections** bring tools and their content in. **Workflows** wire
  triggers and actions. **Notifications** and **Approvals and Audit** cover what waits on
  the user and what was done.
- **Files and Sync** moves work between devices and between cloud and local
  files. **History and Restore** keeps versions.
- **Customisation** and **Marketplace** sit across everything: the app
  provides the core building blocks and the user shapes almost everything else.
- **Onboarding and Lessons**, **Search**, **Billing and Usage**, **Account and
  Profile** and **Support and Feedback** are app-wide services.
- **Import and Migration** brings a whole workspace in. **Export** sends
  content out and stays separate from it. **Backups and Transfers**, **Storage**
  and **Files and Sync** cover where data lives and moves. **History and
  Restore** keeps versions.
- **Publishing** puts pages on the web. **Meetings** and **Capture** bring
  recordings, transcripts, scans and voice into notes. **Forms** collects
  answers into a view. **Images** covers image handling.
- **Admin and Security** sits above Permissions: SSO, user provisioning, domain
  claims and data controls. **Workflows** covers n8n-style user-set automations,
  renamed from Flows. **Browser** and **Instances** cover in-app browsing and
  hosting.

Each current domain doc keeps its own flows. User stories that cross domains
live in [User Journeys](User%20Journeys/User%20Journeys%20Map.md). Central open
questions live in [Open-Questions.md](Open-Questions.md). The v0.0.2 product
facts (old `docs/product.md`) live in [Vision.md](Vision.md) with status
labels; the visual direction lives in [Design](Design/Design.md).
