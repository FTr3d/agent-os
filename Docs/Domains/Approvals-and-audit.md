# Approvals and audit

_This doc describes the Approvals and audit domain. Includes Analytics (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Agents ask outside their scope
Agents act inside their scope without asking; outside it they must ask. Each approval can be for one time or a lasting allow for that step, and an agent's scope can be updated. A person can set limits on their own personal agent. (D-23, D-46)

### Who sets workspace agents
Owners, admins and custom roles with the right permission can add workspace agents and choose their roles and scopes. (D-29)

### The activity record
Each workspace keeps a full activity record: every agent run, tool action, approval, file change and sharing change is recorded with who or what did it, with filters per item. Who can see the record and how long it is kept are custom set per workspace. (D-66, D-70)

### Analytics (Later)
Analytics is a **Later** row (D-81, D-165), not part of the core product. Usage stats and dashboards is an **Idea**: page views, workspace usage stats and dashboards. People could see how a workspace, page, view or workflow is used. No product choice has been made on scope or how it works.

## What it is not

- Not a free hand for agents. Work outside the scope waits for a person (D-23).
- Not only one-time prompts. An approval can last for a step (D-46).
- Not a hidden log. The activity record is shown to people (D-66).
- Not the activity record. The activity record shows what agents and workflows did (D-66); Analytics would count and summarise use.
- Not plan usage meters. Storage, agent time and members against plan limits live in [Billing and usage](Billing-and-usage.md) (D-61).
- Analytics is not part of the core product (D-81); it is a **Later** part of this domain (D-165), and its scope is open.

## How people work in it

### Workflows

#### Workflow: Approve one step and make it last (Proposal)

- **Goal:** let an agent edit a file outside its folder without asking every time.
- **Steps:** the agent asks to edit `Pricing.md`; the approval shows what it wants to do; Maya approves once, or chooses "always allow this step" (D-46); the agent continues; Maya can update the agent's scope at any time (D-46).
- **What good looks like:** the approval shows the exact action, and the lasting allow is easy to find and undo.
- **Example:** a workspace agent scoped to `notes/launch` asks to edit `Pricing.md`. Maya approves once. The activity record shows the approval and the change (D-66).

#### Workflow: Check what happened to a note (Proposal)

- **Goal:** see who changed `Pricing.md` and why.
- **Steps:** open `Pricing.md` → Activity; see each agent run, tool action, approval, file change and sharing change with who or what did it (D-66); filter by agent or person.
- **What good looks like:** a person can trace a change in a few clicks.
- **Example:** the record shows "Claude Code changed the price line (approved by Maya, 10:12)" and "Sam turned off the public link".

#### Workflow: See how a workspace is used (Idea — needs a decision)

- **Goal:** a workspace owner sees which notes, views and workflows people use most.
- **Steps:** open a dashboard; pick a time range and filters; see views, edits and workflow runs; open a row to see the items behind a number. **Open:** all of this.
- **What good looks like:** numbers are easy to read, match what people did, and do not leak private items.
- **Example:** Maya checks which launch notes and boards the team opened this week.

### Guides

#### Guide: Review the workspace activity record (Proposal)

1. Open workspace settings → Activity (D-66).
2. Filter by item, agent or person.
3. Open an approval to see the scope it covered (D-23, D-46).
4. Export the record if needed (D-57).

## How agents work in it

### Approvals and scope
Agents ask outside their scope; approvals cover one time or a lasting allow. (D-23, D-46)

### Activity record
Every agent run, tool action and approval is written to the activity record. (D-66)

### Comments and the activity record
Agents read comments, reply in threads and resolve them inside scope (D-33, D-173). Agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope. (D-173)

### Reading stats (Idea)
An agent reads stats and writes a short summary or flags unusual use, inside permissions. **Open.** (D-23, D-45)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The approval screen: what it shows and how a lasting allow is undone.
- The activity record screen: filters, search and item history.
- Export of the activity record as readable files (D-57).

## What is research

Old Approvals and Audit feature research describes other tools. It is not choices.

## What is an idea

- Approval requests sent to email or push (D-43).
- Rules that require two people to approve a sensitive action.
- Page view counts for notes and public pages.
- Workspace usage stats for people, views, tasks and workflows.
- Dashboards with charts and filters.
- Exporting a report.
- An agent that explains a usage trend.

## Open questions

- How visibility is set per workspace and what it starts with (D-70); how per-item and per-field rules combine with approvals (D-37).
- How the record is exported (D-57).
- What Analytics covers.
- Which numbers are useful, and for whom.
- How the privacy promise and opt-in data rules apply (D-89); who can see stats.
- Whether stats are per workspace, per person or both.
- How long data is kept, and how it works offline (D-59).

## Research

- [Approvals and Audit feature research](../../research/approvals-and-audit/feature-research.md)
