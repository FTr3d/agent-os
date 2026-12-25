# Connections and plugins

_This doc describes the Connections and plugins domain. Includes the sharing library (the old Marketplace) and developer access. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Outside tools connect through open standards
Outside tools connect through open standards (for example MCP for agent tools and data, and open APIs), with plugins for tools that need extra setup. Connected content shows in Agent OS, and people and agents use the same connection inside permissions. (D-73)

### Connection setup
A connection is set up once in Settings → Connections, from the built-in list, an open standard or a plugin. A person signs in, picks what the connection can do (show content, write, or both) and tests it. An MCP server is added by its address. A person approves what the server can reach, and approves again if an update changes that. (D-41, D-73, D-177)

### Personal and workspace connections
A connection belongs to one person or to a workspace. A personal connection is seen and used only by its owner. A workspace connection is added by owners, admins and custom roles with the connection permission, and members use it inside their own permissions. A personal connection is not shared with a workspace agent; a team connects a workspace account instead. (D-138, D-177, D-175)

### Plugins and built-in connectors
Agents and models come from a short built-in list plus open standards and plugins. A new mail or an outside event through a plugin can start an agent run. (D-41, D-50, D-44, D-51)

### Plugins are the one kind of add-on
Plugins are the one kind of add-on (D-80). A plugin can connect Agent OS to outside tools, agents and models that need extra setup or do not follow an open standard, add tools for agents, or add code and UI pieces to the app (D-44, D-73, D-80, D-45). The built-in list covers common agents and model providers; more tools join through open standards and plugins (D-41).

### Plugins live in an open directory
Plugins live in an open community directory. Anyone can publish a plugin and list it. People install by link or from the directory. Safety notes are shown, and plugins are not reviewed before listing (D-44). A plugin can be submitted for review to become an "Official" plugin. The Agent OS team reviews official plugins against one public checklist: safety, limited permissions, clear data use, no secrets, works as shown. A pass shows the "Official" badge and lists the plugin first; updates to official plugins are reviewed before release. Other plugins show a "Community" label and a safety note. (D-50, D-181)

### Plugin permissions and setup
Every plugin lists its permissions, tools, triggers, shell slots and data use before install. The install page shows the label, the safety note and that list. A person approves the permissions before turning the plugin on, and the plugin gets only what the person approved. It uses connections owned by the person or the workspace and never gets raw keys. An update that adds a permission asks again. (D-160, D-175, D-178)

### Plugin install, update, remove and crash
People install a plugin from the directory or by link, and turn its tools, triggers and UI pieces on or off in Settings → Plugins. Updates install after a notice; community updates show what changed, and official updates are reviewed first. Removing a plugin stops its tools, triggers and UI at once and keeps the workspace content it made. If a plugin crashes or is removed during a run, the run stops, shows as failed in the activity record, and a person can retry. (D-44, D-50, D-179)

### What a plugin can change
A plugin can change only what Agent OS exposes: tools for agents, triggers, connections and UI in the shell slots. It cannot change the core shell layout, other plugins or a person's settings. It runs isolated, so one plugin cannot read another plugin's data or any key. (D-80, D-160, D-180)

### Where plugin and connection data lives
Connection settings, plugin settings and plugin data are Agent OS app data, with secrets stored separately. Secrets never show in chats, files, exports or the activity record. Plugin data can show as data rows in a full database, and export includes plugin data as readable files without secrets. (D-40, D-57, D-175, D-180)

### Where plugins help
Plugins help in five places: they can define tools for agents (D-45), start agent runs through triggers such as a new mail or an outside event (D-51), connect outside tools and accounts (D-73), let workflows call outside tools (D-71), and add code or UI pieces to the app (D-80).

### Code help goes through a plugin
Code help for the Editor (autocomplete, error marks and jump-to-definition) goes through a plugin, not the Editor base (D-109).

