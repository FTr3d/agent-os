# Canvas

_This doc describes the Canvas domain. Includes Workflows (D-188). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Canvas owns whiteboards (canvas files, cards, frames, connections, present mode), the workflow builder and workflow rules (triggers, steps, actions, run controls, run history), canvas and workflow templates, permissions and public links for canvases, and the canvas file and where canvases live. It does not own agents themselves (Agents), webhooks and plugins that start workflows or add cards (Connections and plugins), versions and branches (History and restore), the tasks, views, events or notes that cards show (their domains), or the shell layout (App shell). (D-257)

### Canvas is in the core product
Canvas is a Core row: part of the agreed base product. (D-81, D-79)

### A blank surface that holds anything and links it
A canvas is a blank surface that can hold anything in different view formats. Cards and nodes cover notes, files, images, links, tasks, views and boards, calendar events, database rows and text cards. A note, file or image card shows live content and opens the real item; a task card ticks the real task; a view or database row card shows live rows, and editing a card edits the real item. Web pages appear as link cards, not embedded pages. Everything works offline like the rest of the app (D-59) and syncs (D-52). (D-259)

Cards and nodes can be connected with lines and arrows the way workflow nodes connect, and this linking is a general canvas feature, not only for workflows. A canvas can group items in frames, show a card or group in different view formats such as a card, a list, a table or a board (**Proposal** for the formats), and zoom from a small map to a single note. A canvas can open in a tab or a split pane, and a person can present it full screen. (D-259, D-266)

### A canvas is a file on a whiteboard
**Proposal.** A canvas is an infinite whiteboard that lives as a file in a workspace folder, for example `canvases/launch.canvas`. It uses the open JSON Canvas format that other tools can read (JSON Canvas is one such open format — **Research**). A canvas is a real file, so it syncs, has history and exports like other files (D-13, D-57, D-58).

### Canvas files and where canvases live
A whiteboard canvas is a real `.canvas` file in a workspace folder, in the open JSON Canvas format that other tools can read. New canvases go in `canvases/` by default or in the folder the person picks. Workflows built on the same canvas-like surface are saved as workspace app data, not files, because they hold triggers, approvals and run rules that are not board content. (D-258)

### Live co-editing on a canvas
Live co-editing on a canvas is part of the base product (D-96): people on the same canvas see each other's presence and cursors, and their edits merge live like notes (D-105). An agent working on a canvas shows live presence and diffs after approval. Timers, voting and dot-voting stay **Ideas**. (D-265)

### Permissions and public links for canvases
A canvas uses the permissions of the folder it lives in. A card or node shows content from an item only if the viewer can open that item; otherwise it shows a locked placeholder. A public link to a canvas shows the layout and the text on the board, and shows linked notes and files only when the sharer turns them on, following what a public link shows (D-209). Connectors show only between items the viewer can see. (D-262)

### Canvas on a phone and limits
A canvas opens on a phone for viewing, panning, zooming and simple edits (moving cards, adding text cards and comments). Heavy work (frames, connectors, the workflow builder) stays on web and desktop. A canvas holds thousands of cards (numbers in NFR-07); large images follow the file size limits (D-124). (D-263)

### Workflows use a canvas-like builder
Automations use agents and a workflow builder. Schedules and triggers can start agents through a setup screen that picks the trigger, agent and scope (D-51, D-67). Agent OS also has a separate workflow builder: a canvas-like builder with triggers, steps and actions, separate from agents (D-67). The workflow builder belongs to this domain and uses the same canvas surface (D-188, D-264). Each agent run follows the agent's scope and approvals (D-51).

A workflow can start an agent (with its scope and approvals) or use simple workspace actions: create or edit a note, add a comment, send a notification, wait or delay, and branch on a condition. Outside tools connect through plugins and webhooks. (D-71, D-186)

### Workflow builder shape and testing
The builder is the same canvas surface: triggers are start nodes, steps are nodes, and lines connect them; branching on a condition is a step. Simple flows with branches are in the base (loops stay an **Idea**). A Test button runs the workflow on a chosen sample item (for example one file) and shows what each step would do before any real change; turning the workflow on runs it for real. (D-264)

### Who can create and turn on workflows
Workflows belong to the workspace. Any member can build, test and save a draft. Turning a workflow on, editing a live one or deleting it needs owners, admins or a custom role with the manage workflows permission. A personal workflow owned by one person can start only their personal agent, and its owner turns it on. Every run follows the agent's scope and approvals (D-51). A workflow can run as often as the plan's cloud agent time allows (D-61); exact run limits stay Open with Q-68. (D-260)

### Workflow run history and the activity record
Every workflow run shows in the activity record (D-66) and in a run history inside the workflow builder: time, trigger, what each step did, the result and any error. A failed step marks the run failed and a person can retry. People who can manage workflows can pause, test or turn off a workflow (D-172). Run history follows the workspace's retention (D-218). (D-261)

### Templates and extras
Canvas templates and workflow templates live in the sharing library (D-183). Present mode (the board full screen, moving frame to frame) is in the base. (D-266)

