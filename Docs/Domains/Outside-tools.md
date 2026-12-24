# Outside tools

_This doc describes the Outside tools domain. Scope: Outside tool (D-81). Includes Browser, Instances and Support and feedback. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Outside tools are not built by Agent OS
Outside tools are an **Outside tool** scope row (D-81): Agent OS does not build them. People use their own browser, servers and support tools, and connect them through plugins or open standards (D-73).

### Browser (Idea)
A browser inside Agent OS for apps and builds. It is an idea only; no choice has been made.

### Instances (Idea)
People use their own servers, VPS or hosting and connect them through plugins or open standards (D-73). Servers, VPS and hosting inside Agent OS is an idea; no choice has been made. Self-hosting Agent OS itself is separate and first-class: official install docs and a short install path, the same full app, no paid gate (D-88).

### Support and feedback (Idea)
Support and feedback for Agent OS users: a help desk, feedback widget or status page. No choice exists to build it.

## What it is not

- Not built by Agent OS (D-81).
- Not part of the core product (D-81).
- Not decided. The scope is open.
- Not a browser that Agent OS builds by default (D-81).
- Not self-hosting Agent OS (D-88).
- Not the same as comments on items (D-33) or forms from a database (D-78).

## How people work in it

### Workflows

#### Workflow: Use a browser beside Agent OS (Outside tool)

- **Goal:** use web apps and test builds while working in Agent OS.
- **Steps:** keep Agent OS open in its app or tab; use your own browser for web apps and builds; if the browser tool follows an open standard or has a plugin, connect it in Agent OS (D-44, D-73); keep actions inside your permissions.
- **What good looks like:** your browser stays yours, and any connection shows in Agent OS.
- **Example:** Maya opens her pricing site in Chrome and keeps `Launch plan.md` open in Agent OS beside it.

#### Workflow: Manage a server from inside Agent OS (Idea — needs a decision)

- **Goal:** a person creates or checks a server without leaving Agent OS.
- **Steps:** connect a hosting account or server; see instances, logs and status; run a deploy or restart with approval; check the result. **Open:** all of this.
- **What good looks like:** credentials stay safe, and a person approves risky actions.
- **Example:** Sam connects a VPS and restarts the site from a panel beside the project notes.

#### Workflow: Use an outside support tool with Agent OS (Outside tool)

- **Goal:** a team answers user questions in its own support tool.
- **Steps:** pick a support tool; check whether it follows an open standard or has a plugin (D-44, D-73); connect it inside permissions; keep working in Agent OS and reply in the support tool.
- **What good looks like:** support stays in the tool the team chose, and any connection follows permissions.
- **Example:** a team uses its own help desk and links a ticket to a note by hand.

### Guides

#### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions.
3. Choose which tools each agent gets (D-45).
4. See [Connections and plugins](Connections-and-plugins.md) for the full base.

#### Guide: Run Agent OS on your own server

1. Follow the official install docs (D-88).
2. Use the short install path, for example a container or one command (D-88).
3. You get the same full app with no paid gate (D-88).
4. A self-hosted install sends nothing to the hosted service (D-89).

#### Guide: Give feedback on an item (Proposal on settled rules)

1. Open a note, task, event, folder or database row.
2. Leave a comment or reply in a thread (D-33).
3. Resolve the thread when the point is settled (D-33).
4. Check the channels you turned on: in the app, email, push and desktop (D-43).

## How agents work in it

### Browser actions through an outside tool (Idea)
An agent opens pages, fills forms or checks a build in a browser through an outside browser tool or plugin. **Open:** whether Agent OS builds its own browser. (D-45, D-73)

### Agents can manage servers through tools (Idea)
**Idea:** an agent deploys, restarts or reads logs on a server through tools, with approval for risky actions. **Open.** (D-23, D-45, D-46)

### Agents can help with support work
**Idea:** an agent drafts answers from workspace docs or sorts incoming feedback, inside permissions (D-23, D-45). **Open.**

### Scope, approvals and record
Agent actions stay inside scope and approvals and go in the activity record. (D-23, D-46, D-66)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

No proposals.

## What is research

No research notes for this domain.

## What is an idea

- A browser panel inside Agent OS for apps and builds.
- Previewing a local build beside notes.
- Browser tools for agents, such as open page, click and screenshot.
- Logged-in sessions shared with a person's browser.
- A list of servers and VPS with status and logs.
- One-click deploy from a workspace folder or Git repo.
- Domains, DNS and certificates.
- A server panel beside notes and chats.
- Agent tools for deploy, restart and logs.
- A help desk or support inbox inside Agent OS.
- A feedback widget or form linked to a database (D-78).
- A help centre built from docs.
- A status page and incident updates.
- An agent that answers simple support questions from docs.

## Open questions

- Whether Agent OS builds a browser panel, or keeps Browser an outside tool (D-81).
- If built: which browser engine, and how sessions and passwords stay safe.
- How an agent's browser actions stay in scope and need approval (D-23, D-46).
- How a browser panel works offline (D-59).
- Whether Agent OS manages servers, or keeps Instances an outside tool (D-81).
- Relation to self-hosting Agent OS (D-88).
- Which providers and protocols to support for servers.
- How server credentials are stored and kept safe.
- How agent actions stay in scope and need approval (D-23, D-46).
- Whether Agent OS builds any support tools, or keeps Support and Feedback an outside tool (D-81).
- Which outside tools to support, and how.
- How user feedback reaches the team and stays private.
- Who can see feedback, and how it fits permissions and plan limits (D-61).
- How an agent answers or sorts feedback safely (D-23, D-45).

## Research

None.
