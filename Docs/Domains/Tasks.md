# Tasks

_This doc describes the Tasks domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### A task is an app record with fields
A task is a record in Agent OS data with fields such as status and due date, and a body for details. A task can also be captured as a quick checkbox line in any note; clicking the line opens the task in its own task view in the app. (D-132, D-20 superseded)

### The task is the source of truth
The task record is the source of truth: the checkbox line, the board and the calendar read status from it. Ticking the line marks the task done; ticking the task in the app updates the line. (D-25, D-132)

### The quick line links to the task
The task text in a quick line is a standard Markdown link to an Agent OS task address, for example `- [ ] [Call Sam](agent-os://tasks/<id>)`. The link opens the task in Agent OS. Other editors show the link text and the link does not open. Ticking the box in an outside editor changes the Markdown line, and Agent OS reads the line and updates the task. (D-133, D-25)

### Fields and default status
Tasks carry fields such as `status: todo` and `due: 2026-12-22`, and field types include the full set. (D-39, D-132)

The default `status` field is a single choice with `todo`, `doing` and `done`. A workspace can change the list. Ticking a task sets `done`; unticking sets `todo`. (D-128, D-25)

### Task view, comments and history
Each task opens in its own view in the app, where its fields and body are edited like a note. Comments live in Agent OS data, linked to the task. (D-132, D-33)

Task history follows the task record. File history, branches and merges (D-58) cover files, not task records. (D-132, D-58)

### Rename, delete and export round trips
Task links point to the task record ID. Deleting a task leaves the link text in the note and the link shows as broken; a restore brings it back. Deleting the parent note does not delete its tasks. (D-132, D-103, D-129)

Export writes tasks as open Markdown notes with fields in front matter and as CSV, with task links in exported notes rewritten to the exported task file path. Import maps them back to the task address. An export imported into a fresh workspace gives back the same tasks with the same fields, values, comments and links. (D-132, D-133)

## What it is not

- Not a file. A task is an app record, not a Markdown note (D-132; D-20 superseded).
- Not a checkbox line with its own hidden copy. The task record is the source (D-25).
- Not a view. Boards and calendars show tasks; views store only rules (D-36).
- Not owned by Editor or history files. Task views and fields belong to this domain (D-126); file versions belong to History and Restore (D-58).

## How people work in it

### Workflows

#### Workflow: Capture a task in a meeting note (Proposal)

- **Goal:** remember a follow-up without leaving the note.
- **Steps:** type `- [ ] Call Sam` in the note; Agent OS makes the task and links the line to it with a standard Markdown link (D-132, D-133); click the line to open the task view; add `due: 2026-12-22` and details (D-132); the board shows it (D-36); tick the line when done, and the task status changes too (D-25, D-128).
- **What good looks like:** one quick line, a full task behind it, and no second source of truth.
- **Example:** in `Launch plan.md`, `- [ ] Call Sam` opens the task "Call Sam". The due date shows on a calendar layout; the card sits in the board's `todo` column.

#### Workflow: Plan the week (Proposal)

- **Goal:** see what is open and due soon.
- **Steps:** save a view over tasks: filter `status` not `done`, sort by `due`, layout list or board by status (D-36); add a calendar layout of due dates. **Open:** task reminders and recurring tasks stay **Idea** (D-130).
- **What good looks like:** the open work and the due dates are in one place.

### Guides

#### Guide: Create and finish a task (Proposal)

1. In any note, type `- [ ]` and the task text.
2. Click the text to open the task view.
3. Add details in the body; set `status` and `due`.
4. Tick the checkbox in either place (D-25).

## How agents work in it

### Agents handle tasks like people
Inside their scope, agents do everything a person can do with tasks: write a quick line, create and edit a task, and tick or untick the line or the task. This follows agent and user parity. (D-131, D-25, D-98, D-23)

### Agents use task tools
Agents reach tasks through Agent OS tools inside their scope, not as files. The exact tools are part of the MCP and tool design (**Proposal**; D-171). Comments on tasks live in Agent OS data. (D-132, D-45, D-33)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Subtasks as a checklist in the task body (Q-123 stayed **Proposal**).
- Task reminders and recurring tasks stay **Idea** (D-130).

## What is research

No dedicated task research file. In the old map, tasks were tied to Views and Calendar deadlines. See [Views research](../../research/views/feature-research.md) and [Calendar research](../../research/calendar/feature-research.md). Not choices.

## What is an idea

- Recurring tasks (D-130).
- Task reminders (D-130).
- Task templates.
- Assigning a task to a person or to an agent.

## Open questions

- Role default powers are **Open** (Q-50).

## Research

- [Views feature research](../../research/views/feature-research.md)
- [Calendar feature research](../../research/calendar/feature-research.md)
