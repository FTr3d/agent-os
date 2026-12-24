# Connections and plugins

_This doc describes the Connections and plugins domain. Scope: Core (D-81, D-79). Includes the sharing library (the old Marketplace) and developer access. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Outside tools connect through open standards
Outside tools connect through open standards (for example MCP for agent tools and data, and open APIs), with plugins for tools that need extra setup. Connected content shows in Agent OS, and people and agents use the same connection inside permissions. (D-73)

### Plugins and built-in connectors
Plugins live in an open community directory, with official plugins reviewed and labelled. Agents and models come from a short built-in list plus open standards and plugins. A new mail or an outside event through a plugin can start an agent run. (D-44, D-50, D-41, D-51)

### Plugins are the one kind of add-on
Plugins are the one kind of add-on (D-80). A plugin can connect Agent OS to outside tools, agents and models that need extra setup or do not follow an open standard (D-44, D-73), add tools for agents (D-45), or add code and UI pieces to the app (D-80). A short built-in list covers common agents and model providers; more tools join through open standards and plugins (D-41).

### Plugins live in an open directory
Plugins live in an open community directory. Anyone can publish a plugin and list it. People install by link or from the directory. Safety notes are shown, and plugins are not reviewed before listing (D-44). A plugin can be submitted for review to become an "official plugin". Official plugins pass a review for safety and quality, show an "Official" badge, are listed first, and their updates are reviewed before release. Other plugins show a "Community" label and a safety note (D-50).

### Where plugins help
Plugins help in five places: they can define tools for agents (D-45), start agent runs through triggers such as a new mail or an outside event (D-51), connect outside tools and accounts (D-73), let workflows call outside tools (D-71), and add code or UI pieces to the app (D-80).

### Code help goes through a plugin
Code help for the Editor (autocomplete, error marks and jump-to-definition) goes through a plugin, not the Editor base (D-109).

### The sharing library
The sharing library (the old Marketplace) belongs to the agreed base product (D-81, D-79). It covers sharing and getting views, workflows, agent roles, starter workspaces, customisations and plugins (D-81). Ready-made agent helpers work out of the box, and advanced people can make new agents and share them as templates (D-49). Views are saved rules (D-36). Workflows have a separate builder with triggers, steps and actions (D-67, D-71). Note templates are plain files (D-69). Deep customisation covers themes, colours, fonts, icons, shortcuts, layout and CSS (D-55). Notes, files and templates can be real files in the workspace (D-13). Content exports as open files (D-57).

**Proposal.** The sharing library is one place to find and share ready-made things for Agent OS. Each item has a page with a title, description, pictures, the author, a version, what it needs and a button to add it. Kinds of items: view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates and forms, plus the plugin directory. Where an item can be a real file, adding it copies real files into the workspace (D-13, D-69). Items can be installed by link or from the library, and a person can publish an item for others to get.

### Developer access base
- Workflows can call outside tools through plugins and webhooks (D-71).
- The helper app has a command-line version for servers and people who want it (D-42).
- The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48).
- Each workspace keeps an activity record of agent runs, tool actions, approvals, file changes and sharing changes (D-66).

### Developer access is Idea and Open
Developer access covers the public API, access keys, webhooks, command-line tools and the plugin developer kit. Only the webhook use in D-71 and the command-line helper in D-42 are settled; the rest is **Open**. Scope marks (D-81): webhooks (D-71) and the command-line helper (D-42) are core; public API, access keys and the plugin developer kit are outside the core.

## What it is not

- Not native connectors only. Open standards are the base, with plugins for the rest (D-73).
- Not a separate copy for agents. People and agents use the same connection inside permissions (D-73).
- Not only code. Plugins make setup easy without writing code (D-44).
- Not a separate "Extensions" kind. Code and UI add-ons are plugins (D-80).
- Not a closed or pre-reviewed catalog. Anyone can publish, and review only adds the "Official" label (D-44, D-50).
- Not needed for tools that follow an open standard. Open standards lead, and plugins cover the rest (D-73).
- Not a way around permissions. Connected content and agent actions stay inside permissions, roles and scopes (D-23, D-73).
- Not only add-ons. Plugins are small add-ons with a directory and review labels; this domain also covers the doors developers use to build on Agent OS: public API, access keys, webhooks, command-line tools and the developer kit.
- Not a closed platform. The app is open source and self-hostable (D-16, D-48).
- Developer access is not settled. Only the base above and the D-81 split (webhooks and the CLI helper core; API, keys and kit outside the core) are set.
- The sharing library is not a closed store. Publishing is open to the community, with labels and safety notes (D-44, D-50).
- The sharing library is not required to use Agent OS. Every base feature works without it (D-79, D-81).
- Not a new kind of add-on. Plugins stay the one add-on kind (D-80); other items are views, workflows, helpers, roles, templates, themes and starter workspaces (D-81).

