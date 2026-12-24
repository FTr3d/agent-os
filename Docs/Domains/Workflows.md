# Workflows

_This doc describes the Workflows domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-21._

## What it is

### Automations use agents and a workflow builder
Schedules and triggers can start agents through a setup screen that picks the trigger, agent and scope. (D-51, D-67) Agent OS also has a separate workflow builder: a canvas-like builder with triggers, steps and actions, separate from agents. (D-67) Each agent run follows the agent's scope and approvals. (D-51)

### Workflow steps
A workflow can start an agent (with its scope and approvals) or use simple workspace actions: create or edit a note, add a comment, send a notification, wait or delay, and branch on a condition. Outside tools connect through plugins and webhooks. (D-71)

## What it is not

- Not agents only. A separate workflow builder exists (D-67).
- Not plugins only. Outside tools like n8n can connect through plugins, but Agent OS has its own builder (D-67).
- Not a way around permissions. Agent steps follow the agent's scope and approvals (D-51).

## How people work in it

### Workflows

#### Workflow: Weekly planning run (Proposal)

- **Goal:** every Monday, have an agent write a weekly plan.
- **Steps:** open the workflow builder; pick the trigger "every Monday at 8" (D-67); add a step that starts the notes helper on `notes/` (D-51, D-67); save and turn it on; the run follows the agent's scope and approvals (D-51).
- **What good looks like:** the workflow runs on time and the result is easy to find.
- **Example:** every Monday at 8 → the notes helper → folder `notes/` → writes `Weekly plan.md`.

#### Workflow: Start an agent from a new file (Proposal)

- **Goal:** when a new file lands in `inbox/`, an agent sorts it.
- **Steps:** pick the trigger "a new file in a folder" (D-51); choose `inbox/`; pick the agent and its scope (D-67); the agent runs and asks for anything outside its scope (D-23).
- **What good looks like:** new files get handled without a person starting the run.
- **Example:** Maya shares a link to her phone. `inbox/2026-12-21-recipe.md` appears. The notes helper adds `tags: [recipe]` and moves it to `recipes/`.

### Guides

#### Guide: Build your first workflow (Proposal)

1. Open the workflow builder and choose a trigger: a schedule, a new comment, a new file, a new mail or an outside event through a plugin (D-51, D-67).
2. Add a step: start an agent, or use a simple workspace action (D-71).
3. Pick the agent, its scope and approvals (D-23, D-67).
4. Test the workflow once, then turn it on.
5. Check the activity record to see each run (D-66).

## How agents work in it

### A workflow can start an agent
A workflow can start an agent run; the run follows the agent's scope and approvals. (D-51, D-67)

### Agents start without the builder
Agents can also be started by a person, a schedule or a trigger without the builder. (D-51)

### Every run is recorded
Every workflow run and agent action is recorded in the workspace activity record. (D-66)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- The builder canvas: steps, branches and a test button.
- Pause, run history and limits for each workflow.
- How outside tools are called through plugins and webhooks (D-71).

## What is research

Old Workflows feature research describes other tools like n8n. It is not choices.

## What is an idea

- A shared library of workflow templates.
- Workflows that call outside tools through plugins and webhooks.

## Open questions

- Who can create and turn on workflows; how many runs a plan allows (D-61).
- How workflow runs appear in the activity record (D-66).
- How the builder canvas looks and how branches and testing work (D-71).

## Research

- [Workflows feature research](../../research/workflows/feature-research.md)