### The sharing library
The sharing library (the old Marketplace) belongs to the agreed base product (D-81, D-79). It holds view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates, forms, plus the plugin directory. Each item has a page with a title, description, pictures, the author, a version, what it needs and an Add button. (D-81, D-183)

Where an item can be a real file, adding it copies real files into the workspace (D-13, D-69). App data items are added as app data. Nothing carries keys, logins or personal data (D-169). A starter workspace is a bundle of folders, notes, views, workflows, helpers and templates with a small sample size. Items show a "Community" label by default, and a reviewed badge can be added for items that pass the same checklist as official plugins (**Proposal**). (D-183)

### Sharing library updates, removal and reports
Installed copies update only when a person chooses. Changed local files are never overwritten silently (D-52). A person can remove an item in one click and keeps the files already copied. Every item has a report button. Workspace owners and admins can block an item or plugin for their workspace. All items are free in the base product; paid items stay **Idea** with Billing (Q-68). (D-184)

### Developer access
- Workflows can call outside tools through plugins and webhooks (D-71).
- Owners, admins and roles with the permission set outgoing webhooks: they choose the events and a web address. Incoming webhooks give a web address and secret that start a workflow or an agent run (D-51, D-71). A failed delivery shows in the activity record (D-66). (D-186)
- The command-line helper for local folders and agents is the command-line tool in the base product (D-42, D-187).
- Public API, access keys, a separate command-line tool for the API and the plugin developer kit stay outside the base product for now (**Later**, D-81, D-185, D-187). When built, an access key belongs to a person or a workspace, never has more access than its maker (D-23, D-37), can be limited in scope and time, and can be turned off. Every call goes in the activity record (D-66). A key can start a workspace agent run only if its maker can, and the run keeps the agent's scope and approvals. (D-185)
- The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48).
- Each workspace keeps an activity record of agent runs, tool actions, approvals, file changes and sharing changes (D-66).

## What it is not

- Not native connectors only. Open standards are the base, with plugins for the rest (D-73).
- Not a separate copy for agents. People and agents use the same connection inside permissions (D-73).
- Not a shared personal account. A personal connection stays with its owner; workspace use needs a workspace connection (D-177).
- Not only code. Plugins make setup easy without writing code (D-44).
- Not a separate "Extensions" kind. Code and UI add-ons are plugins (D-80).
- Not a closed or pre-reviewed catalog. Anyone can publish, and review only adds the "Official" label (D-44, D-50).
- Not needed for tools that follow an open standard. Open standards lead, and plugins cover the rest (D-73).
- Not a way around permissions. Connected content and agent actions stay inside permissions, roles and scopes (D-23, D-73).
- Not only add-ons. Plugins are small add-ons with a directory and review labels; this domain also covers the doors developers use to build on Agent OS: public API, access keys, webhooks, command-line tools and the developer kit.
- Not a closed platform. The app is open source and self-hostable (D-16, D-48).
- Not in the base product yet: public API, access keys, a separate API command-line tool and the plugin developer kit are **Later** (D-81, D-185, D-187).
- The sharing library is not a closed store. Publishing is open to the community, with labels and safety notes (D-44, D-50).
- The sharing library is not required to use Agent OS. Every base feature works without it (D-79, D-81).
- Not a paid store in the base product. All items are free; paid items are **Idea** (D-184).
- Not a new kind of add-on. Plugins stay the one add-on kind (D-80); other items are views, workflows, helpers, roles, templates, themes and starter workspaces (D-183).

## How people work in it

### Workflows

#### Workflow: Connect Gmail and start an agent from new mail (Proposal)

- **Goal:** let an agent handle messages about a project.
- **Steps:** install the Gmail plugin from the directory (D-44); connect Maya's account in Settings → Connections (D-177); connected mail shows in Agent OS inside permissions (D-73); set a trigger "a new mail" for a workspace agent (D-51); the agent reads the mail inside its scope (D-23).
- **What good looks like:** Maya sees which connection an agent uses, and other people cannot use her connection.
- **Example:** a new mail from a customer starts the notes helper; the helper adds a note in `inbox/` (D-72) inside its scope.

