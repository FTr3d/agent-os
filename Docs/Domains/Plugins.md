# Plugins

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Includes Developer access and webhooks (merged 2026-12-23). Last mapped: 2026-12-23._

## What it is

**Decided.** Plugins are the one kind of add-on (D-80). A plugin can connect Agent OS to outside tools, agents and models that need extra setup or do not follow an open standard (D-44, D-73), add tools for agents (D-45), or add code and UI pieces to the app (D-80). A short built-in list covers common agents and model providers; more tools join through open standards and plugins (D-41).

**Decided.** Plugins live in an open community directory. Anyone can publish a plugin and list it. People install by link or from the directory. Safety notes are shown, and plugins are not reviewed before listing (D-44). A plugin can be submitted for review to become an "official plugin". Official plugins pass a review for safety and quality, show an "Official" badge, are listed first, and their updates are reviewed before release. Other plugins show a "Community" label and a safety note (D-50).

**Decided.** Plugins help in five places: they can define tools for agents (D-45), start agent runs through triggers such as a new mail or an outside event (D-51), connect outside tools and accounts (D-73), let workflows call outside tools (D-71), and add code or UI pieces to the app (D-80).

**Decided base for developer access.**

- Workflows can call outside tools through plugins and webhooks (D-71).
- The helper app has a command-line version for servers and people who want it (D-42).
- The whole app is open source under AGPL 3.0, and self-hosting is free (D-16, D-48).
- Each workspace keeps an activity record of agent runs, tool actions, approvals, file changes and sharing changes (D-66).

**Idea and Open — developer access.** The owner added Developer access and webhooks as a row on 2026-12-21: public API, access keys, webhooks, command-line tools and the plugin developer kit. No decision has been made on these yet, except the webhook use in D-71 and the command-line helper in D-42. Domain triage (D-81): webhooks (D-71) and the command-line helper (D-42) are core; public API, access keys and the plugin developer kit are later.

## What it is not

- Not a separate "Extensions" kind. Code and UI add-ons are plugins (D-80).
- Not a closed or pre-reviewed catalog. Anyone can publish, and review only adds the "Official" label (D-44, D-50).
- Not needed for tools that follow an open standard. Open standards come first, and plugins cover the rest (D-73).
- Not a way around permissions. Connected content and agent actions stay inside permissions, roles and scopes (D-23, D-73).
- Not only add-ons. Plugins are small add-ons with a directory and review labels; this domain also covers the doors developers use to build on Agent OS: public API, access keys, webhooks, command-line tools and the developer kit.
- Not a closed platform. The app is open source and self-hostable (D-16, D-48).
- Not decided for developer access. Only the base above and the D-81 split (webhooks and the CLI helper core; API, keys and kit later) are set.

## How people work in it

### Workflow: Install a plugin and add its tool to an agent (Proposal)

- **Goal:** let an agent use a tool that is not in the built-in list, for example a mail plugin.
- **Steps:** open the plugin directory from Settings → Plugins; read the label ("Official" or "Community") and the safety note (D-44, D-50); install the plugin; connect the outside account (D-73); choose which tool the agent gets, because a person can add and remove tools for each agent (D-45).
- **What good looks like:** the trust label and safety note show before install, and the agent gets only the tools a person allowed.
- **Example:** Maya installs a mail plugin from the directory. She adds its "read mail" tool to the notes helper. The agent can read her mail only inside its scope, and her teammate cannot use her connection (D-23, D-73).

### Workflow: Publish a plugin and ask for official review (Proposal)

- **Goal:** share a plugin with other people and, later, earn the "Official" label.
- **Steps:** publish the plugin and list it in the directory; people install it by link or from the directory, with a safety note (D-44); the author submits the plugin for review; review checks safety and quality; with a pass, the plugin gets the "Official" badge and is listed first; later updates are reviewed before release (D-50).
- **What good looks like:** anyone can publish without waiting for review, and people can see which plugins passed review.
- **Example:** an email plugin is listed as "Community". After review it shows "Official" and appears first in search.

### Workflow: Send a workflow result to another tool (Decided base + Proposal)

