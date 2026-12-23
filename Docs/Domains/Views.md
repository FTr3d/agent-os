# Views and databases

_Status: partly **Decided**, partly **Proposal** and **Idea**. Open items are marked **Open**. Includes Forms (merged 2026-12-23). Last mapped: 2026-12-23._

## What it is

**Decided.** A **database** is a group of items with fields. It comes in two modes (D-32):
- **Files-only database.** Built only from notes with fields. Every row is a Markdown note with fields in front matter (D-38). Any editor or IDE shows and edits it.
- **Full database.** Can hold anything: notes, app rows, integration data, and any other record a person wants to find or store. A row can be a note file or app data, and each row shows which kind it is (D-40).

A **view** is a saved set of rules: it picks sources (folders, tags, a database, tasks), filters, sort and a layout (list, table, board or calendar). It stores only the rules (D-36). Field types include text, number, date and time, checkbox, single and multiple choice, person, link to another item and file, plus formulas, rollups, two-way links and custom types (D-39).

**Decided.** A **form** is made from a full database or view: pick the fields and share a form link (like a public link, D-28). Answers become rows: notes or app data (D-40, D-78). The form itself is a view over a database, not a new store. A public link can allow view, comment or edit, the sharer picks the level, and the link can be turned off (D-28). Nothing is public unless someone chooses it (D-22). Custom roles can limit actions, folders and fields (D-37). Notifications reach people in four channels (D-43). Agents can read comments through Agent OS (D-33).

**Proposal.** A form is a clean page that anyone with the link can open, inside or outside the workspace, with no access to the rest of the workspace. The form builder starts from a full database or view: a person picks the fields to show, sets labels and help text, marks fields as required, sets the order, picks the choice options from the field, and writes the message people see after they send. Each answer creates one row: a task note, a Markdown note or an app-data row (D-40, D-78). The form shows the workspace name and a short description. People with the right role can see answers arrive and get a notification (D-43).

## What it is not

- Not a copy of the items. A view shows items; it does not own them (D-36).
- Not only for notes. A view can read both database modes (D-32, D-40).
- Not a file format. Views are app data (D-13).
- Not a separate place where answers live. Answers are rows in the database or view the form came from (D-78).
- Not outside tools only. Forms are part of Agent OS (D-78).
- Not a way into the workspace. A form link lets a person fill in the form, not browse other files (D-22, D-28).
- Not public by default. A form is shared only when someone shares the link, and the link can be turned off (D-22, D-28).

## How people work in it

### Workflow: Track projects in a files-only database (Proposal)

- **Goal:** see project notes as a table and a board.
- **Steps:** create a files-only database `Projects` (D-32); each row is a note in `projects/` with fields like `status` and `due` at the top (D-38, D-39); open the table view and a board view grouped by `status` (D-36). Editing the field on the board edits the note file.
- **What good looks like:** notes stay editable in any editor, and views stay in step.
- **Example:** `Launch.md` has `status: doing` and `due: 2026-12-22`. Moving its card to `done` changes the field in the file.

### Workflow: Bring outside data into a full database (Proposal)

- **Goal:** see project notes and task tracker items in one board.
- **Steps:** create a full database; add note rows from `projects/`; add data rows from an integration; a note row opens its file and a data row opens the app record (D-40). **Open:** how integration data arrives (see [Connections](Connections.md)).
- **What good looks like:** notes stay files, and app data joins them as rows.
- **Example:** the `Projects` board shows notes from the folder and rows from a tracker integration.

### Workflow: Collect requests from outside the workspace (Proposal)

- **Goal:** let people outside the team send requests into one place.
- **Steps:** create the `Requests` full database with fields `name`, `type`, `details` and `status` (D-32, D-39); open Form builder and pick fields `name`, `type` and `details` (D-78); mark `name` and `details` as required and write a short help line for `type` (**Proposal**); share the form link (like a public link, D-28); Sam opens the link, fills it in and sends; a new row appears in `Requests` (D-78); Maya gets a notification (D-43) and sees the row on the board by `status` (D-36).
- **What good looks like:** answers go straight into the database, the link can be turned off at any time, and the board shows the new row at once (D-28, D-36, D-78).
- **Example:** Maya makes a "Request" form from `Requests`. Sam fills it in; a new row appears in `Requests`.

### Workflow: Collect answers as notes in a folder (Proposal)

- **Goal:** keep each answer as a Markdown file anyone can edit in any editor.
- **Steps:** make a full database `Feedback` whose rows are notes in `feedback/` with front matter fields `topic`, `rating` and `notes` (D-38, D-40); build a form from it and pick those fields (D-78); share the link (D-28); an answer becomes `feedback/2026-12-22-<name>.md` with the field values at the top (D-13, D-38, D-40); agents can read and edit the note file like any note (**Proposal**).
- **What good looks like:** the answer is a real file, and the database view lists it with the other rows (D-13, D-36, D-40).
- **Example:** a reader sends feedback on the launch; `feedback/2026-12-22-reader.md` appears with `topic: launch` and `rating: 5`.

### Workflow: Close a form when enough answers arrive (Proposal)