#### Workflow: Share a workspace connection (Proposal)

- **Goal:** a team uses one connected tool account.
- **Steps:** an owner, admin or custom role with the connection permission adds a workspace connection through a plugin or open standard (D-138, D-73, D-177); a workspace agent gets a role and scope that includes the connection (D-23); members see connected content inside their permissions (D-73).
- **What good looks like:** the connection is set up once, and permissions still decide who sees what.
- **Example:** the team connects a shared GitHub account. The coding agent works on connected files inside its scope.

#### Workflow: Install a plugin and add its tool to an agent (Proposal)

- **Goal:** let an agent use a tool that is not in the built-in list, for example a mail plugin.
- **Steps:** open the plugin directory from Settings → Plugins; read the label ("Official" or "Community"), the safety note and the permissions list (D-44, D-50, D-178); approve the permissions and install the plugin; connect the outside account (D-73, D-177); choose which tool the agent gets, because a person can add and remove tools for each agent (D-45).
- **What good looks like:** the label, safety note and permissions show before install, and the agent gets only the tools a person allowed.
- **Example:** Maya installs a mail plugin from the directory. She adds its "read mail" tool to the notes helper. The agent can read her mail only inside its scope, and her teammate cannot use her connection (D-23, D-73).

#### Workflow: Publish a plugin and ask for official review (Proposal)

- **Goal:** share a plugin with other people and earn the "Official" label.
- **Steps:** publish the plugin and list it in the directory; people install it by link or from the directory, with a safety note (D-44); the author submits the plugin for review; the Agent OS team checks it against the public checklist; with a pass, the plugin gets the "Official" badge and is listed first; updates are reviewed before release (D-50, D-181).
- **What good looks like:** anyone can publish without waiting for review, and people can see which plugins passed review.
- **Example:** an email plugin is listed as "Community". After review it shows "Official" and appears first in search.

#### Workflow: Send a workflow result to another tool (Proposal)

- **Goal:** a workflow calls an outside tool when something happens.
- **Steps:** build a workflow in the builder (D-67); pick a trigger (D-51); add a step that calls the outside tool through a plugin or a webhook (D-71); the run and its actions appear in the activity record (D-66). If the call fails, the run shows it as failed (D-186).
- **What good looks like:** the person sees each run and can tell when an outside call fails.
- **Example:** every Monday at 8, the weekly plan workflow calls an outside project tool through a webhook with the plan link.

#### Workflow: Act from a script with an access key (Idea — Later)

- **Goal:** a script creates a note or starts a task in a workspace.
- **Steps:** a person or workspace makes an access key (**Later**, D-185); the script calls the public API (**Later**); the key has a chosen scope and time limit and never has more access than its maker (D-23, D-37); the action is recorded in the activity record (D-66); a person can turn the key off.
- **What good looks like:** a key can do only what its maker allows, every action is traceable, and a key can be turned off.
- **Example:** a script adds a note in `inbox/`. The activity record shows which key did it.

#### Workflow: Start a new project from a starter workspace (Proposal)

- **Goal:** get a project space with notes, folders, a task board, a workflow and a helper in one click.
- **Steps:** open the sharing library and pick the "Client project" starter (D-183); the page shows what it holds: folders, a project note template (D-69), a board view over `status` (D-36), a weekly planning workflow (D-67) and an agent helper (D-49); click Add to a new workspace, or to the current workspace; the files land in the workspace folder as real files (D-13); a person deletes or changes anything (D-13).
- **What good looks like:** the starter is useful in minutes, and everything in it is normal workspace content.
- **Example:** Maya starts "Client project" for a new client. She gets `clients/acme/` with a project note, a board and a "weekly update" workflow.

#### Workflow: Share an agent helper or workflow (Proposal)

