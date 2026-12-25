# Views and databases

_This doc describes the Views and databases domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Includes Forms. Last mapped: 2026-12-24._

## What it is

### Databases hold items with fields
A **database** is a group of items with fields. Both database kinds exist: databases built from notes with fields (files) and databases that live only in Agent OS data (D-31). It comes in two modes (D-32):
- **Files-only database.** Built only from notes with fields. Every row is a Markdown note with fields in front matter (D-38). Any editor or IDE shows and edits it.
- **Full database.** Can hold anything: notes, app rows, integration data, and any other record a person wants to find or store. A row can be a note file or app data, and each row shows which kind it is (D-40).

A files-only database can become a full database, and existing note rows stay notes. A full database can become files-only only when every row is a note with fields; otherwise Agent OS refuses and says why. Database settings (which folder, which fields) live in Agent OS data per workspace, not in the note files. (D-143)

Views and databases export as open files, and every change to a note row has a named version in history (D-57, D-58).

### Views are saved sets of rules
A **view** is a saved set of rules: it picks sources (folders, tags, a database, tasks), filters, sort and a layout (list, table, board or calendar). It stores only the rules (D-36). Field types include text, number, date and time, checkbox, single and multiple choice, person, link to another item and file, plus formulas, rollups, two-way links and custom types (D-39). Tags are a front matter field on a note (D-63).

Filters have conditions that match each field type (for example equals or not equals for choice fields, contains for text, before or after for dates, empty or not empty), and conditions join with AND or OR groups. A view can sort by more than one field. Grouping works by a single-choice field, a person field, a checkbox or a date bucket (for example by month). Exact wording and the filter screen stay **Proposal**. (D-144)

Views follow the permissions of the items they show: a view can be placed on the home, in a folder or as a database tab, and people see only the rows they can open. Sharing a view with someone uses the folder or workspace role that holds it. Public views stay an **Idea**. (D-145)

Custom field types build on the same field rules as built-in types (name, value, display). Formulas and rollups are computed from the row's fields and links when the row is read or changed; people and agents, including agents through tools, get the computed value and cannot write to it directly. The exact formula language and builder stay **Open**. (D-151)

### Forms collect answers into rows
A **form** is made from a full database or view: pick the fields and share a form link (like a public link, D-28). Answers become rows: notes or app data (D-40, D-78). The form itself is a view over a database, not a new store.

A form is a clean page that anyone with the link can open, inside or outside the workspace, with no access to the rest of the workspace, and no sign-in. The builder lets a person pick fields in order, set labels and help text, mark required fields, pick choice options from the field, write the message after sending, and show the workspace name and a short description. A form can be closed by turning the link off or by a close date; an old link then shows "This form is closed", and answers already sent stay. (D-146)

A person needs edit rights on the database or view to build or change a form, and share rights on it to share or close the link. In a database made from a view with both note rows and app rows, the builder must pick at build time where answers land: a note in a folder, or an app row. (D-147)

People outside the workspace cannot edit or delete their answer after sending; they add a new form entry if needed. Inside the workspace, the answer is a row, so editing and deleting follow the database's roles and permissions (D-37); an editor can also delete the row. (D-149)

A public link can allow view, comment or edit, the sharer picks the level, and the link can be turned off (D-28). Nothing is public unless someone chooses it (D-22). Custom roles can limit actions, folders and fields (D-37). Notifications reach people in four channels (D-43). A new form answer is a trigger that can start an agent run or workflow, inside the normal scope and approvals (D-51, D-148).

## What it is not

- Not a copy of the items. A view shows items; it does not own them (D-36).
- Not only for notes. A view can read both database modes (D-32, D-40).
- Not a file format. Views are app data (D-13).
- Not a separate place where answers live. Answers are rows in the database or view the form came from (D-78).
- Not outside tools only. Forms are part of Agent OS (D-78).
- Not a way into the workspace. A form link lets a person fill in the form, not browse other files (D-22, D-28, D-146).
- Not public by default. A form is shared only when someone shares the link, and the link can be turned off (D-22, D-28).

## How people work in it

### Workflows

#### Workflow: Track projects in a files-only database (Proposal)

- **Goal:** see project notes as a table and a board.
- **Steps:** create a files-only database `Projects` (D-32); each row is a note in `projects/` with fields like `status` and `due` at the top (D-38, D-39); open the table view and a board view grouped by `status` (D-36). Editing the field on the board edits the note file.
- **What good looks like:** notes stay editable in any editor, and views stay in step.
- **Example:** `Launch.md` has `status: doing` and `due: 2026-12-22`. Moving its card to `done` changes the field in the file.

#### Workflow: Bring outside data into a full database (Proposal)

- **Goal:** see project notes and task tracker items in one board.
- **Steps:** create a full database; add note rows from `projects/`; add data rows from an integration; a note row opens its file and a data row opens the app record (D-40). Data rows from integrations arrive through connections and plugins (D-180; see [Connections and plugins](Connections-and-plugins.md)).
- **What good looks like:** notes stay files, and app data joins them as rows.
- **Example:** the `Projects` board shows notes from the folder and rows from a tracker integration.

#### Workflow: Collect requests from outside the workspace

