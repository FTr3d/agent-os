# Approvals and audit

_This doc describes the Approvals and audit domain. Includes Analytics (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Approvals and audit owns the approval flow and screen (requests, one-time and lasting allows, who may approve, undoing a lasting allow), the activity record (what is recorded, who can see it, retention, export, item-level activity view), and Analytics (Later). It does not own agent scopes and tool choice (Agents), who can access items and rules (Permissions and sharing), who gets notified (Comments and notifications), workspace item content (their domains), plan usage meters (Open with Q-68, D-256), or security controls (Security, privacy and compliance). (D-214)

### Agents ask outside their scope
Agents act inside their scope without asking; outside it they must ask. Each approval can be for one time or a lasting allow for that step, and an agent's scope can be updated. A person can set limits on their own personal agent. (D-23, D-46)

### Who sets workspace agents
Owners, admins and custom roles with the right permission can add workspace agents and choose their roles and scopes. (D-29)

### Approvals are only for agent actions
In the base product, approvals are for agent actions outside scope. Requiring one or two people to approve a human action, for example a large folder delete, stays an **Idea**. (D-220)

### The approval screen and who may approve
When an agent asks for something outside its scope, the request shows the exact action (tool), the item or folder, a reason if the agent gave one, and who asked. It waits until a person decides. A one-time approval covers that one action only. "Always allow this step" covers that step for that agent and can be undone later in agent settings or from the record. For a workspace agent, people who can manage agents and the person who started the run can approve (D-168); for a personal agent, its owner. Nobody can approve what they cannot do themselves: a person who cannot edit `Pricing.md` cannot approve an edit there. (D-215)

### Lasting allows and the rules behind them
A lasting allow is saved as an explicit rule attached to the agent, visible and undoable by anyone who can manage agents. Per-item and per-field rules (D-37) do not block a valid approval, and an approval never gives more access than the approver has. A deny rule (D-210) always blocks it, so an approval cannot override a deny. Rules that require two people to approve a sensitive action and timed approval expiry stay **Ideas**. (D-216)

### The activity record
Each workspace keeps a full activity record: every agent run, tool action, approval, file change and sharing change is recorded with who or what did it, with filters per item. Who can see the record and how long it is kept are custom set per workspace. (D-66, D-70)

### The record is append-only and keeps history
The record is append-only: each entry shows who or what did it, the item, the action and the time. Nobody edits or deletes an entry, not even owners. Offline changes by people and local agents queue their entries and sync together with the change, ordered by time. Deleting an item does not erase its entries (D-168 keeps agent history). A failed run or failed sync still leaves its entry. (D-217)

### Who sees the record, and for how long
At workspace creation, owners and admins see the record; members see item-level activity for items they can open. A custom role can get the record permission. Owners can widen it to all members or narrow it. Retention is chosen in workspace settings: keep forever (default) or delete entries older than a chosen period (for example 30 or 90 days, or a custom number); a change applies to entries older than the chosen period. Agents read and search the record when the person or role they act for can see it (D-173). Personal agents acting on workspace items also go in the record. (D-70, D-218)

### Exporting the record
Workspace settings → Activity exports the record as readable files (CSV or JSON plus a plain-text summary) for a chosen date range and filters. An item's Activity view exports that item's entries. The full workspace export includes the record (D-57). An export contains only what the exporter can see. (D-219)

### Analytics (Later)
Analytics is a **Later** scope row (D-81, D-165), outside the base product. No product choice is made here. Usage stats, dashboards and page views stay **Ideas**: people could see how a workspace, page, view or workflow is used. (D-221)

## What it is not

- Not a free hand for agents. Work outside the scope waits for a person (D-23).
- Not only one-time prompts. An approval can last for a step and can be undone (D-46, D-215).
- Not an override for deny rules or the approver's own access (D-216).
- Not a hidden log. The activity record is shown to people (D-66).
- Not editable. Nobody edits or deletes an entry, not even owners (D-217).
- Not for people's actions in the base product (D-220).
- Not the activity record. The activity record shows what agents and workflows did (D-66); Analytics would count and summarise use (Later, D-221).
- Not plan usage meters. Plan limits (storage, cloud agent time and members) are Open with Q-68; Billing and usage is not a domain for now (D-61, D-256).
- Analytics is not part of the core product (D-81, D-221); it is a **Later** part of this domain (D-165).

## How people work in it

### Workflows

#### Workflow: Approve one step and make it last (Proposal)

- **Goal:** let an agent edit a file outside its folder without asking every time.
- **Steps:** the agent asks to edit `Pricing.md`; the request shows the exact action, the item and who asked (D-215); it arrives in the inbox and chosen channels (D-202, D-203); Maya approves once, or chooses "always allow this step" (D-46); the agent continues; Maya can update the agent's scope at any time (D-46), or undo the lasting allow in agent settings or from the record (D-215).
- **What good looks like:** the approval shows the exact action, only someone who could do it approves, and the lasting allow is easy to find and undo (D-215).
- **Example:** a workspace agent scoped to `notes/launch` asks to edit `Pricing.md`. Maya approves once. The activity record shows the approval and the change (D-66).

#### Workflow: Check what happened to a note (Proposal)

- **Goal:** see who changed `Pricing.md` and why.
- **Steps:** open `Pricing.md` → Activity; see each agent run, tool action, approval, file change and sharing change with who or what did it (D-66, D-217); filter by agent or person; export the item's entries if needed (D-219).
- **What good looks like:** a person can trace a change in a few clicks, and entries cannot be edited away (D-217).
- **Example:** the record shows "Claude Code changed the price line (approved by Maya, 10:12)" and "Sam turned off the public link".

#### Workflow: Set who sees the record (Proposal)

- **Goal:** keep the record private to owners and admins, kept for 90 days.
- **Steps:** an owner opens workspace settings → Activity (D-218); narrows who can see the record to owners and admins; sets retention to 90 days; entries older than 90 days are removed (D-218); members still see activity on items they can open.
- **What good looks like:** the setting says clearly who sees the record and how long entries stay.

#### Workflow: See how a workspace is used (Idea — Later)

- **Goal:** a workspace owner sees which notes, views and workflows people use most.
- **Steps:** open a dashboard; pick a time range and filters; see views, edits and workflow runs; open a row to see the items behind a number. **Open:** all of this, and Analytics stays **Later** (D-221).
- **What good looks like:** numbers are easy to read, match what people did, and do not leak private items.
- **Example:** Maya checks which launch notes and boards the team opened this week.

### Guides

#### Guide: Review the workspace activity record (Proposal)

1. Open workspace settings → Activity (D-66).
2. Filter by item, agent or person, or search the record if you can see it (D-173, D-195).
3. Open an approval to see the scope it covered (D-23, D-46).
4. Export the record as CSV, JSON or a plain-text summary for a date range (D-219).
5. Set who can see the record and its retention in the same settings screen (D-218).

## How agents work in it

### Approvals and scope
Agents ask outside their scope; approvals cover one time or a lasting allow. A deny rule or the approver's own access limits what an approval can give. (D-23, D-46, D-216)

### Activity record
Every agent run, tool action and approval is written to the activity record. The record is append-only and keeps entries after an item is deleted. (D-66, D-217)

### Comments and the activity record
Agents read comments, reply in threads and resolve them inside scope (D-33, D-173). Agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope. (D-173)

### Reading stats (Idea)
An agent reads stats and writes a short summary or flags unusual use, inside permissions. **Open.** (D-23, D-45)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The approval screen: layout and how the reason is shown when the agent gives one.
- The activity record screen: filters, search and item history.
- Export layout for the record: files, columns and plain-text summary.
- How a retention change shows which entries will be removed.
- Every workspace keeps at least one owner.

## What is research

Old Approvals and Audit feature research describes other tools. It is not choices.

## What is an idea

- Rules that require two people to approve a sensitive action.
- Timed approval expiry.
- Requiring approval for some human actions, for example a large folder delete.
- Page view counts for notes and public pages.
- Workspace usage stats for people, views, tasks and workflows.
- Dashboards with charts and filters.
- Exporting an analytics report.
- An agent that explains a usage trend.

## Open questions

- Exact layout of the approval screen and the record screen (**Proposal**).
- How a retention change shows affected entries (**Proposal**).
- What Analytics covers.
- Which numbers are useful, and for whom.
- How the privacy promise and opt-in data rules apply to Analytics (D-89); who can see stats.
- Whether stats are per workspace, per person or both.
- How long Analytics data is kept, and how it works offline (D-59).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Approvals and Audit feature research](../../research/approvals-and-audit/feature-research.md)