- **Goal:** a workflow calls an outside tool when something happens.
- **Steps:** build a workflow in the builder (D-67); pick a trigger (D-51); add a step that calls the outside tool through a plugin or a webhook (D-71); the run and its actions appear in the activity record (D-66).
- **What good looks like:** the person sees each run and can tell when an outside call fails. **Open:** the webhook format, retries and signing.
- **Example:** every Monday at 8, the weekly plan workflow calls an outside project tool through a webhook with the plan link. (The details are **Proposal**.)

### Workflow: Act from a script with an access key (Idea — needs a decision)

- **Goal:** a script creates a note or starts a task in a workspace.
- **Steps:** a person or workspace makes an access key (**Idea**); the script calls the public API (**Idea**); the action follows the owner's permissions (**Proposal**, building on D-23 and D-37); the action is recorded in the activity record (D-66).
- **What good looks like:** a key can do only what its owner allows, every action is traceable, and a key can be turned off.
- **Example:** a script adds a note in `inbox/`. The activity record shows which key did it.

### Guide: Install a community plugin with care (Proposal)

1. Open Settings → Plugins, or open a plugin link someone sent you (D-44).
2. Check the label: "Official" or "Community", and read the safety note (D-50).
3. Install the plugin.
4. Read what it asks for before you connect an account (D-73). **Open:** how a plugin shows what it can reach.
5. Pick which tools each agent gets (D-45).
6. Remove the plugin or its tools when you no longer need them.

### Guide: Connect an outside tool today (Decided base)

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions (D-73).
3. To call it from a workflow, use a plugin or webhook step (D-71).
4. On a server, install the command-line helper for local folders and agents (D-42).
5. Check the activity record to see what ran (D-66).

## How agents work in it

- Plugins and models define the tools an agent can have, and people add and remove tools for each agent (D-45).
- A plugin can supply a trigger that starts an agent run, such as a new mail or an outside event (D-51).
- Agents act with a plugin inside their scope and approvals (D-23, D-46).
- Every agent run, tool action and approval is written to the workspace activity record (D-66).
- **Open:** how a plugin asks for permissions, and whether an agent can use a plugin outside a person's own connection.
- **Open:** whether an access key can start an agent run; whether an agent can use the API; how a key is limited to a scope or a role.

## What is decided

D-16, D-23, D-37, D-41, D-42, D-44, D-45, D-46, D-48, D-50, D-51, D-66, D-67, D-71, D-73, D-80, D-81. See [Decisions](../Decisions.md).

## What is proposed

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

## What is research

No research notes yet for this domain. Related old research: [Connections](../../research/connections/feature-research.md), [Extensions](../../research/extensions/feature-research.md) (now part of Plugins, D-80), [Agents](../../research/agents/feature-research.md) and [Workflows](../../research/workflows/feature-research.md). They describe other tools and are not choices.

## What is an idea

- A shared library of connection and plugin templates (see [Connections](Connections.md)).
- Local network tools connected through the helper app (D-42).
- Paid plugins.
- Public API for notes, tasks, events, views, comments and agent runs.
- Access keys with scopes, expiry and a way to turn them off.
- Incoming and outgoing webhooks.
- Command-line tools for Agent OS on servers.
- A plugin developer kit.
- A developer settings page and API docs.

## Open questions

- What a plugin may ask for, and how people see and approve it.
- How plugins are installed, updated and removed, and what happens when one crashes or is removed mid-run.
- How official review works, who reviews, and how long a review takes.
- Limits for plugins: what they can store, how much they can run, and what a plan allows (D-61).
- What UI and code a plugin may change, and how that is kept safe (D-80).
- How plugin data is stored in a full database (D-40).
- Does the public API come at the start, or after the web apps are stable?
- Who can make an access key, what a key can do, and how keys are kept safe?
- Which events send webhooks; how retries, failures and signing work?
- Can outside tools start an agent run or a workflow through an incoming webhook?
- What command-line tools exist beyond the helper app (D-42)?
- What does the plugin developer kit include, and how does it stay in step with the plugin rules (D-44)?
- What rate limits and usage limits apply (D-61)?

## Research

None yet.
