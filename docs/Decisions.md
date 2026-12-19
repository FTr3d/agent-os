# Decisions

This file records decisions. A decision is not settled just because code does it
today. Each entry needs **a date, the decision, why, and a status**.

Status values:

- **Decided** — the owner chose it. It stands until a new decision replaces it.
- **Open** — a question that needs an owner decision. Do not build on it yet.
- **Superseded** — an old decision that no longer applies.

## The rule

Every new decision gets a row in the table below, or a short section with the
four fields: date, decision, why, status. If a past implementation conflicts
with the new direction, label it **Open** or **Superseded**. Do not present an
agent's choice as the owner's decision.

## Owner decisions

These are the owner's own choices so far. Their dates were not recorded; they
were carried into this file on 2026-12-18.

| Date         | Decision                                                                           | Why                                                                                                                                    | Status  |
| ------------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| not recorded | Use **Impeccable**                                                                 | Owner's choice.                                                                                                                        | Decided |
| not recorded | Use **Animate UI**                                                                 | Owner's choice for animated primitives.                                                                                                | Decided |
| not recorded | Use **shadcn MCP**                                                                 | Owner's choice for shadcn components.                                                                                                  | Decided |
| not recorded | Make CI required on GitHub, but add only **CodeQL** so far (not the full pipeline) | Owner's choice. The Actions workflows in the repo were written by agents and are a current implementation fact, not an owner decision. | Decided |
| not recorded | Use **Vercel** for previews                                                        | Owner's choice.                                                                                                                        | Decided |

## New direction (owner intent)