## What it is not

- Not only the workflow builder. Canvas is a general surface; the workflow builder (D-67) uses the same canvas surface in this same domain (D-188).
- Not a closed store. A canvas is a file in the workspace folder (D-13, D-258).
- Not required to build workflows. Agents and workflows exist without a whiteboard canvas (D-67, D-172).
- Not a separate database. Cards on a canvas show notes, tasks, events, views or database rows that live where they normally live (D-13, D-36, D-40, D-259).
- Not static copies. Cards show live content and edit the real item (D-259).
- Not only cards. Connectors link any items the way workflow nodes connect (D-259).
- Not single-editor. Live co-editing is in the base product (D-265).
- Not the full workflow builder on a phone (D-263).
- Not agents only. A separate workflow builder exists (D-67).
- Not plugins only. Outside tools like n8n can connect through plugins, but Agent OS has its own builder (D-67).
- Not a way around permissions. Agent steps follow the agent's scope and approvals (D-51); cards and connectors follow item permissions (D-262).

## How people work in it

### Workflows

#### Workflow: Plan a launch on a whiteboard (Proposal)

- **Goal:** see the launch plan, its notes, people and tasks on one board.
- **Steps:** create `canvases/launch.canvas` (D-258); drag in `Launch plan.md` and `Pricing.md` as note cards (D-13, D-259); add the banner image (D-68, D-76); add task cards from the "Launch work" view (D-36); group them in frames named "Week 1", "Week 2" and "Launch day"; connect a note to a task with a labelled arrow, the way workflow nodes connect (D-259); a comment on the canvas opens a thread (D-33).
- **What good looks like:** cards show live content from the real notes and tasks; editing a card edits the real note or task (D-13, D-36, D-259).
- **Example:** Maya builds a launch board with three frames. When she ticks a task card, the task and the board view change too (D-25, D-132).

#### Workflow: Wire a workflow visually (Proposal)

- **Goal:** lay out an automation from trigger to action and test it.
- **Steps:** open the workflow builder on its canvas (D-67, D-264); add a trigger (every Monday at 8, a new file in `inbox/`) (D-51, D-67); add steps: start the notes helper, or a simple action such as create a note, add a comment, send a notification, wait, or branch on a condition (D-71); draw the lines between steps (D-264); click Test to run it once on a sample item and see what each step would do (D-264); turn it on; each run shows in the run history and the activity record (D-66, D-261).
- **What good looks like:** steps and branches are clear, the test shows what each step did before real changes, and runs follow the agent's scope and approvals (D-23, D-51).
- **Example:** Sam wires "new file in `inbox/` → classify with notes helper → if tagged receipt, move to `receipts/`" and tests it with one file.

#### Workflow: Weekly planning run (Proposal)

- **Goal:** every Monday, have an agent write a weekly plan.
- **Steps:** open the workflow builder; pick the trigger "every Monday at 8" (D-67); add a step that starts the notes helper on `notes/` (D-51, D-67); save the draft, then an owner or a role with the manage workflows permission turns it on (D-260); the run follows the agent's scope and approvals (D-51).
- **What good looks like:** the workflow runs on time, the result is easy to find, and each run shows in the run history (D-261).
- **Example:** every Monday at 8 → the notes helper → folder `notes/` → writes `Weekly plan.md`.

#### Workflow: Start an agent from a new file (Proposal)

- **Goal:** when a new file lands in `inbox/`, an agent sorts it.
- **Steps:** pick the trigger "a new file in a folder" (D-51); choose `inbox/`; pick the agent and its scope (D-67); the agent runs and asks for anything outside its scope (D-23).
- **What good looks like:** new files get handled without a person starting the run.
- **Example:** Maya shares a link to her phone. `inbox/2026-12-21-recipe.md` appears. The notes helper adds `tags: [recipe]` and moves it to `recipes/`.

#### Workflow: Build a map with an agent (Proposal)

- **Goal:** turn a folder of notes into a visual map.
- **Steps:** ask the notes helper: "Make a canvas in `canvases/` that maps the notes in `notes/launch/` and links between them"; the agent reads the notes and their links (D-62) inside its scope (D-23), creates the canvas file with cards and lines, and links related notes; the run and file change go in the activity record (D-66); the canvas has a named version in history (D-58); Maya moves cards and adds her own.
- **What good looks like:** the canvas is a real file, and the agent's change can be reviewed and restored (D-58, D-66).
- **Example:** Maya gets `canvases/launch-map.canvas` with 14 note cards and 9 links, then arranges them in three frames.

#### Workflow: Present a canvas (Proposal)

- **Goal:** walk a team through the launch board on a call.
- **Steps:** open the canvas and click Present (D-266); the canvas fills the screen; zoom to a frame and move between frames; the board is offline-ready like the rest of the app (D-59); people comment on cards (D-33).
- **What good looks like:** the board fills the screen and is easy to read on a call.
- **Example:** Maya presents the three launch frames in the weekly call.

### Guides

#### Guide: Create your first canvas (Proposal)

