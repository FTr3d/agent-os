# Outside tools

_This doc describes the Outside tools domain. Scope: Outside tool (D-81). Includes Browser, Instances and Support and feedback. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Outside tools owns the record of tools Agent OS does not build: a built-in browser, server and hosting management (Instances), and a help desk or feedback system (Support and feedback). It lists how people connect them through plugins or open standards (D-44, D-73) and what stays an **Idea**. It does not own plugins and connections themselves (Connections and plugins), self-hosting Agent OS (D-16, D-48, D-88), comments and forms used inside a workspace (Comments and notifications, Views and databases), or agent tool choice (Agents). (D-267)

### Outside tools are not built by Agent OS
Outside tools are an **Outside tool** scope row (D-81): Agent OS does not build them. People use their own browser, servers and support tools, and connect them through plugins or open standards (D-44, D-73). (D-81, D-267)

### Browser
Agent OS does not build its own browser. People use their own browser beside Agent OS. Browser tools for agents (for example open page, click, screenshot) work through an outside browser tool or a plugin when connected (D-45, D-73). Previewing a local build beside notes stays an **Idea**. (D-268)

### Instances
Agent OS does not build server or hosting management. People use their own servers, VPS or hosting and connect them through plugins or open standards (D-73). Server panels, one-click deploy, domains, DNS, certificates and agent deploy tools stay **Ideas**. Self-hosting Agent OS itself stays separate and first-class (D-88, D-272). (D-269)

### Support and feedback
Agent OS does not build a help desk, status page or feedback system for users. Teams use their own support tool and connect it through plugins or open standards (D-73), and use comments on items (D-33) and forms (D-78) for feedback inside a workspace. A help desk, feedback widget, help centre, status page and support agents stay **Ideas**. (D-270)

### Agents and outside tools
Outside tools are no special case for agents. An agent can use an outside browser, server or support tool only when that tool is connected and the agent has its tool (D-45), and every action follows the agent's scope, needs approval outside it and goes in the activity record (D-23, D-46, D-66). (D-271)

### Self-hosting stays separate from Instances
Self-hosting Agent OS stays first-class and free (D-16, D-48, D-88): official install docs and a short install path, the same full app, no paid gate. Managing someone else's servers stays an outside tool. (D-272)

### Feedback about Agent OS itself
Feedback about Agent OS itself reaches the team through outside channels (for example the open source repository for bugs and requests, and the hosted service's own support channel). Agent OS does not build a feedback widget in the app; a built-in feedback widget stays an **Idea**. (D-273)

## What it is not

- Not built by Agent OS (D-81, D-267).
- Not part of the core product (D-81).
- Not a browser or server manager or support desk that Agent OS builds; all stay **Ideas** or outside tools (D-268, D-269, D-270).
- Not self-hosting Agent OS (D-88, D-272).
- Not the same as comments on items (D-33) or forms from a database (D-78).
- Not automatic for agents. Agents use an outside tool only when it is connected and they have its tool (D-271).

## How people work in it

### Workflows

#### Workflow: Use a browser beside Agent OS (Outside tool)

- **Goal:** use web apps and test builds while working in Agent OS.
- **Steps:** keep Agent OS open in its app or tab; use your own browser for web apps and builds; if the browser tool follows an open standard or has a plugin, connect it in Agent OS (D-44, D-73, D-268); keep actions inside your permissions (D-271).
- **What good looks like:** your browser stays yours, and any connection shows in Agent OS.
- **Example:** Maya opens her pricing site in Chrome and keeps `Launch plan.md` open in Agent OS beside it.

#### Workflow: Manage a server from inside Agent OS (Idea — outside tool)

- **Goal:** a person creates or checks a server without leaving Agent OS.
- **Steps:** connect a hosting account or server; see instances, logs and status; run a deploy or restart with approval; check the result. **Open:** all of this, and server management stays an outside tool (D-269).
- **What good looks like:** credentials stay safe, and a person approves risky actions.
- **Example:** Sam connects a VPS and restarts the site from a panel beside the project notes.

#### Workflow: Use an outside support tool with Agent OS (Outside tool)

- **Goal:** a team answers user questions in its own support tool.
- **Steps:** pick a support tool; check whether it follows an open standard or has a plugin (D-44, D-73, D-270); connect it inside permissions; keep working in Agent OS and reply in the support tool.
- **What good looks like:** support stays in the tool the team chose, and any connection follows permissions.
- **Example:** a team uses its own help desk and links a ticket to a note by hand.

#### Workflow: Send feedback about Agent OS (Proposal on settled rules)

- **Goal:** report a bug or ask for a feature in Agent OS.
- **Steps:** open the open source repository for a bug or request, or use the hosted service's support channel (D-273); a self-hosted install uses the open repository; there is no feedback widget inside the app.
- **What good looks like:** feedback reaches the team through a channel people already use.
- **Example:** Maya files a bug in the repository with a short note and a screenshot.

### Guides

#### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-271).
3. Choose which tools each agent gets (D-45).
4. See [Connections and plugins](Connections-and-plugins.md) for the full base.

#### Guide: Run Agent OS on your own server

1. Follow the official install docs (D-88).
2. Use the short install path, for example a container or one command (D-88).
3. You get the same full app with no paid gate (D-88, D-272).
4. A self-hosted install sends nothing to the hosted service (D-89).

#### Guide: Give feedback on an item (Proposal on settled rules)

1. Open a note, task, event, folder, database row or canvas card.
2. Leave a comment or reply in a thread (D-33).
3. Resolve the thread when the point is settled (D-33).
4. Check the channels you turned on: in the app, email, push and desktop (D-43, D-201).

## How agents work in it

### Browser actions through an outside tool (Idea)
An agent opens pages, fills forms or checks a build in a browser through an outside browser tool or plugin, only when connected and with its tools (D-45, D-73, D-268, D-271). **Open:** whether Agent OS ever builds its own browser panel.

### Agents can manage servers through tools (Idea)
**Idea:** an agent deploys, restarts or reads logs on a server through tools, with approval for risky actions. **Open** (D-23, D-45, D-46, D-269).

### Agents can help with support work (Idea)
**Idea:** an agent drafts answers from workspace docs or sorts incoming feedback, inside permissions (D-23, D-45). **Open** (D-270).

### Scope, approvals and record
Agent actions with outside tools stay inside scope and approvals and go in the activity record. (D-23, D-46, D-66, D-271)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

No proposals.

## What is research

No research notes for this domain.

## What is an idea

- A browser panel inside Agent OS for apps and builds (D-268).
- Previewing a local build beside notes.
- Browser tools for agents, such as open page, click and screenshot.
- Logged-in sessions shared with a person's browser.
- A list of servers and VPS with status and logs (D-269).
- One-click deploy from a workspace folder or Git repo.
- Domains, DNS and certificates.
- A server panel beside notes and chats.
- Agent tools for deploy, restart and logs.
- A help desk or support inbox inside Agent OS (D-270).
- A feedback widget or form linked to a database (D-78).
- A help centre built from docs.
- A status page and incident updates.
- An agent that answers simple support questions from docs.
- A built-in feedback widget for Agent OS itself (D-273).

## Open questions

- Which outside tools to support first, and how they connect through plugins or open standards (D-44, D-73).
- How browser tools, server tools and support agents work through plugins when someone builds them (**Ideas**, D-268, D-269, D-270).
- Whether a built-in feedback widget for Agent OS is added later (**Idea**, D-273).
- Which of the listed Ideas stay listed if they are not built (**Open**).

## Research

None.
