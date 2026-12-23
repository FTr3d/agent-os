# Marketplace

_Status: mostly **Proposal** and **Idea**; plugin directory facts are **Decided**. Open items are marked **Open**. Last mapped: 2026-12-22._

## What it is

**Decided.** Marketplace is a Core row: part of the agreed base product, built before public launch (D-81; D-79). It covers sharing and getting views, workflows, agent roles, starter workspaces, customisations and plugins (domain map, D-81). Plugins live in an open community directory: anyone can publish and list a plugin, people install by link or from the directory, safety notes are shown, and plugins are not reviewed before listing. A plugin can be submitted for review to become an "official plugin", which passes a review for safety and quality, shows an "Official" badge, is listed first, and has its updates reviewed before release; other plugins show a "Community" label and a safety note (D-44, D-50). Plugins are the one kind of add-on, and can add tools, connections, agent tools, code and UI pieces (D-80). Ready-made agent helpers work out of the box, and advanced people can make new agents and share them as templates (D-49). Views are saved rules (D-36). Workflows have a separate builder with triggers, steps and actions (D-67, D-71). Note templates are plain files (D-69). Deep customisation covers themes, colours, fonts, icons, shortcuts, layout and CSS (D-55). Notes, files and templates can be real files in the workspace (D-13).

**Proposal.** Marketplace is one place to find and share ready-made things for Agent OS. Each item has a page with a title, description, pictures, the author, a version, what it needs and a button to add it. Kinds of items: view and database templates, workflow templates, agent helpers and roles, starter workspaces, themes and layouts, canvas templates, note templates and forms, plus the [Plugins](Plugins.md) directory. Where an item can be a real file, adding it copies real files into the workspace (D-13, D-69). Items can be installed by link or from the Marketplace, and a person can publish an item for others to get.

## What it is not

- Not the plugin directory only. The plugin directory is one part of it (D-44, D-50).
- Not a closed store. Publishing is open to the community, with labels and safety notes (D-44, D-50).
- Not required to use Agent OS. Every base feature works without Marketplace (D-79, D-81).
- Not a new kind of add-on. Plugins stay the one add-on kind (D-80); other items are views, workflows, helpers, roles, templates, themes and starter workspaces (D-81).

## How people work in it

### Workflow: Start a new project from a starter workspace (Proposal)

- **Goal:** get a project space with notes, folders, a task board, a workflow and a helper in one click.
- **Steps:** open Marketplace and pick the "Client project" starter (D-81); the page shows what it holds: folders, a project note template (D-69), a board view over `status` (D-36), a weekly planning workflow (D-67) and an agent helper (D-49); click Add to a new workspace, or to the current workspace; the files land in the workspace folder as real files (D-13); a person deletes or changes anything (D-13).
- **What good looks like:** the starter is useful in minutes, and everything in it is normal workspace content.
- **Example:** Maya starts "Client project" for a new client. She gets `clients/acme/` with a project note, a board and a "weekly update" workflow.

### Workflow: Share an agent helper or workflow (Proposal)

- **Goal:** let other people use a helper or workflow that works well.
- **Steps:** open the helper or workflow and pick Share to Marketplace (**Proposal**); add a title, description, tags and an example; pick the label: Community, or submit for review for a verified badge (**Proposal**, like D-50); publish; the item gets a page with a version; another person installs it by link or from Marketplace; when the author publishes a new version, installed copies can update (**Proposal**); installs are recorded in each workspace's activity record (D-66).
- **What good looks like:** sharing takes a few clicks, and people see what they install before they add it.
- **Example:** Sam publishes the "Weekly planning" workflow. Maya installs it, picks her agent and folder, and turns it on.

### Workflow: Install a theme or view template (Proposal)

- **Goal:** change the look and add a board view in a minute.
- **Steps:** find a theme or view template in Marketplace; preview it; click Add; the theme appears in Settings → Appearance and can be changed or reset (D-55); the view template asks which folder, tag or database to point at, then saves as a view (D-36); the view stores only rules (D-36).
- **What good looks like:** a person previews before adding, and can undo by removing what was added.
- **Example:** Maya adds a "Launch board" view template to `Launch` and changes its columns.

### Workflow: Install a plugin and check its label (Proposal)

