# Agent OS

Agent OS is a personal workspace with an agent development environment side. People and agents share the same tools, files and pages.

## Language

**Agent OS**:
The product described in this repo. One place that joins an **agent development environment**, **personal knowledge tools** and workspace tools, so people and **agents** share the same tools, files and pages.
_Avoid_: AgentOS, AOS

**Agent development environment (ADE)**:
A tool where a person works hands-on with a coding **agent**, such as T3 Code. It is the developer side of **Agent OS**.
_Avoid_: AI editor, coding assistant (when the whole ADE is meant)

**Personal knowledge tool (PKM)**:
A tool for personal knowledge work: notes, links, views, backlinks and fast capture. Obsidian and Notion are examples. It is the knowledge side of **Agent OS**.
_Avoid_: note app (when the whole family is meant)

**Agent**:
A helper that uses a language model to do work for a person or a **workspace**. In **Agent OS**, an **agent** can be an outside agent tool that a person connects (with its own model and login) or Agent OS's own agent with a model the person brings.
_Avoid_: bot, assistant

**Personal agent**:
An **agent** connection that belongs to one person's account. It acts with that person's access, and the person can set limits for it.
_Avoid_: private agent, my agent

**Workspace agent**:
An **agent** connection that belongs to a **workspace**. An owner, an admin or a custom role with the right permission gives it a role and a scope. Inside the scope it acts without asking; outside the scope it must ask.
_Avoid_: team bot

**Agent helper**:
A ready-made **agent** setup (for example notes, research, coding or writing) that works out of the box. A person can change its instructions, model and tools. Advanced people can make new agents and share them as templates.
_Avoid_: assistant, bot

**Workspace**:
A place for a person or a group to keep notes and files and to work with **agents**. A **workspace** belongs to one or more people, and a person can be in several.
_Avoid_: account, project, vault

**Cloud notes**:
Notes kept in a folder that lives in Agent OS's cloud storage. They are real files, and the web app reads and writes them directly. Every **workspace** has one cloud folder and can connect extra folders, such as Google Drive, Dropbox, GitHub or a local folder on a computer.
_Avoid_: —

**Front matter**:
The block of `key: value` lines at the top of a Markdown note. It stores the note's fields (for example `status: todo` and `due: 2026-12-22`) so any editor or IDE shows and edits them.
_Avoid_: metadata header

**Task**:
A note with fields, such as status and due date. The task note is the source: a quick checkbox line in any note links to it, and the line, board and calendar read status from it.
_Avoid_: to-do item

**Calendar event**:
An entry on a calendar, stored as its own `.ics` file in the **workspace** folder. `.ics` is the calendar file format used by Apple Calendar, Google Calendar and Outlook. Notes can link to an event.
_Avoid_: appointment

**Database**:
A group of items with fields, shown as a table, board, list or calendar. A files-only **database** is built only from notes with fields (files). A full **database** can hold anything (notes, app rows, integration data and other records); each row can be a note file or an app record and shows which it is.
_Avoid_: table (when the whole database is meant)

**View**:
A saved set of rules over notes, tasks, databases and other sources. A **view** picks sources, filters, sort and a layout: list, table, board or calendar. It stores only the rules, not the items.
_Avoid_: saved filter (when a whole view is meant)

**Comment**:
A note people write on an item, such as a **task**, note, event, folder or database row. Comments, threads and resolved state live in Agent OS data, not in the file. **Agents** can read them through Agent OS.
_Avoid_: annotation

**Role**:
A named set of permissions in a **workspace**. Every **workspace** starts with four templates: owner, admin, editor and viewer. Workspaces can also make custom roles from custom permissions. A custom role can cover actions, chosen folders and per-item or per-field rules.
_Avoid_: rank, level

**Public link**:
A web address that lets anyone who has it open a shared note or folder without an account. Each link allows view, comment or edit.
_Avoid_: open link

**Helper app**:
A small background program on a person's computer that gives the web app access to local folders and runs local **agents**. The desktop app includes it, and a command-line version exists for servers.
_Avoid_: daemon, bridge, helper (alone)

**Tag**:
A label stored in a note's front matter (for example `tags: [launch]`) that groups notes across folders. Views and agents read tags.
_Avoid_: hashtag (when the front matter field is meant)