| Date       | Decision                                                                                                                                                                                                                                                                                                                                                             | Why                                                                                                                            | Status                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 2026-12-18 | Agent OS is a public, bring-your-own-harness workspace. Anyone can bring their own agent, model and folder.                                                                                                                                                                                                                                                          | The owner settled this direction for the next product change.                                                                  | Decided                                                                                         |
| 2026-12-18 | Hermes is one optional connectable agent, not the backend.                                                                                                                                                                                                                                                                                                           | The user picks the harness.                                                                                                    | Decided                                                                                         |
| 2026-12-18 | Users define agent roles. Agents share the user's workspace abilities within permissions.                                                                                                                                                                                                                                                                            | Lets each user shape their agents in their own workspace.                                                                      | Decided                                                                                         |
| 2026-12-18 | Support multiuser workspaces and notes, with per-note permissions and custom roles.                                                                                                                                                                                                                                                                                  | Teams share a workspace. Owner wants Notion-like control, friendlier than Google Admin.                                        | Decided                                                                                         |
| 2026-12-18 | Long-term: hosted SaaS, maintained open-source code, browser and native apps (Linux, Windows, macOS, Android, iOS).                                                                                                                                                                                                                                                  | Owner's long-term goals. Not needed for the first build.                                                                       | Decided                                                                                         |
| 2026-12-18 | Plan in detail and update docs before code changes.                                                                                                                                                                                                                                                                                                                  | Requirements arrive in waves. Coding agents need clear direction.                                                              | Decided                                                                                         |
| 2026-12-18 | Build the Notes mockup before other code changes.                                                                                                                                                                                                                                                                                                                    | The current Notes UX gap makes the build unusable for daily notes. The mockup tests the core experience and split panes first. | Decided                                                                                         |
| 2026-12-18 | Notes scope rule: "if i can do it in word, notion, obsidian or any other note/file/text editor i want it to be able to do it in the app". The scope is everything; build order is open (OQ-38).                                                                                                                                                                      | The user should not lose features they know from other editors.                                                                | Decided (scope); Open (order)                                                                   |
| 2026-12-18 | Native files are what they are; the app opens any file; new files default to Markdown. Links become path routes inside the workspace. Markdown links must resolve as usable wikilinks in Obsidian too. `.txt` files allow the same links inside Agent OS. No permanent label on those links.                                                                         | Owner settled the file and link rules.                                                                                         | Decided                                                                                         |
| 2026-12-18 | Show a small side popup or bubble once when a user first creates a link in a file type whose links do not resolve outside Agent OS.                                                                                                                                                                                                                                  | Owner wants a warning once, not a permanent label.                                                                             | Decided (to show once); Open (per user or per file type, OQ-35)                                 |
| 2026-12-18 | The scope of v0.1.0 is open and gets decided later, after plans, mockups and designs for a big chunk of the product exist.                                                                                                                                                                                                                                           | FTr3d wants a base to pick what v0.1.0 should really look like. No acceptance bar is set now.                                  | Open                                                                                            |
| 2026-12-18 | Users must be able to fully customise the interface: look, density, layout and similar. This is partly about Notes, and applies to the whole app.                                                                                                                                                                                                                    | Owner direction. Full customisation is a product requirement, not only a Notes feature.                                        | Decided (direction); Open (depth, OQ-42)                                                        |
| 2026-12-19 | The surface-level domain map adds future domains: Connections, Workflows, Marketplace, Extensions, Notifications, Approvals and Audit, Files and Sync, Billing and Usage, Onboarding and Lessons, Customisation, Search, Account and Profile, Support and Feedback, and History and Restore. Canvas stays deferred.                                                  | FTr3d wants a base map of every future domain so the bulk is not forgotten. No specs, build order or v0.1.0 cut yet.           | Decided (direction)                                                                             |
| 2026-12-19 | Users and agents share the same tools. Connected content lives inside Agent OS in fully customisable views, so the user never needs to switch to the main source app.                                                                                                                                                                                                | Owner answers from the domain mapping Q&A.                                                                                     | Decided (direction)                                                                             |
| 2026-12-19 | Views grows into the main stage. A workspace can be solo or shared, and a person can belong to several workspaces.                                                                                                                                                                                                                                                   | Owner answers from the domain mapping Q&A.                                                                                     | Decided (direction)                                                                             |
| 2026-12-19 | Permissions are set and fully customised by the user. One approval covers one thing only, even inside the same domain. Agents earn permissions; they do not have them outright.                                                                                                                                                                                      | Owner answers from the domain mapping Q&A.                                                                                     | Decided (direction); Open (how agents earn permissions, OQ-44)                                  |
| 2026-12-19 | Local extensions are fully custom. Cloud extensions may not be realistic. Billing includes plans and usage on one bill, plus bring-your-own keys or providers.                                                                                                                                                                                                       | Owner answers from the domain mapping Q&A.                                                                                     | Decided (local extensions, billing intent); Open (cloud extensions OQ-43, billing detail OQ-45) |
| 2026-12-19 | Add these future domains to the surface map: Publishing, Forms, Capture, Analytics, Admin and Security (its own domain above Permissions), Import and Migration, Meetings, Workflows, Backups and Transfers, Export (separate from Import and Migration), Browser, Images, Storage and Instances. Do not add Collaboration and Review or Language and Accessibility. | FTr3d picked more future domains for the base map. No specs, build order or v0.1.0 cut yet.                                    | Decided (direction)                                                                             |
| 2026-12-19 | Workflows was first kept separate from the Flows domain.                                                                                                                                                                                                                                                                                                             | FTr3d first named Workflows separately from Flows, then answered OQ-46.                                                        | Superseded (Flows is renamed to Workflows)                                                      |
| 2026-12-19 | Flows is renamed to Workflows. They are the same domain: n8n-style user-set automations made of triggers and actions, wired on the deferred Canvas.                                                                                                                                                                                                                  | FTr3d answered OQ-46. The domain is now Workflows.                                                                             | Decided                                                                                         |
| 2026-12-19 | Browser, Images and Instances are domains with an open scope. Storage and Files and Sync need a clear divide.                                                                                                                                                                                                                                                        | Owner answers from the domain mapping Q&A.                                                                                     | Decided (domains); Open (scope OQ-47, OQ-48, OQ-49, OQ-50)                                      |

