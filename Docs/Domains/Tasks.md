# Tasks

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-20._

## What it is

**Decided.** A task is a note with fields, such as status and due date. A task can also be captured as a quick checkbox line in any note; clicking the line opens the full task note (D-20). The task note is the source of truth: the checkbox line, the board and the calendar read status from it. Ticking the line marks the task done; ticking the task note updates the line (D-25).

Fields sit at the top of the task note as front matter (for example `status: todo`, `due: 2026-12-22`) so any editor or IDE shows them (D-38). Field types include the full set (D-39).

## What it is not

- Not an app-only record. A task is a real file (D-20, D-38).
- Not a checkbox line with its own hidden copy. The task note is the source (D-25).
- Not a view. Boards and calendars show tasks; views store only rules (D-36).

## How people work in it

### Workflow: Capture a task in a meeting note (Proposal)

- **Goal:** remember a follow-up without leaving the note.
- **Steps:** type `- [ ] Call Sam` in the note; Agent OS makes the task note and links the line to it (D-20, D-25 — the exact link syntax is **Open**); click the line to open the task note; add `due: 2026-12-22` and details (D-38); the board shows it (D-36); tick the line when done, and the task note status changes too (D-25).
- **What good looks like:** one quick line, a full task note behind it, and no second source of truth.
- **Example:** in `Launch plan.md`, `- [ ] Call Sam` opens `Call Sam.md`. The due date shows on a calendar layout; the card sits in the board's `todo` column.

### Workflow: Plan the week (Proposal)

- **Goal:** see what is open and due soon.
- **Steps:** save a view over task notes: filter `status` not `done`, sort by `due`, layout list or board by status (D-36); add a calendar layout of due dates. **Open:** task reminders and recurring tasks.
- **What good looks like:** the open work and the due dates are in one place.

### Guide: Create and finish a task (Proposal)

1. In any note, type `- [ ]` and the task text.
2. Click the text to open the task note.
3. Add details in the body; set `status` and `due` at the top.
4. Tick the checkbox in either place (D-25).

## How agents work in it

**Proposal:** agents can create and edit task notes as files inside their tools and scope (D-23, D-45). **Open:** the exact tools; whether agents can tick quick lines; reminders. Comments on tasks live in Agent OS data (D-33).

## What is decided

D-20, D-25, D-36, D-38, D-39, D-58. See [Decisions](../Decisions.md).

## What is proposed

- Where task notes live: a `tasks/` folder or beside the parent note. **Open** (needs a data-model check before it is settled).
- Default status choices: `todo`, `doing`, `done` are examples only; the default list is **Open**.
- How the link between a quick line and a task note is stored in Markdown. **Open**.
- Subtasks as a checklist in the task note body.

## What is research

No dedicated task research file. In the old map, tasks were tied to Views and Calendar deadlines. See [Views research](../../research/views/feature-research.md) and [Calendar research](../../research/calendar/feature-research.md). Not choices.

## What is an idea

- Recurring tasks.
- Reminders.
- Task templates.
- Assigning a task to a person or to an agent.

## Open questions

- Where task notes live and the exact quick-line syntax; default status values.
- What happens when a task note or its parent note is deleted or renamed.
- Role default powers are deferred to a later roles session (Q-50).

## Research

- [Views feature research](../../research/views/feature-research.md)
- [Calendar feature research](../../research/calendar/feature-research.md)
