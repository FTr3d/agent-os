# Canvas

_This doc describes the Canvas domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-22._

## What it is

### Canvas is in the core product
Canvas is a Core row: part of the agreed base product. (D-81; D-79)

### Workflows use a canvas-like builder
Agent OS has a separate workflow builder: a canvas-like builder with triggers, steps and actions, separate from agents. Workflows can start an agent or use simple workspace actions, and outside tools connect through plugins and webhooks. (D-67, D-71)

### Files, links and history
Notes, files and images are real files in workspace folders. Links work as standard Markdown and wiki links. Every change has a named version and history works like Git. Every app works offline. Every agent run and file change goes in the activity record. Plugins can add code and UI pieces. (D-13, D-19, D-30, D-68, D-62, D-58, D-59, D-66, D-80)

### A canvas is a file on a whiteboard
**Proposal.** A canvas is an infinite whiteboard that lives as a file in a workspace folder, for example `canvases/launch.canvas`. On it, people place notes, files, images, links, tasks, views, calendar events, text cards, shapes and workflow steps. They move them freely, group them in frames, draw arrows and lines between them, and zoom from a small map to a single note. A canvas can open in a tab or a split pane, and a person can present it full screen. A canvas is a real file, so it syncs, has history and exports like other files (D-13, D-57, D-58). It uses an open file format that other tools can read (**Proposal**; JSON Canvas is one such open format — **Research**).

## What it is not

- Not only the workflow builder. Canvas is a general whiteboard; the workflow builder (D-67) is one possible use or sibling feature (**Open** how the two connect).
- Not a closed store. A canvas is a file in the workspace folder (D-13).
- Not required to build workflows. Workflows exist without Canvas (D-67).
- Not a separate database. Cards on a canvas can show notes, tasks, events, views or database rows that live where they normally live (D-13, D-36, D-40).

## How people work in it

### Workflows

#### Workflow: Plan a launch on a whiteboard (Proposal)

- **Goal:** see the launch plan, its notes, people and tasks on one board.
- **Steps:** create `canvases/launch.canvas`; drag in `Launch plan.md` and `Pricing.md` as note cards (D-13); add the banner image (D-68, D-76); add task cards from the "Launch work" view (D-36); group them in frames named "Week 1", "Week 2" and "Launch day"; connect a note to a task with a labelled arrow; a comment on the canvas opens a thread (D-33).
- **What good looks like:** cards show live content from the real notes and tasks; editing a card edits the real note or task (D-13, D-36).
- **Example:** Maya builds a launch board with three frames. When she ticks a task card, the task and the board view change too (D-25, D-132).

#### Workflow: Wire a workflow visually (Proposal)

- **Goal:** lay out an automation from trigger to action and test it.
- **Steps:** open the workflow builder on its canvas (D-67); add a trigger (every Monday at 8, a new file in `inbox/`) (D-51, D-67); add steps: start the notes helper, or a simple action such as create a note, add a comment, send a notification, wait, or branch on a condition (D-71); draw the lines between steps; click Test to run it once (**Proposal**); turn it on; each run shows in the activity record (D-66).
- **What good looks like:** steps and branches are clear, the test shows what each step did, and runs follow the agent's scope and approvals (D-23, D-51).
- **Example:** Sam wires "new file in `inbox/` → classify with notes helper → if tagged receipt, move to `receipts/`" and tests it with one file.

#### Workflow: Build a map with an agent (Proposal)

- **Goal:** turn a folder of notes into a visual map.
- **Steps:** ask the notes helper: "Make a canvas in `canvases/` that maps the notes in `notes/launch/` and links between them"; the agent reads the notes and their links (D-62) inside its scope (D-23), creates the canvas file with cards and lines, and links related notes; the run and file change go in the activity record (D-66); the canvas has a named version in history (D-58); Maya moves cards and adds her own.
- **What good looks like:** the canvas is a real file, and the agent's change can be reviewed and restored (D-58, D-66).
- **Example:** Maya gets `canvases/launch-map.canvas` with 14 note cards and 9 links, then arranges them in three frames.

#### Workflow: Present a canvas (Proposal)

