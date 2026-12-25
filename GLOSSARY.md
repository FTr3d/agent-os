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

**Agent and user parity**:
A hard requirement for the repository: anything a person can do in the app, an agent can do through tools, inside its permissions and scope (D-98).
_Avoid_: —

**Personal agent**:
An **agent** connection that belongs to one person's account. It acts with that person's access, and the person can set limits for it. Personal agent chats are private to their owner.
_Avoid_: private agent, my agent

**Workspace agent**:
An **agent** connection that belongs to a **workspace**. An owner, an admin or a custom role with the right permission gives it a role and a scope. Inside the scope it acts without asking; outside the scope it must ask. Any member can chat with it, and its chats are visible to members who can see the **activity record**.
_Avoid_: team bot

**Agent helper**:
A ready-made **agent** setup (for example notes, research, coding or writing) that works out of the box. A person can change its instructions, model and tools. Sharing a helper copies its setup as a template without models, keys or logins, so the receiver's copy uses the receiver's own model and login.
_Avoid_: assistant, bot

**Skill**:
An optional pack of extra instructions for an **agent**. A **skill** adds no access by itself.
_Avoid_: —

**Workspace**:
A place for a person or a group to keep notes and files and to work with **agents**. A **workspace** belongs to one or more people, and a person can be in several.
_Avoid_: account, project, vault

**Cloud notes**:
Notes kept in a folder that lives in Agent OS's cloud storage. They are real files, and the web app reads and writes them directly. Every **workspace** has one cloud folder and can add local folders, such as Google Drive, Dropbox, GitHub or a folder on a computer.
_Avoid_: —

**Cloud folder**:
The folder in Agent OS cloud storage that every **workspace** has. It holds real files, and the web app reads and writes them directly (D-19).
_Avoid_: cloud drive, workspace folder

**Local folder**:
A folder from an outside drive, repo or computer that a **workspace** connects and syncs, such as Google Drive, Dropbox, GitHub or a folder on a computer (D-19, D-30). Local folders stay on their own drive.
_Avoid_: connected folder, external folder

**Default folder**:
The folder where a person's new notes and events go when they do not choose a folder: the workspace default folder or the person's own default, starting at the cloud folder root (D-119).
_Avoid_: —

**Note**:
A single Markdown file in a workspace folder. The name of a note is its file name without `.md` (for example `Launch plan.md` is "Launch plan"). Fields sit at the top as front matter; links, tags and attachments live in or beside the file. A **task** is an app record with fields, not a note (D-132).
_Avoid_: doc, document

**Editor**:
The domain and app area where people edit notes and any other text or code files (D-91, D-101). Markdown notes are the standard format (D-91).
_Avoid_: —

**Source editor**:
The plain text editor in Agent OS for text and code files that are not Markdown notes: raw text with colors by file type, line numbers and find (D-109). Markdown notes use the rich editor with a source toggle (D-64).
_Avoid_: code editor, raw mode

**Live collaboration**:
People editing the same item together in real time: who is present, cursors, selections, live updates, and live agent presence and diffs. In the base product (D-96). Presence follows access and each person can hide it (D-108). The cost is **Open**.
_Avoid_: co-editing, real-time sync

**Front matter**:
The block of `key: value` lines at the top of a Markdown note. It stores the note's fields (for example `status: todo` and `due: 2026-12-22`) so any editor or IDE shows and edits them.
_Avoid_: metadata header

**Properties panel**:
The list of a note's front matter fields shown at the top of the rich editor: one row per field with the field name and a value control, like Notion page properties (D-111). Changes update the front matter in the file (D-38).
_Avoid_: metadata editor, attributes

**Task**:
An app record with fields, such as status and due date, and a body, opened in its own task view in the app. A quick checkbox line in any note links to it: the task is the source, and the line, board and calendar read status from it (D-132, D-133).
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
A note people write on an item, such as a **task**, note, event, folder or database row. Comments, threads and resolved state live in Agent OS data, not in the file. **Agents** can read, reply and resolve them like people, inside scope.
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
A link between notes written with double brackets, like `[[Pricing]]`, that shows the note name in the text and editor. Agent OS keeps the path in the background and supports both wiki links and standard Markdown links (D-62, D-102).
_Avoid_: backlink

**Attachment**:
A file or image attached to a note. Agent OS copies it into the workspace folder and links it with a standard Markdown link: by default an `attachments/` folder at the top of the folder that holds the note, or a standard folder a person sets, or beside the note (D-68, D-99).
_Avoid_: upload, media

**Template**:
A note used as a starting point for a new note. People can set a template folder, or pick any file as a template from a menu or command, and use it again whenever they want. Templates can hold simple placeholders like `{{title}}`, `{{date}}` and `{{time}}`. Agents can use templates through a template tool (D-69, D-97).
_Avoid_: blueprint, skeleton

**Connection**:
A link between Agent OS and an outside tool or account. People and agents use the same connection inside permissions. Open standards come first, with plugins for tools that need extra setup. A connection belongs to one person or to a workspace (D-177).
_Avoid_: integration (when the connection itself is meant)

**Activity record**:
The history each workspace keeps of agent runs, tool actions, approvals, file changes and sharing changes, with who or what did each one. Filters work per item. **Agents** can read it when the person or role they act for can see it.
_Avoid_: audit log, activity log

**Workflow**:
A saved automation with a trigger, steps and actions, built in the workflow builder. A workflow can start agents; agent steps follow the agent's scope and approvals.
_Avoid_: automation (alone), pipeline

**Open standard**:
A public set of rules that many tools agree to follow, so **Agent OS** can talk to them without a special connector. Examples include OpenAI-style model APIs and MCP (Model Context Protocol) for agent tools and data.
_Avoid_: protocol (when the plain idea is meant)

**Agent run**:
One piece of work by an **agent**, started by a person, a schedule or a trigger. An **agent run** follows the agent's scope and approvals. An unattended run that needs approval pauses and waits.
_Avoid_: job, session

**Trigger**:
An event that starts an **agent run**, such as a new comment, a new file in a folder, a new mail, or an outside event through a **plugin**.
_Avoid_: event (alone)

**Plugin**:
A small add-on that teaches **Agent OS** to talk to an **agent**, model or tool that does not follow an open standard, or that needs extra setup, or that adds tools, code or UI pieces to the app. Plugins are the one kind of add-on. Plugins live in an open community directory. A reviewed plugin shows an "Official plugin" label and is listed first; others show a "Community" label and a safety note. A plugin lists what it needs before install, and a person approves it (D-178). Plugins include what the old map called **Extensions** (D-80).
_Avoid_: extension

**Sharing library**:
One place to find and share ready-made things for **Agent OS**: view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates, forms, plus the plugin directory (D-183). Where an item can be a real file, adding it copies real files into the workspace. Also called the Marketplace in old docs.
_Avoid_: store, app store

**Webhook**:
A message that one tool sends to another tool's web address when something happens. Workflows can call outside tools through plugins and webhooks (D-71). Outgoing webhooks send chosen events to a web address; incoming webhooks start a workflow or an agent run (D-186). The exact events, retry rules and signing are not decided yet.
_Avoid_: callback, hook

**Access key**:
A secret string that lets a script or outside tool act in **Agent OS** for a person or a **workspace**. A key never has more access than its maker, can be limited in scope and time, and can be turned off. Access keys are **Later**, outside the base product for now (D-81, D-185).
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
