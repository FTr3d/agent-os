# Connections

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-21._

## What it is

**Decided.** Outside tools connect through open standards first (for example MCP for agent tools and data, and open APIs) plus plugins for tools that need extra setup. Connected content shows in Agent OS, and people and agents use the same connection inside permissions (D-73).

Plugins live in an open community directory, with official plugins reviewed and labelled (D-44, D-50). Agents and models come from a short built-in list plus open standards and plugins (D-41). A new mail or an outside event through a plugin can start an agent run (D-51).

## What it is not

- Not native connectors only. Open standards come first, with plugins for the rest (D-73).
- Not a separate copy for agents. People and agents use the same connection inside permissions (D-73).
- Not only code. Plugins make setup easy without writing code (D-44).

## How people work in it

### Workflow: Connect Gmail and start an agent from new mail (Proposal)

- **Goal:** let an agent handle messages about a project.
- **Steps:** install the Gmail plugin from the directory (D-44); connect Maya's account; connected mail shows in Agent OS inside permissions (D-73); set a trigger "a new mail" for a workspace agent (D-51); the agent reads the mail inside its scope (D-23).
- **What good looks like:** Maya sees which connection an agent uses, and other people cannot use her connection.
- **Example:** a new mail from a customer starts the notes helper; the helper adds a note in `inbox/` (D-72) inside its scope.

### Workflow: Share a workspace connection (Proposal)

- **Goal:** a team uses one connected tool account.
- **Steps:** an admin connects a workspace account through a plugin or open standard (D-29, D-73); a workspace agent gets a role and scope that includes the connection (D-23); members see connected content inside their permissions (D-73).
- **What good looks like:** the connection is set up once, and permissions still decide who sees what.
- **Example:** the team connects a shared GitHub account. The coding agent works on connected files inside its scope.

### Guide: Add a connection (Proposal)

1. Open Settings → Connections.
2. Pick a tool from the built-in list, an open standard or a plugin (D-41, D-44, D-73).
3. Sign in to the outside account and choose what to share.
4. Pick what it can do: show content, write, or both. Permissions decide who can use it (D-73).
5. Test the connection.

## How agents work in it

- Agents use connections inside their scope and approvals (D-23, D-73).
- A connection can start an agent run through a trigger (D-51).
- Agent actions through a connection are recorded in the activity record (D-66).
- **Open:** whether a personal connection can be shared with a workspace agent, and how.

## What is decided

D-23, D-29, D-41, D-44, D-50, D-51, D-66, D-73. See [Decisions](../Decisions.md).

## What is proposed

- The Connections settings screen and connection details page.
- Scopes per connection: read, write, or both.
- Which plugins are featured in the directory first.

## What is research

Old Connections feature research describes other tools and MCP. It is not choices.

## What is an idea

- A marketplace of community plugins and connection templates.
- Local network tools connected through the helper app (D-42).

## Open questions

- Which connectors come first; permissions for shared accounts; how personal and workspace connections interact.
- How MCP servers are installed and updated; safety notes for plugins that ask for account access (D-44).
- How connection data is stored in a full database (D-40).

## Research

- [Connections feature research](../../research/connections/feature-research.md)