## Old decisions from before 2026-12-18

The old `docs/notes/decisions.md` had no dates and no author. These were written
by earlier agents. Each is a **current implementation fact** unless labelled
otherwise. None of them is an owner product decision.

### Product continuity

- **Date:** not recorded (before 2026-12-18).
- **Decision:** This is the first working vertical slice of a continuing
  Git-ready app. UI, shared services and tests replace an earlier visual-only
  approach. No monolithic reference HTML ships.
- **Why (as written then):** Build one working slice that keeps growing.
- **Status:** **Open** — it is an implementation fact, not an owner decision.
  Review it when the build plan is set.

### Storage and future authority

- **Date:** not recorded (before 2026-12-18).
- **Decision:** Plain files are authoritative; tasks and trash are local JSON
  metadata. Today's `data/workspace` is disposable development storage, not the
  user's folder. Canonical X was assumed to be hosted on the user's future VPS.
  `/api` is unversioned during starter development; version it before external
  agents rely on it.
- **Why (as written then):** Keep one service rule for UI and agents.
- **Status:** **Open** — the "one VPS" and "single folder" assumptions need a
  new decision under the hosted SaaS and bring-your-own-folder direction. The
  "plain files are authoritative" part fits the new direction but is not yet
  confirmed by the owner. The API versioning note is a current fact.

### Runtime

- **Date:** not recorded (before 2026-12-18).
- **Decision:** "Hermes remains sole remote agent runtime." `WorkAdapter` is an
  explicit boundary; only `SimulatedWorkAdapter` is installed. Real Hermes task
  identity and sync need a separate decision.
- **Why (as written then):** Keep one runtime while the app was a prototype.
- **Status:** **Open** — conflicts with the new direction (Hermes is one
  optional agent). Needs a new decision on agent drivers and harness support.
  `SimulatedWorkAdapter` is still a current code fact.

### Concurrency and recovery

- **Date:** not recorded (before 2026-12-18).
- **Decision:** One-process serialization plus content-hash revisions protect
  sequential and concurrent API operations. This is not a guarantee against
  hostile local filesystem writers or multiple processes. Replacement writes
  are atomic but have no journal or fsync guarantee. Rename, trash and restore
  have documented crash windows. Journaling, audit actors/scopes, operation IDs
  and real locks must come before external writers. Backups are a separate
  deployment gate.
- **Why (as written then):** Keep a single-user file app safe enough to use.
- **Status:** **Open** — these are implementation facts. Multiuser and hosted
  use will need new decisions for locks, audit actors and backups.

### Projects surface

- **Date:** not recorded (before 2026-12-18; remembered from an earlier plan).
- **Decision:** Projects were an outcome layer over existing work, with local
  JSON metadata, loose links, archive and no cascade delete.
- **Why (as written then):** Group tasks and notes without a second store.
- **Status:** **Superseded** — the Projects surface was removed from the UI by a
  breaking commit (`b09af1e`, see [Deferrals](Deferrals.md)). The `/api/projects`
  routes still exist and are a current implementation fact. The old "no
  hardcoded Task Board" direction now goes further: views are user-created (see
  [Views](Domains/Views/Views.md)).

### UI composition and visual direction

- **Date:** not recorded (before 2026-12-18).
- **Decision:** Operate mode with Command/Inspect for notes. Stable left
  navigation, explicit work queues, split-pane note editing. Black/white neutral
  surfaces with restrained blue action and purple context accents. Semantic
  green/amber/red only for status. Local system fonts, no remote fonts or CDN.
- **Why (as written then):** A precise operational tool, not a marketing page.
- **Status:** **Open** — this is the current look, not a settled visual
  direction. A new visual direction is under discussion. See
  [Design](Design/Design.md) and [Open-Questions.md](Open-Questions.md).
