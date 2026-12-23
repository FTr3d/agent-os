# Approvals and audit

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-21._

## What it is

**Decided.** Agents act inside their scope without asking; outside it they must ask (D-23). Each approval can be for one time or a lasting allow for that step, and an agent's scope can be updated (D-46). Owners, admins and custom roles with the right permission can add workspace agents and choose their roles and scopes (D-29). A person can set limits on their own personal agent (D-23).

**Decided.** Each workspace keeps a full activity record: every agent run, tool action, approval, file change and sharing change is recorded with who or what did it, with filters per item (D-66). Who can see the record and how long it is kept are custom set per workspace (D-70).

## What it is not

- Not a free hand for agents. Work outside the scope waits for a person (D-23).
- Not only one-time prompts. An approval can last for a step (D-46).
- Not a hidden log. The activity record is shown to people (D-66).

## How people work in it

### Workflow: Approve one step and make it last (Proposal)

- **Goal:** let an agent edit a file outside its folder without asking every time.
- **Steps:** the agent asks to edit `Pricing.md`; the approval shows what it wants to do; Maya approves once, or chooses "always allow this step" (D-46); the agent continues; Maya can update the agent's scope later (D-46).
- **What good looks like:** the approval shows the exact action, and the lasting allow is easy to find and undo.
- **Example:** a workspace agent scoped to `notes/launch` asks to edit `Pricing.md`. Maya approves once. The activity record shows the approval and the change (D-66).

### Workflow: Check what happened to a note (Proposal)

- **Goal:** see who changed `Pricing.md` and why.
- **Steps:** open `Pricing.md` → Activity; see each agent run, tool action, approval, file change and sharing change with who or what did it (D-66); filter by agent or person.
- **What good looks like:** a person can trace a change in a few clicks.
- **Example:** the record shows "Claude Code changed the price line (approved by Maya, 10:12)" and "Sam turned off the public link".

### Guide: Review the workspace activity record (Proposal)

1. Open workspace settings → Activity (D-66).
2. Filter by item, agent or person.
3. Open an approval to see the scope it covered (D-23, D-46).
4. Export the record if needed (D-57).

## How agents work in it

- Agents ask outside their scope; approvals cover one time or a lasting allow (D-23, D-46).
- Every agent run, tool action and approval is written to the activity record (D-66).
- Agents can read comments through Agent OS (D-33). Whether an agent can read the activity record is **Open**.

## What is decided

D-23, D-29, D-46, D-66, D-70. See [Decisions](../Decisions.md).

## What is proposed

- The approval screen: what it shows and how a lasting allow is undone.
- The activity record screen: filters, search and item history.
- Export of the activity record as readable files (D-57).

## What is research

Old Approvals and Audit feature research describes other tools. It is not choices.

## What is an idea

- Approval requests sent to email or push (D-43).
- Rules that require two people to approve a sensitive action.

## Open questions

- How visibility is set per workspace and what it starts with (D-70); how per-item and per-field rules combine with approvals (D-37).
- Whether agents can read the activity record; how the record is exported (D-57).

## Research

- [Approvals and Audit feature research](../../research/approvals-and-audit/feature-research.md)