- **Goal:** let people outside the team send requests into one place.
- **Steps:** create the `Requests` full database with fields `name`, `type`, `details` and `status` (D-32, D-39); open Form builder and pick fields `name`, `type` and `details` (D-78); mark `name` and `details` as required and write a short help line for `type` (D-146); share the form link (D-28); Sam opens the link, fills it in and sends; a new row appears in `Requests` (D-78); Maya gets a notification (D-43) and sees the row on the board by `status` (D-36).
- **What good looks like:** answers go straight into the database, the link can be turned off at any time, and the board shows the new row at once (D-28, D-36, D-78).
- **Example:** Maya makes a "Request" form from `Requests`. Sam fills it in; a new row appears in `Requests`.

#### Workflow: Collect answers as notes in a folder (Proposal)

- **Goal:** keep each answer as a Markdown file anyone can edit in any editor.
- **Steps:** make a full database `Feedback` whose rows are notes in `feedback/` with front matter fields `topic`, `rating` and `notes` (D-38, D-40); build a form from it, pick those fields and pick a note in `feedback/` as the answer row (D-78, D-147); share the link (D-28); an answer becomes `feedback/2026-12-22-<name>.md` with the field values at the top (D-13, D-38, D-40); agents can read and edit the note file like any note (D-150).
- **What good looks like:** the answer is a real file, and the database view lists it with the other rows (D-13, D-36, D-40).
- **Example:** a reader sends feedback on the launch; `feedback/2026-12-22-reader.md` appears with `topic: launch` and `rating: 5`.

#### Workflow: Close a form when enough answers arrive

- **Goal:** stop taking answers after the deadline.
- **Steps:** open the form settings; turn the link off or set a close date (D-146); a person who opens the old link sees a short "This form is closed" message (D-146); the rows already collected stay in the database (D-78).
- **What good looks like:** no new rows arrive after close, and old answers are kept.
- **Example:** Maya closes the launch feedback form on Friday; the 14 rows stay in `Feedback`.

### Guides

#### Guide: Save a view and put it on the home page (Proposal)

1. Open the items you want: a folder, a database or tasks.
2. Set filters and sort, then pick a layout: list, table, board or calendar (D-36, D-144).
3. Save the view with a name (for example "Launch work").
4. Place it on the workspace home, in a folder, or as a tab in a database (D-36, D-17, D-145).

#### Guide: Build and share a form (Proposal)

1. Open the full database or view you want answers in (D-32, D-36).
2. Click New form (D-78).
3. Pick the fields to show, in order. Add labels and help text, and mark required fields (D-146).
4. Pick what people see after they send: a thank-you message or a link to a public page (**Proposal**).
5. Preview the form as a visitor (**Proposal**).
6. Share the form link at the level you choose, or copy the link (D-28, D-147).
7. Check the first answer in the database and on a view (D-36, D-78).

#### Guide: Fill in a form (Proposal)

1. Open the form link (D-28).
2. Fill in the fields. Required fields show a clear mark (D-146).
3. Send the form.
4. See the message the owner wrote (D-146).
5. If you have a workspace account, find your answer as a row in the database (D-40).

## How agents work in it

### Agents read and edit rows
Agents use the same views, rows and fields as people through Agent OS tools, inside their scope. Custom roles and per-field rules apply to agents the same as to people (D-37, D-98). A person can put a view in an agent's context. The exact tools stay **Proposal** in the MCP design (D-171). (D-150, D-23, D-45)

### Agents and forms
An agent can draft a form from a database's fields: pick likely fields, write labels, help text and a thank-you message, and read, summarise and turn answers into tasks inside its scope. A person checks and shares the form. (D-150, D-78, D-132)

### Agents stay in scope and leave a record
Agent runs and file changes go in the activity record (D-66); agent actions stay inside scope, with approvals outside it (D-23, D-46).

### Agent ideas
- **Idea:** a form built from a chat description by an agent, ready for a person to share.
- **Idea:** an agent that answers simple questions from earlier form answers, inside permissions.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Board columns group by a single-choice field; calendar layout uses date fields; default layouts are list and table.
- Rows from integrations arrive through [Connections and plugins](Connections-and-plugins.md).
- The exact filter wording and filter screen (D-144).
- The form builder screen and the form page layout.
- The message after sending: a thank-you message or a link to a public page; previewing the form as a visitor.
- File upload fields using the file field type (D-39), with files saved in the workspace folder (D-68).

## What is research

Old views, forms and databases research describes boards, tables and databases in other tools. It is not a choice.

## What is an idea

- Gallery, timeline and map layouts.
- Public views.
- View templates in the sharing library.
- Prefilled answers through link parameters.
- Conditional fields and multiple pages.
- Answer limits and a "form is full" message.
- Form templates in the sharing library (see [Connections and plugins](Connections-and-plugins.md)).
- Embedded forms in public pages (see [Permissions and sharing](Permissions-and-sharing.md); Publishing is a **Later** part, D-81).
- A public answers page or a shared results view.
- Payment fields (tied to Billing and Usage, Q-68).
- Duplicate-answer checks and "send me a copy" by email.

## Open questions

- The exact formula language and formula builder (D-151).
- The exact agent tools for views, rows and forms (MCP design; D-150, D-171).
- File upload size limits and plan limits (D-61, D-152); storage use of uploaded files.
- Spam and abuse controls for public form links (Security, privacy and compliance; D-152).
- Role default powers are **Open** (Q-50).

## Research

- [Views feature research](../../research/views/feature-research.md)
- [Forms feature research](../../research/forms/feature-research.md)