- **Goal:** let other people use a helper or workflow that works well.
- **Steps:** open the helper or workflow and pick Share (**Proposal**); add a title, description, tags and an example; pick the label: Community, or submit for review for a reviewed badge (**Proposal**, like D-50); publish; the item gets a page with a version; another person installs it by link or from the sharing library; when the author publishes a new version, installed copies show a notice and update only when a person chooses (D-184); installs are recorded in each workspace's activity record (D-66).
- **What good looks like:** sharing takes a few clicks, and people see what they install before they add it.
- **Example:** Sam publishes the "Weekly planning" workflow. Maya installs it, picks her agent and folder, and turns it on.

#### Workflow: Install a theme or view template (Proposal)

- **Goal:** change the look and add a board view in a minute.
- **Steps:** find a theme or view template in the sharing library; preview it; click Add; the theme appears in Settings → Appearance and can be changed or reset (D-55); the view template asks which folder, tag or database to point at, then saves as a view (D-36); the view stores only rules (D-36).
- **What good looks like:** a person previews before adding, and can undo by removing what was added.
- **Example:** Maya adds a "Launch board" view template to `Launch` and changes its columns.

### Guides

#### Guide: Add a connection (Proposal)

1. Open Settings → Connections.
2. Pick a tool from the built-in list, an open standard or a plugin (D-41, D-44, D-73).
3. Sign in to the outside account and choose what to share.
4. Pick what it can do: show content, write, or both. Permissions decide who can use it (D-73, D-177).
5. Test the connection.

#### Guide: Install a community plugin with care (Proposal)

1. Open Settings → Plugins, or open a plugin link someone sent you (D-44).
2. Check the label: "Official" or "Community", and read the safety note (D-50).
3. Read the permissions, tools, triggers, slots and data use the plugin lists (D-178).
4. Approve the permissions and install the plugin.
5. Pick which tools each agent gets (D-45).
6. Remove the plugin or its tools when you no longer need them (D-179).

#### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-73, D-177).
3. To call it from a workflow, use a plugin or webhook step (D-71).
4. On a server, install the command-line helper for local folders and agents (D-42).
5. Check the activity record to see what ran (D-66).

#### Guide: Publish your first template or workflow (Proposal)

1. Pick the item you want to share: a view, workflow, helper, role, starter workspace, theme, canvas or template (D-183).
2. Open Share (**Proposal**).
3. Write a title, a short description, what it needs and an example.
4. Check the content: remove private notes, keys and personal data (D-183).
5. Publish. Community items go live; plugin items follow the plugin rules (D-44, D-50).
6. Share the link. Update the item by publishing a new version; other people get a notice and choose when to update (D-184).

## How agents work in it

### Agents use connections inside scope
Agents use connections inside their scope and approvals. Each agent uses model connections and tool connections owned by the person or the workspace. Keys are stored as secrets and never show in chats, files, exports or the activity record. A person can see which connections an agent uses and remove them in Settings → Agents; removing a connection stops that agent's access at once. (D-23, D-73, D-175, D-177)

### Connections can start agent runs
A connection can start an agent run through a trigger. (D-51)

### Agent actions go in the activity record
Agent actions through a connection are recorded in the activity record. (D-66)

### Plugins define agent tools
Plugins and models define the tools an agent can have, and people add and remove tools for each agent (D-45). A plugin can supply a trigger that starts an agent run, such as a new mail or an outside event (D-51). A plugin gets only the permissions a person approved and never raw keys (D-178).

### Agents follow scope and approvals
Agents act with a plugin inside their scope and approvals (D-23, D-46).

### Agent runs are recorded
Every agent run, tool action and approval is written to the workspace activity record (D-66).

### Agents and people share the same tools
Agents and people share the same tools and pages (D-02); plugins can add agent tools and UI pieces (D-45, D-80).

### Agents and the sharing library
Agents can search the sharing library, explain an item and what it needs, and prepare an install or a publish draft inside scope. A person confirms every install and every publish. Agents use the sharing tools through the Agent OS MCP server (D-171), and every install, publish and change goes in the activity record (D-66). (D-182)