## How people work in it

### Workflows

#### Workflow: Connect Gmail and start an agent from new mail (Proposal)

- **Goal:** let an agent handle messages about a project.
- **Steps:** install the Gmail plugin from the directory (D-44); connect Maya's account; connected mail shows in Agent OS inside permissions (D-73); set a trigger "a new mail" for a workspace agent (D-51); the agent reads the mail inside its scope (D-23).
- **What good looks like:** Maya sees which connection an agent uses, and other people cannot use her connection.
- **Example:** a new mail from a customer starts the notes helper; the helper adds a note in `inbox/` (D-72) inside its scope.

#### Workflow: Share a workspace connection (Proposal)

- **Goal:** a team uses one connected tool account.
- **Steps:** an admin connects a workspace account through a plugin or open standard (D-29, D-73); a workspace agent gets a role and scope that includes the connection (D-23); members see connected content inside their permissions (D-73).
- **What good looks like:** the connection is set up once, and permissions still decide who sees what.
- **Example:** the team connects a shared GitHub account. The coding agent works on connected files inside its scope.

#### Workflow: Install a plugin and add its tool to an agent (Proposal)

- **Goal:** let an agent use a tool that is not in the built-in list, for example a mail plugin.
- **Steps:** open the plugin directory from Settings → Plugins; read the label ("Official" or "Community") and the safety note (D-44, D-50); install the plugin; connect the outside account (D-73); choose which tool the agent gets, because a person can add and remove tools for each agent (D-45).
- **What good looks like:** the trust label and safety note show before install, and the agent gets only the tools a person allowed.
- **Example:** Maya installs a mail plugin from the directory. She adds its "read mail" tool to the notes helper. The agent can read her mail only inside its scope, and her teammate cannot use her connection (D-23, D-73).

#### Workflow: Publish a plugin and ask for official review (Proposal)

- **Goal:** share a plugin with other people and earn the "Official" label.
- **Steps:** publish the plugin and list it in the directory; people install it by link or from the directory, with a safety note (D-44); the author submits the plugin for review; review checks safety and quality; with a pass, the plugin gets the "Official" badge and is listed first; updates are reviewed before release (D-50).
- **What good looks like:** anyone can publish without waiting for review, and people can see which plugins passed review.
- **Example:** an email plugin is listed as "Community". After review it shows "Official" and appears first in search.

#### Workflow: Send a workflow result to another tool (Proposal)

- **Goal:** a workflow calls an outside tool when something happens.
- **Steps:** build a workflow in the builder (D-67); pick a trigger (D-51); add a step that calls the outside tool through a plugin or a webhook (D-71); the run and its actions appear in the activity record (D-66).
- **What good looks like:** the person sees each run and can tell when an outside call fails. **Open:** the webhook format, retries and signing.
- **Example:** every Monday at 8, the weekly plan workflow calls an outside project tool through a webhook with the plan link. (The details are **Proposal**.)

#### Workflow: Act from a script with an access key (Idea — needs a decision)

- **Goal:** a script creates a note or starts a task in a workspace.
- **Steps:** a person or workspace makes an access key (**Idea**); the script calls the public API (**Idea**); the action follows the owner's permissions (**Proposal**, building on D-23 and D-37); the action is recorded in the activity record (D-66).
- **What good looks like:** a key can do only what its owner allows, every action is traceable, and a key can be turned off.
- **Example:** a script adds a note in `inbox/`. The activity record shows which key did it.

#### Workflow: Start a new project from a starter workspace (Proposal)