- **Goal:** stop taking answers after the deadline.
- **Steps:** open the form settings; turn the link off or set a close date (**Proposal**); a person who opens the old link sees a short "This form is closed" message (**Proposal**); the rows already collected stay in the database (D-78).
- **What good looks like:** no new rows arrive after close, and old answers are kept.
- **Example:** Maya closes the launch feedback form on Friday; the 14 rows stay in `Feedback`.

### Guide: Save a view and put it on the home page (Proposal)

1. Open the items you want: a folder, a database or tasks.
2. Set filters and sort, then pick a layout: list, table, board or calendar (D-36).
3. Save the view with a name (for example "Launch work").
4. Place it on the workspace home, in a folder, or as a tab in a database (D-36, D-17).

### Guide: Build and share a form (Proposal)

1. Open the full database or view you want answers in (D-32, D-36).
2. Click New form (D-78).
3. Pick the fields to show, in order. Add labels and help text, and mark required fields (**Proposal**).
4. Pick what people see after they send: a thank-you message or a link to a public page (**Proposal**).
5. Preview the form as a visitor (**Proposal**).
6. Share the form link at the level you choose, or copy the link (D-28).
7. Check the first answer in the database and on a view (D-36, D-78).

### Guide: Fill in a form (Proposal)

1. Open the form link (D-28).
2. Fill in the fields. Required fields show a clear mark (**Proposal**).
3. Send the form.
4. See the message the owner wrote (**Proposal**).
5. If you have a workspace account, find your answer as a row in the database (D-40).

## How agents work in it

- Agents can read and edit note rows and their fields as files, inside their tools and scope (D-23, D-45). **Proposal:** agents use Agent OS tools to read and edit app-data rows; the tool list is open.
- Custom roles can restrict fields and items (D-37). **Open:** how field rules apply to agents and app-data rows.
- A view can be shown in an agent's context; **Open:** how agents use saved views.
- **Proposal:** an agent can draft a form from a database's fields: pick likely fields, write labels, help text and a thank-you message. A person checks and shares it (D-78).
- **Proposal:** an agent can read answers as rows and notes inside its scope (D-23, D-40, D-45), summarise answers, tag them, or turn an answer into a task note (D-20).
- **Proposal:** an answer can trigger a workflow or agent run, for example "when a new answer arrives, classify it and notify the owner". Whether a new form answer is a trigger is **Open** (D-51 lists several triggers; forms are not named yet).
- **Decided:** agent runs and file changes go in the activity record (D-66); agent actions stay inside scope, with approvals outside it (D-23, D-46).
- **Idea:** a form built from a chat description by an agent, ready for a person to share.
- **Idea:** an agent that answers simple questions from earlier form answers, inside permissions.

## What is decided

D-13, D-20, D-22, D-23, D-28, D-31, D-32, D-33, D-36, D-37, D-38, D-39, D-40, D-43, D-45, D-46, D-51, D-57, D-58, D-63, D-66, D-78. See [Decisions](../Decisions.md).

## What is proposed

- Board columns group by a single-choice field; calendar layout uses date fields; default layouts are list and table.
- Files-only database settings (which folder, which fields) are saved for the workspace; exact storage is **Open**.
- Rows from integrations arrive through [Connections](Connections.md).
- The form builder screen and the form page layout.
- Required fields, labels, help text, field order and the message after sending.
- Closing a form by turning the link off or setting a close date.
- A notification when an answer arrives, on the channels a person turned on (D-43).
- Form link levels: a form link is like a public link (D-28); view, comment and edit rules for forms are **Open**.
- File upload fields using the file field type (D-39), with files saved in the workspace folder (D-68).
- What the form page shows about the workspace: name and description only.

## What is research

Old views, forms and databases research describes boards, tables and databases in other tools. It is not a choice.

## What is an idea

- Gallery, timeline and map layouts.
- Public views.
- View templates in a marketplace.
- Prefilled answers through link parameters.
- Conditional fields and multiple pages.
- Answer limits, close dates and a "form is full" message.
- Form templates in a marketplace (see [Marketplace](Marketplace.md)).
- Embedded forms in public pages (Publishing is a Later row).
- A public answers page or a shared results view.
- Payment fields (tied to Billing and Usage, Q-68 deferred).
- Duplicate-answer checks and "send me a copy" by email.

## Open questions

- Conversion between files-only and full databases; how a files-only database's settings are stored.
- The exact filter, sort and grouping rules; sharing a view or making a view public.
- How custom field types are defined; how formulas and rollups run for agents.
- Form details: required fields, limits, notifications and closing a form (from Q-67).
- Who can create, share and close a form; how custom roles and per-field rules apply (D-37, Q-50).
- Whether people who fill in a form must sign in, or whether all forms are open to anyone with the link (D-28, D-78).
- Spam and abuse controls for public form links (see [Security, privacy and compliance](Security-privacy-and-compliance.md)). **Open.**
- How a form over a view with mixed note rows and app rows picks where an answer lands (D-40).
- File upload size limits and plan limits (D-61); storage use of uploaded files.
- Whether form answers can start an agent or workflow (D-51).
- Whether answers can be edited or deleted by the person who sent them.
- What a form link shows when it is closed or the form is deleted.
- Role default powers are deferred to a later roles session (Q-50).

## Research

- [Views feature research](../../research/views/feature-research.md)
- [Forms feature research](../../research/forms/feature-research.md)