An agent can adapt an installed template to a workspace: point a view at the right folder, fill in a starter note, or set a workflow's scope and approvals (D-23, D-51).

### Ideas and open items
- **Idea:** a shared team library inside a workspace, for helpers and workflows the team uses (D-14).
- **Idea:** an agent that reviews a sharing library item for safety before a person installs it.
- **Proposal:** exact review steps and wait time for official plugins (D-181).
- **Proposal:** how a non-plugin item earns a reviewed badge (D-183).
- **Proposal:** the contents of the plugin developer kit (D-187).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The Connections settings screen and connection details page.
- Safety note wording for community plugins, and a plugin page that shows the label, safety note, permissions, tools, triggers and slots before install.
- A plugin settings screen to connect accounts, turn tools, triggers and UI pieces on or off, and remove the plugin.
- The steps and wait time for official review, and the public checklist text (D-181).
- Finding library items by search, tags and kind; featured and popular lists; a report button; an item page layout.
- How a non-plugin item earns a reviewed badge, with the same checklist as official plugins (D-183).
- Starter workspace sample size (ties to Account D-47).
- The exact list of shell slots and tools a plugin may use (D-160, D-180).
- The plugin developer kit: a starter template, a manifest and permission guide, a local test tool and a test harness (D-187).
- Rate limits and usage rules; exact numbers stay with Billing (Q-68, D-187).
- Outgoing and incoming webhooks: the event list, retry rules and signing (Stage 2, D-186).

## What is research

Old Connections, Extensions, Marketplace, Agents and Workflows feature research describes other tools. It is not a choice. Links: [Connections](../../research/connections/feature-research.md), [Extensions](../../research/extensions/feature-research.md) (now part of Plugins, D-80), [Marketplace](../../research/marketplace/feature-research.md), [Agents](../../research/agents/feature-research.md) and [Workflows](../../research/workflows/feature-research.md).

## What is an idea

- Paid items and paid plugins, with a revenue share for authors (**Idea** with Billing, Q-68, D-184).
- Ratings, reviews and comments on item pages.
- Curated collections for use cases, for example "Students" or "Agency".
- A private library for a team or company workspace (D-14).
- A "remix" button that makes an editable copy of an item.
- A "made with Agent OS" gallery of public workspaces (Publishing is a **Later** part of [Permissions and sharing](Permissions-and-sharing.md), D-81).
- Author profiles with all their items.
- Local network tools connected through the helper app (D-42).
- A developer settings page and API docs.
- Public API for notes, tasks, events, views, comments and agent runs, and access keys with scope and time limits (**Later**, D-81, D-185).
- A separate command-line tool for the public API and a plugin developer kit (**Later**, D-81, D-185, D-187).

## Open questions

- The exact list of built-in connectors and model providers (D-41; see [Agents](Agents.md)).
- Safety note wording for plugins that ask for account access (D-178, **Proposal**).
- Official review steps, checklist text and wait time (D-181, **Proposal**).
- The exact list of shell slots and tools a plugin may use (D-160, D-180, **Proposal**).
- How plugin data is stored in a full database (D-40, D-180).
- Starter workspace sample size (D-183, **Proposal**; ties to [Workspace and folders](Workspace-and-folders.md), D-47).
- How non-plugin items earn a reviewed badge (D-183, **Proposal**).
- Which sharing library items are in the Version 0.1 slice (Q-72, deferred).
- Exact webhook events, retry rules and signing (Stage 2, D-186).
- Exact rate limits and usage numbers (Billing Q-68, D-187).
- Abuse rate limits and spam detection for reports (see [Security, privacy and compliance](Security-privacy-and-compliance.md)).
- What the plugin developer kit holds (D-187, **Proposal**).

## Research

- [Connections feature research](../../research/connections/feature-research.md)
- [Extensions feature research](../../research/extensions/feature-research.md)
- [Marketplace feature research](../../research/marketplace/feature-research.md)