- **Goal:** get a plugin and know whether it passed review.
- **Steps:** open the Plugins section of Marketplace; each plugin shows "Official" or "Community" and a safety note (D-44, D-50); install from the page or by link; read what it asks for before you connect an account (D-73); pick which tools each agent gets (D-45).
- **What good looks like:** the trust label and safety note show before install (D-44, D-50).
- **Example:** Maya installs a mail plugin listed as "Community", reads its safety note and adds its read tool to the notes helper.

### Guide: Publish your first template or workflow (Proposal)

1. Pick the item you want to share: a view, workflow, helper, role, starter workspace, theme, canvas or template (D-81).
2. Open Share to Marketplace (**Proposal**).
3. Write a title, a short description, what it needs and an example.
4. Check the content: remove private notes, keys and personal data.
5. Publish. Community items go live; plugin items follow the plugin rules (D-44, D-50).
6. Share the link. Update the item later by publishing a new version (**Proposal**).

## How agents work in it

- **Decided:** agents and people share the same tools and pages (D-02); plugins can add agent tools and UI pieces (D-45, D-80).
- **Proposal:** an agent can search Marketplace for an item that fits a need, explain what it does and what it needs, and add it after a person confirms.
- **Proposal:** an agent can package its own helper, a workflow or a starter workspace as a Marketplace item, with a description, and keep the publish step for a person to confirm.
- **Proposal:** an agent can adapt an installed template to a workspace: point a view at the right folder, fill in a starter note, or set a workflow's scope and approvals (D-23, D-51).
- **Decided:** agent runs, installs and changes made on a person's behalf go in the workspace activity record (D-66).
- **Idea:** a shared team library inside a workspace, for helpers and workflows the team uses (D-14).
- **Idea:** an agent that reviews a Marketplace item for safety before a person installs it.
- **Open:** whether agents can install or publish items without a person, and which Marketplace tools agents get (D-45).

## What is decided

D-02, D-13, D-23, D-36, D-44, D-45, D-49, D-50, D-51, D-55, D-57, D-66, D-67, D-69, D-71, D-73, D-80, D-81. See [Decisions](../Decisions.md).

## What is proposed

- One Marketplace with sections for views, workflows, agent helpers and roles, starter workspaces, customisations, canvas, note templates, forms and plugins (D-81, D-44).
- An item page: title, description, pictures, author, version, what it needs, safety notes and an Add button.
- Install by link or from Marketplace; plugins keep their own rules (D-44, D-50).
- Finding items by search, tags and kind; featured and popular lists.
- Version and update notice when an author publishes a new version.
- Starter workspaces as a bundle of folders, notes, views, workflows, helpers and templates.
- Labels for non-plugin items: "Community" by default; a reviewed badge for items that pass a check (**Proposal**).
- A report button on every item.
- Items can be free; paid items are **Open** and an **Idea**.

## What is research

The old Marketplace feature research describes plugin stores, templates and starter kits in other tools. It is not a choice. Related old research: [Extensions](../../research/extensions/feature-research.md) (now part of Plugins, D-80), [Workflows](../../research/workflows/feature-research.md) and [Customisation](../../research/customisation/feature-research.md).

## What is an idea

- Paid items with a revenue share for authors.
- Ratings, reviews and comments on item pages.
- Curated collections for use cases, for example "Students" or "Agency".
- A private library for a team or company workspace (D-14).
- A "remix" button that makes an editable copy of an item.
- Marketplace items for canvas templates, forms and starter workspaces (D-81).
- A "made with Agent OS" gallery of public workspaces (Publishing is a Later row).
- Author profiles with all their items.

## Open questions

- Whether Marketplace is separate from the plugin directory or one page with sections; how plugins and other items sit together (D-44, D-50, D-81).
- Exactly what can be shared, and how each item kind is packaged (files, app data, or both).
- Labels and review for non-plugin items: who reviews, and how labels look.
- Who can publish; how updates reach installed copies; whether a person can remove an item in one click.
- Paid items or free only.
- Moderation, reporting and abuse controls (see [Security, privacy and compliance](Security-privacy-and-compliance.md)).
- Starter workspaces: how sample content is chosen and how much it can hold (ties to [Onboarding](Onboarding.md), D-47).
- Whether an agent can install or publish items for a person.
- Which Marketplace items ship in the first working version (Q-72 deferred).

## Research

- [Marketplace feature research](../../research/marketplace/feature-research.md)
- [Extensions feature research](../../research/extensions/feature-research.md)