- **Goal:** get a project space with notes, folders, a task board, a workflow and a helper in one click.
- **Steps:** open the sharing library and pick the "Client project" starter (D-81); the page shows what it holds: folders, a project note template (D-69), a board view over `status` (D-36), a weekly planning workflow (D-67) and an agent helper (D-49); click Add to a new workspace, or to the current workspace; the files land in the workspace folder as real files (D-13); a person deletes or changes anything (D-13).
- **What good looks like:** the starter is useful in minutes, and everything in it is normal workspace content.
- **Example:** Maya starts "Client project" for a new client. She gets `clients/acme/` with a project note, a board and a "weekly update" workflow.

#### Workflow: Share an agent helper or workflow (Proposal)

- **Goal:** let other people use a helper or workflow that works well.
- **Steps:** open the helper or workflow and pick Share (**Proposal**); add a title, description, tags and an example; pick the label: Community, or submit for review for a verified badge (**Proposal**, like D-50); publish; the item gets a page with a version; another person installs it by link or from the sharing library; when the author publishes a new version, installed copies can update (**Proposal**); installs are recorded in each workspace's activity record (D-66).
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
4. Pick what it can do: show content, write, or both. Permissions decide who can use it (D-73).
5. Test the connection.

#### Guide: Install a community plugin with care (Proposal)

1. Open Settings → Plugins, or open a plugin link someone sent you (D-44).
2. Check the label: "Official" or "Community", and read the safety note (D-50).
3. Install the plugin.
4. Read what it asks for before you connect an account (D-73). **Open:** how a plugin shows what it can reach.
5. Pick which tools each agent gets (D-45).
6. Remove the plugin or its tools when you no longer need them.

#### Guide: Connect an outside tool

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-73).
3. To call it from a workflow, use a plugin or webhook step (D-71).
4. On a server, install the command-line helper for local folders and agents (D-42).
5. Check the activity record to see what ran (D-66).

#### Guide: Publish your first template or workflow (Proposal)

1. Pick the item you want to share: a view, workflow, helper, role, starter workspace, theme, canvas or template (D-81).
2. Open Share (**Proposal**).
3. Write a title, a short description, what it needs and an example.
4. Check the content: remove private notes, keys and personal data.
5. Publish. Community items go live; plugin items follow the plugin rules (D-44, D-50).
6. Share the link. Update the item by publishing a new version (**Proposal**).

## How agents work in it

### Agents use connections inside scope
Agents use connections inside their scope and approvals. (D-23, D-73)

### Connections can start agent runs
A connection can start an agent run through a trigger. (D-51)

### Agent actions go in the activity record
Agent actions through a connection are recorded in the activity record. (D-66)

### Plugins define agent tools
Plugins and models define the tools an agent can have, and people add and remove tools for each agent (D-45). A plugin can supply a trigger that starts an agent run, such as a new mail or an outside event (D-51).

### Agents follow scope and approvals
Agents act with a plugin inside their scope and approvals (D-23, D-46).

### Agent runs are recorded
Every agent run, tool action and approval is written to the workspace activity record (D-66).

### Agents and people share the same tools
Agents and people share the same tools and pages (D-02); plugins can add agent tools and UI pieces (D-45, D-80).

### Agents can search and adapt sharing library items
**Proposal:** an agent can search the sharing library for an item that fits a need, explain what it does and what it needs, and add it after a person confirms. An agent can adapt an installed template to a workspace: point a view at the right folder, fill in a starter note, or set a workflow's scope and approvals (D-23, D-51).

### Agents can package items
**Proposal:** an agent can package its own helper, a workflow or a starter workspace as a sharing library item, with a description, and keep the publish step for a person to confirm.

### Sharing actions are recorded
Agent runs, installs and changes made on a person's behalf go in the workspace activity record (D-66).

