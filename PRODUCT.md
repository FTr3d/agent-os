# Agent OS — product truth

A private browser workspace for daily priorities, scheduling, knowledge and
agent-assisted execution. Built for one person (the owner), with multi-tenancy
deferred. Hosted on a VPS; a phone client is expected to share the same account.

## Authoritative systems

- **Hermes** — agent backend and execution host. Session history is read-only
  ingestion; Agent OS owns its own note, task and project stores.
- **X** — an ordinary Obsidian-compatible Markdown vault. Agent OS edits real
  files; nothing is copied into a second store.
- **Google Calendar** — calendar authority, not yet connected.

## Surfaces

Today, Notes, Review, Projects, Kanban, Work (real), plus Calendar, Chat, Agents
and Jobs (labelled Soon until an integration exists), and the Permissions,
Recovery and Repositories utilities.

## Hard constraints

- Demo mode must be labelled as sample data and never claim a real agent ran.
- Never ship a control whose backend is missing: disable it and say why.
- Notes references must stay valid in Obsidian; no app-only link syntax.
- Single-user auth gate; the session cookie is stateless and revocation is by
  rotating `AGENT_OS_PASSWORD` / `AGENT_OS_SECRET`.

## Visual direction

Dark by default, light optional. Near-black ink surfaces, one violet→blue accent
for interaction, semantic red/amber/green only for status. Precision over
decoration: this is an Operate surface, so density, contrast and consistency win.
No kicker labels above headings, no nested cards, no gradient text, no side
stripes on rounded boxes.
