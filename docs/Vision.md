# Vision

Agent OS is a **Personal Agent OS**: a public workspace where each person brings
their own agent, model and folder. The owner's wording for the feel:

> "The feel of an AI IDE like Codex, Claude Code, or OpenCode, with connected
> productivity tools those desktop apps don't natively provide."

## What Agent OS is

- **Public and open.** Anyone can use it with their own tools and their own
  files. It is not built for one person.
- **Bring your own agent harness.** A user can connect any agent they choose.
  Hermes is one optional connectable agent, not the backend.
- **Bring your own model and folder.** The model choice belongs to the user. The
  workspace is the user's own folder.
- **Users define agent roles.** A user decides what each agent role is for.
- **Agents share the user's workspace abilities within permissions.** An agent
  can read, propose or change notes and other workspace items only as far as
  the permissions allow.
- **Connected productivity tools.** Notes, views, calendar and more sit beside
  the agent chat. These are the tools that coding desktop apps do not provide
  natively.

## Long-term goals

These are the owner's long-term goals. They are not needed for the first build.

- A hosted service (SaaS).
- Open-source code that is maintained in public.
- Browser and native apps for Linux, Windows, macOS, Android and iOS.

## The v0.1.0 milestone

The scope of v0.1.0 is **open**. It gets decided later, after the plans,
mockups and designs for a big chunk of the product exist. The owner can then
pick what the first consumer release should really look like. There is no date.
The current Notes UX gap is the reason the Notes mockup comes first (see
[Domains/Notes/Notes.md](Domains/Notes/Notes.md)).

## Interface customisation

The owner set this direction: users must be able to fully customise the
interface. That covers the look, density, layout and similar things. This is
not only about Notes; it applies to the whole app. How deep customisation goes
is **open** (OQ-42). Do not draft visual directions here; that work happens
elsewhere.

## Who it is for

People who want an AI workspace with their own agent and their own files, and
who want notes, views and a calendar in the same place. Teams that share a
workspace are a core case: multiuser workspaces, shared notes and per-note
permissions are planned (see [Permissions](Domains/Permissions/Permissions.md)).

## What v0.0.2 is

v0.0.2 is an early prototype. It is **current implementation fact**, not
product direction.

- Notes is the only surface that got real work.
- Kanban and Chat are skeletons that hold ideas.
- Other utilities exist (see [Workspace](Domains/Workspace/Workspace.md)).
- Split panes have code in `src/components/notes/paneState.ts`, but nothing
  renders them.
- MCP client code exists in the backend, but no UI uses it.
- Session tabs stay in the app code.
- Auth is a single-user password gate. Agent policy is set per workspace with
  `read-only`, `propose` and `auto` tiers.
- Hermes is wired as the remote agent runtime. This conflicts with the new
  direction and needs a new decision (see [Decisions](Decisions.md)).

## Facts carried from the old product truth

The old `docs/product.md` was written by earlier agents for v0.0.2. These facts
are kept with a status. Do not read them as the new product direction.

| Old claim                                                                                                                                                | Status now                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "A private browser workspace… Built for one person, with multi-tenancy deferred. Hosted on a VPS; a phone client is expected to share the same account." | **Superseded.** The new direction is public, multiuser workspaces, hosted SaaS plus browser and native apps.                                                              |
| **Hermes** is the agent backend and execution host; session history is read-only ingestion; Agent OS owns its note and task stores.                      | **Open.** Hermes is one optional agent, not the backend. Read-only ingestion and app-owned stores are still current code facts.                                           |
| **X** is an ordinary Obsidian-compatible Markdown vault; Agent OS edits real files and nothing is copied into a second store.                            | **Current fact, fits the direction.** The owner settled that native files are what they are and Markdown stays valid in Obsidian.                                         |
| **Google Calendar** is the calendar authority, not yet connected.                                                                                        | **Open.** No live sync exists. Calendar auth and sync are open (OQ-20).                                                                                                   |
| **Surfaces:** Notes, Kanban and Chat — three surfaces, nothing else — plus Permissions, Recovery and Repositories utilities.                             | **Current v0.0.2 fact.** The new direction has no hardcoded Task Board; users create views. Additional utilities exist (see [Workspace](Domains/Workspace/Workspace.md)). |
| Hard constraint: demo mode must be labelled as sample data and never claim a real agent ran.                                                             | **Current rule.** Keep it.                                                                                                                                                |
| Hard constraint: never ship a control whose backend is missing; disable it and say why.                                                                  | **Current rule.** Keep it.                                                                                                                                                |
| Hard constraint: Notes references must stay valid in Obsidian; no app-only link syntax.                                                                  | **Settled by the owner (2026-12-18).** See file and link rules in [Notes](Domains/Notes/Notes.md).                                                                        |
| Hard constraint: single-user auth gate; stateless session cookie; revocation by rotating `AGENT_OS_PASSWORD` / `AGENT_OS_SECRET`.                        | **Open.** Must change with multiuser accounts (OQ-06).                                                                                                                    |

## Notes scope rule

The owner set the Notes scope:

> "if i can do it in word, notion, obsidian or any other note/file/text editor i
> want it to be able to do it in the app"

The scope is everything people do in Word, Notion, Obsidian and other note,
file and text editors. Build order is still open. See the capability areas and
the quality-of-life checklist in [Domains/Notes/Notes.md](Domains/Notes/Notes.md).

## Visual direction

Current look in v0.0.2: dark by default, light optional, near-black ink
surfaces, one violet accent, precision over decoration. This is the **current
implementation** look. A new visual direction is under discussion and is
**open**. See [Design](Design/Design.md).

## Status labels used in these docs

Every claim in these docs uses one of these labels:

| Label                        | Meaning                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| **Verified**                 | Covered by tests in the repo, or read in code and confirmed in the brief.                     |
| **Implemented but untested** | Code exists, but no test or evidence shows it works end to end.                               |
| **UI-only**                  | The control or view exists on screen with no working backend, or a backend exists with no UI. |
| **Idea**                     | Planned or proposed only. No code exists.                                                     |
| **Open**                     | A question the owner must answer. Not settled.                                                |