1. Pick New canvas in a folder, or use a canvas template (D-69, D-36, D-183); new canvases go in `canvases/` by default or the folder you pick (D-258).
2. Drag notes, files, images, tasks, views or events from the sidebar or file tree onto the canvas (D-13, D-36, D-259).
3. Drag from a card's edge to another card to connect them, and label the line (**Proposal**, D-259).
4. Group cards in a frame and name it (**Proposal**).
5. Zoom with the mouse wheel or shortcuts; pan by dragging empty space (**Proposal**).
6. Add a comment on any card (D-33). Close the canvas; it saves as a file with a version (D-58).

#### Guide: Build your first workflow (Proposal)

1. Open the workflow builder and choose a trigger: a schedule, a new comment, a new file, a new mail or an outside event through a plugin (D-51, D-67).
2. Add a step: start an agent, or use a simple workspace action (D-71).
3. Pick the agent, its scope and approvals (D-23, D-67).
4. Connect the steps and add branches where needed (D-264).
5. Click Test on a sample item, then have an owner or a role with the manage workflows permission turn it on (D-260, D-264).
6. Check the run history and the activity record to see each run (D-66, D-261).

## How agents work in it

### Agents read canvas files
**Proposal:** agents read canvas files as structured nodes and edges: cards, text, positions and arrows.

### Agents create and change canvases
**Proposal:** agents can create a canvas, add, move, group and connect cards, fill a frame with notes from a folder, turn cards into tasks or notes, and summarise a canvas into a note. All changes stay inside the agent's scope (D-23) and go in the activity record (D-66).

Every agent change creates a named version in history (D-58, D-66; the message format is **Proposal**).

### Agents and the workflow builder
**Proposal:** agents can inspect a workflow drawn in the builder, suggest a branch or fix a failing step, and test-run it on a sample item (D-67, D-71, D-264).

### Agents show presence on a canvas
An agent working on a canvas shows live presence and diffs after approval (D-265).

### A workflow can start an agent
A workflow can start an agent run; the run follows the agent's scope and approvals. (D-51, D-67)

### Agents start without the builder
Agents can also be started by a person, a schedule or a trigger without the builder. (D-51, D-172)

### Every run is recorded
Every workflow run and agent action is recorded in the workspace activity record (D-66, D-261).

### Plugins and canvas pieces
**Proposal:** plugins can add new card types, tools and panels to Canvas (D-80). A plugin trigger can start a workflow or an agent run through a webhook or event (D-186). Plugins cannot change the core shell layout (D-180).

### Ideas for agent canvases
- **Idea:** an agent that builds a whiteboard from a meeting note (see [Calendar](Calendar.md)) or a task view.
- **Idea:** multi-agent canvases where different helpers work on separate frames.

### Open items for agents
Which canvas tools agents get (D-45, D-171) is **Proposal**. Whether agents can drive the canvas view in real time is **Open**.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Canvas card look, connectors: lines and arrows with labels, groups and frames, colours and simple styles.
- Different view formats for cards and groups (for example card, list, table, board) and how a person switches between them (D-259).
- Canvas UI: zoom, mini-map, present mode, grid, snapping and templates.
- Canvas as a tab in a folder or beside notes in a split pane (D-65).
- The workflow builder canvas: step, branch and test result screens, and the exact branch and test details (D-264).
- Run history layout, retry screen and run messages (D-261).
- Offline canvas editing and sync (D-52, D-59).
- Phone layout details for canvas (D-263).
- How the builder may shape the rest: card look, gestures, layout, shortcuts and animation that follow the settled items.
- Where canvases live by default and how the canvas file schema maps to JSON Canvas (D-258).

## What is research

The old Canvas feature research describes whiteboard tools (Miro, FigJam, Excalidraw, tldraw) and other visual tools. It is not a choice. Old Workflows research describes other tools like n8n; it is not a choice either. Related old research: [Workflows](../../research/workflows/feature-research.md) and [Views](../../research/views/feature-research.md).

## What is an idea

- A graph view of backlinks shown as a canvas (see [Editor](Editor.md)).
- Drawing and handwriting with a pen or finger.
- Export a canvas as an image, PDF or SVG.
- Timers, voting and dot-voting for workshops.
- Version history of a canvas with visual diff.
- Embedding a view, calendar, form or chat as a live card beyond the settled card kinds.
- Loops in workflows.
- An agent that builds a whiteboard from a meeting note or a task view.
- Multi-agent canvases where different helpers work on separate frames.

## Open questions

- How live cards and connectors stay in step when the real item changes, and what a card shows offline (D-59, D-259).
- How branches and merges work on canvas files (D-52, D-58, D-237).
- Exact card and node limits on a canvas (NFR-07, D-263).
- Phone layout details (**Proposal**, D-263).
- Whether agents can drive a canvas view in real time (D-45, D-259).
- Which canvas and workflow items land in Version 0.1 (Q-72, Q-74).

## Research

- [Canvas feature research](../../research/canvas/feature-research.md)
- [Workflows feature research](../../research/workflows/feature-research.md)