**Wiki link**:
A link between notes written with double brackets, like `[[Pricing]]`, that uses the note name. Agent OS supports both wiki links and standard Markdown links.
_Avoid_: backlink

**Attachment**:
A file or image attached to a note. Agent OS copies it into the workspace folder (for example `attachments/`) and links it with a standard Markdown link.
_Avoid_: upload, media

**Template**:
A note used as a starting point for a new note. People can set a template folder, or pick any file as a template when they want to use one.
_Avoid_: blueprint, skeleton

**Connection**:
A link between Agent OS and an outside tool or account. People and agents use the same connection inside permissions. Open standards come first, with plugins for tools that need extra setup.
_Avoid_: integration (when the connection itself is meant)

**Activity record**:
The history each workspace keeps of agent runs, tool actions, approvals, file changes and sharing changes, with who or what did each one. Filters work per item.
_Avoid_: audit log, activity log

**Workflow**:
A saved automation with a trigger, steps and actions, built in the workflow builder. A workflow can start agents; agent steps follow the agent's scope and approvals.
_Avoid_: automation (alone), pipeline

**Open standard**:
A public set of rules that many tools agree to follow, so **Agent OS** can talk to them without a special connector. Examples include OpenAI-style model APIs and MCP (Model Context Protocol) for agent tools and data.
_Avoid_: protocol (when the plain idea is meant)

**Agent run**:
One piece of work by an **agent**, started by a person, a schedule or a trigger. An **agent run** follows the agent's scope and approvals.
_Avoid_: job, session

**Trigger**:
An event that starts an **agent run**, such as a new comment, a new file in a folder, a new mail, or an outside event through a **plugin**.
_Avoid_: event (alone)

**Plugin**:
A small add-on that teaches **Agent OS** to talk to an **agent**, model or tool that does not follow an open standard, or that needs extra setup, or that adds tools, code or UI pieces to the app. Plugins are the one kind of add-on. Plugins live in an open community directory. A reviewed plugin shows an "Official plugin" label and is listed first; others show a "Community" label and a safety note. Plugins include what the old map called **Extensions** (D-80).
_Avoid_: extension

**Webhook**:
A message that one tool sends to another tool's web address when something happens. Workflows can call outside tools through plugins and webhooks (D-71). The exact events, retries and signing rules are not decided yet.
_Avoid_: callback, hook

**Access key**:
A secret string that lets a script or outside tool act in **Agent OS** for a person or a **workspace**. Not decided yet; see [Plugins](Docs/Domains/Plugins.md) (developer access).
_Avoid_: API token, password

**From the start**:
In a decision, this means the item belongs to the agreed base product. The item gets a place in the build order and ships before public launch. It does not mean Version 0.1 (D-79).
_Avoid_: shipping in v0.1, day one

**Version 0.1**:
The first working version of Agent OS: the smallest working slice of the base product. Its scope is not decided yet. Invited testers use the hosted service from Version 0.1 (D-84).
_Avoid_: MVP, v1

**Public launch**:
The point when the base product is done and hosted sign-up opens to everyone. Before public launch, invited testers use the hosted service from Version 0.1 (D-79, D-84).
_Avoid_: launch (alone), go-live

**Self-host**:
Running the open-source **Agent OS** code on a server a person or group controls. Self-hosting is free under AGPL 3.0 and first-class at public launch: official install docs and a short install path, the same full app, no paid gate (D-16, D-48, D-88).
_Avoid_: own server, private cloud

**Core**:
A Domain Map scope mark: the domain is part of the agreed base product and is built before public launch (D-81). Core does not mean Version 0.1.
_Avoid_: —

**Later**:
A Domain Map scope mark: the domain is planned after the base product (D-81).
_Avoid_: someday, backlog

**Outside tool**:
A Domain Map scope mark: **Agent OS** does not build it. People use another tool and connect it through **plugins** or open standards (D-81).
_Avoid_: integration, third party

**Drop**:
A Domain Map scope mark: the row is not a separate domain. Its scope is folded into another domain, or it is not in **Agent OS** (D-81).
_Avoid_: cut, removed