- **Goal:** walk a team through the launch board on a call.
- **Steps:** open the canvas and click Present (**Proposal**); the canvas fills the screen; zoom to a frame and move between frames; the board is offline-ready like the rest of the app (D-59); people comment on cards (D-33).
- **What good looks like:** the board fills the screen and is easy to read on a call.
- **Example:** Maya presents the three launch frames in the weekly call.

### Guides

#### Guide: Create your first canvas (Proposal)

1. Pick New canvas in a folder, or use a canvas template (D-69, D-36).
2. Drag notes, files, images, tasks, views or events from the sidebar or file tree onto the canvas (D-13, D-36).
3. Drag from a card's edge to another card to connect them, and label the line (**Proposal**).
4. Group cards in a frame and name it (**Proposal**).
5. Zoom with the mouse wheel or shortcuts; pan by dragging empty space (**Proposal**).
6. Add a comment on any card (D-33). Close the canvas; it saves as a file with a version (D-58).

## How agents work in it

### Agents read canvas files
**Proposal:** agents read canvas files as structured nodes and edges: cards, text, positions and arrows.

### Agents create and change canvases
**Proposal:** agents can create a canvas, add, move, group and connect cards, fill a frame with notes from a folder, turn cards into tasks or notes, and summarise a canvas into a note. All changes stay inside the agent's scope (D-23) and go in the activity record (D-66).

Every agent change creates a named version in history (D-58, D-66; the message format is **Proposal**).

### Agents and the workflow builder
**Proposal:** agents can inspect a workflow drawn in the builder, suggest a branch or fix a failing step, and test-run it (D-67, D-71).

### Plugins and canvas pieces
**Proposal:** plugins can add new card types, tools and panels to Canvas (D-80).

### Ideas for agent canvases
- **Idea:** an agent that builds a whiteboard from a meeting note (see [Calendar](Calendar.md)) or a task view.
- **Idea:** multi-agent canvases where different helpers work on separate frames.

### Open items for agents
Which canvas tools agents get (D-45), and whether agents can drive the canvas view in real time. **Open**

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Canvas as a file in the workspace folder, with an open file format other tools can open.
- Canvas elements: notes, files, images, links, tasks, views, calendar events, database rows, text cards, shapes, frames and workflow steps.
- Cards that show live content and open the real note, task, event or view.
- Connections: lines and arrows with labels; groups and frames; colours and simple styles.
- Canvas UI: zoom, mini-map, present mode, grid, snapping and templates.
- Canvas as a tab in a folder or beside notes in a split pane (D-65).
- The workflow builder uses a canvas-like surface (D-67) and sample workflow templates.
- Offline canvas editing and sync (D-52, D-59).
- How the builder may shape the rest: card look, gestures, layout, shortcuts and animation that follow the settled items.

## What is research

The old Canvas feature research describes whiteboard tools (Miro, FigJam, Excalidraw, tldraw) and other visual tools. It is not a choice. Related old research: [Workflows](../../research/workflows/feature-research.md) and [Views](../../research/views/feature-research.md).

## What is an idea

- Canvas templates in a marketplace (see [Connections and plugins](Connections-and-plugins.md)).
- Presentation mode with slide-like frames.
- A graph view of backlinks shown as a canvas (see [Editor](Editor.md)).
- Drawing and handwriting with a pen or finger.
- Embedding a view, calendar, form or chat as a live card.
- Export a canvas as an image, PDF or SVG.
- Live cursors and co-editing on a canvas (live collaboration is core, D-96; the details are **Open** in Editor).
- Timers, voting and dot-voting for workshops.
- Version history of a canvas with visual diff.

## Open questions

- What Canvas holds exactly, and whether it is one general feature or also the base for the workflow builder (D-67).
- The canvas file format and where canvases live in the folder tree.
- How live cards (notes, tasks, views) and links stay in step when the real item changes, and what a card shows offline (D-59).
- How branches and merges work on canvas files (D-52, D-58).
- Limits: how many cards a canvas can hold, and how large files can be (D-61).
- How a canvas looks and works on a phone (D-54).
- Permissions on a canvas and the items it shows (D-37); what a public link to a canvas shows (D-28).
- Which Canvas items belong in the core set (Q-72).

## Research

- [Canvas feature research](../../research/canvas/feature-research.md)