### Ideas and open items
- **Idea:** a shared team library inside a workspace, for helpers and workflows the team uses (D-14).
- **Idea:** an agent that reviews a sharing library item for safety before a person installs it.
- **Open:** whether agents can install or publish items without a person, and which sharing library tools agents get (D-45).
- **Open:** whether a personal connection can be shared with a workspace agent, and how.
- **Open:** how a plugin asks for permissions, and whether an agent can use a plugin outside a person's own connection.
- **Open:** whether an access key can start an agent run; whether an agent can use the API; how a key is limited to a scope or a role.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The Connections settings screen and connection details page.
- Scopes per connection: read, write, or both.
- Which plugins are featured at the top of the directory.
- A plugin page that shows the label, safety note, tools and permissions before install.
- A plugin settings screen to connect accounts, turn tools on or off, and remove the plugin.
- The steps and checks for official review, and who does the review.
- Safety note wording for community plugins.
- A public API with access keys that have scopes and can be turned off.
- Outgoing webhooks with a chosen event list, retries and a signing secret.
- Incoming webhooks to start an agent run or workflow.
- Command-line tools for servers and scripts, separate from the helper app.
- A plugin developer kit with a starter, test tools and a manifest guide.
- Rate limits and usage rules.
- A sharing library with sections for views, workflows, agent helpers and roles, starter workspaces, customisations, canvas, note templates, forms and plugins (D-81, D-44).
- An item page: title, description, pictures, author, version, what it needs, safety notes and an Add button.
- Install by link or from the sharing library; plugins keep their own rules (D-44, D-50).
- Finding items by search, tags and kind; featured and popular lists.
- Version and update notice when an author publishes a new version.
- Starter workspaces as a bundle of folders, notes, views, workflows, helpers and templates.
- Labels for non-plugin items: "Community" by default; a reviewed badge for items that pass a check (**Proposal**).
- A report button on every item.
- Items can be free; paid items are **Open** and an **Idea**.

## What is research

Old Connections, Extensions, Marketplace, Agents and Workflows feature research describes other tools. It is not a choice. Links: [Connections](../../research/connections/feature-research.md), [Extensions](../../research/extensions/feature-research.md) (now part of Plugins, D-80), [Marketplace](../../research/marketplace/feature-research.md), [Agents](../../research/agents/feature-research.md) and [Workflows](../../research/workflows/feature-research.md).

## What is an idea

- A marketplace of community plugins and connection templates.
- Local network tools connected through the helper app (D-42).
- Paid plugins.
- Public API for notes, tasks, events, views, comments and agent runs.
- Access keys with scopes, expiry and a way to turn them off.
- Incoming and outgoing webhooks.
- Command-line tools for Agent OS on servers.
- A plugin developer kit.
- A developer settings page and API docs.
- Paid items with a revenue share for authors.
- Ratings, reviews and comments on item pages.
- Curated collections for use cases, for example "Students" or "Agency".
- A private library for a team or company workspace (D-14).
- A "remix" button that makes an editable copy of an item.
- A "made with Agent OS" gallery of public workspaces (Publishing is a **Later** part of [Permissions and sharing](Permissions-and-sharing.md), D-81).
- Author profiles with all their items.

## Open questions

- Which connectors exist; permissions for shared accounts; how personal and workspace connections interact.
- How MCP servers are installed and updated; safety notes for plugins that ask for account access (D-44).
- How connection data is stored in a full database (D-40).
- What a plugin may ask for, and how people see and approve it.
- How plugins are installed, updated and removed, and what happens when one crashes or is removed mid-run.
- How official review works, who reviews, and how long a review takes.
- Limits for plugins: what they can store, how much they can run, and what a plan allows (D-61).
- What UI and code a plugin may change, and how that is kept safe (D-80).
- How plugin data is stored in a full database (D-40).
- Is the public API part of the core product, or outside it?
- Who can make an access key, what a key can do, and how keys are kept safe?
- Which events send webhooks; how retries, failures and signing work?
- Can outside tools start an agent run or a workflow through an incoming webhook?
- What command-line tools exist beyond the helper app (D-42)?
- What does the plugin developer kit include, and how does it stay in step with the plugin rules (D-44)?
- What rate limits and usage limits apply (D-61)?
- How plugins and other items sit together in the sharing library (D-44, D-50, D-81).
- Exactly what can be shared, and how each item kind is packaged (files, app data, or both).
- Labels and review for non-plugin items: who reviews, and how labels look.
- Who can publish; how updates reach installed copies; whether a person can remove an item in one click.
- Paid items or free only.
- Moderation, reporting and abuse controls (see [Security, privacy and compliance](Security-privacy-and-compliance.md)).
- Starter workspaces: how sample content is chosen and how much it can hold (ties to [Account and profile](Account-and-profile.md), D-47).
- Whether an agent can install or publish items for a person.
- Which sharing library items are in scope (Q-72).

## Research

- [Connections feature research](../../research/connections/feature-research.md)
- [Extensions feature research](../../research/extensions/feature-research.md)
- [Marketplace feature research](../../research/marketplace/feature-research.md)
