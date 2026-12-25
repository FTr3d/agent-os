# Permissions and sharing

_This doc describes the Permissions and sharing domain. Includes Publishing (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What this domain owns
Permissions and sharing owns workspace membership, role templates and custom roles (actions, folder scopes, per-item and per-field rules), invitations, shares on items and folders, public links (view, comment, edit, off switch), what a public link shows, how rules combine, and Publishing (Later). It does not own the items themselves (their domains), comment and notice rules (Comments and notifications), agent scope and approvals (Agents), the activity record (Approvals and audit), workspace ownership and deletion (Workspace and folders), accounts and sign-in (Security, privacy and compliance), or security controls (Security, privacy and compliance). The permission list, the four template defaults, role stacking and agent roles are settled (D-274 to D-283). (D-206, D-222)

### Sharing works at two levels
Sharing works at two levels: invite people to a workspace with a role, and share a note or folder with a person or by public link. Everything is private by default; nothing is public unless someone chooses it (D-22). A workspace belongs to one or more people, and a person can belong to several workspaces (D-14).

### Roles are custom, with templates
**Roles** are custom, with templates. Every workspace starts with four templates: owner, admin, editor and viewer. Workspaces can make custom roles from custom permissions (D-27). Every role, including the four preset templates, is configurable in what is and is not allowed; the templates are examples that work well, not fixed roles (D-211). A custom role can cover actions (view, comment, edit, share, invite people, manage agents, manage settings), chosen folders, and per-item or per-field rules (for example "can see the budget field but not edit it") (D-37).

### The permission list
One fixed named permission list exists, and any role can toggle each one: view, comment, edit content, share items and folders, invite and manage members, manage roles, manage workspace settings, manage agents, manage connections, manage plugins, use connections, manage and turn on workflows, import, export whole workspace, view the activity record, moderate comments. Folder scopes and per-item or per-field rules narrow where a permission applies (D-37). Ownership actions (making owners, transferring ownership, deleting the workspace) stay with owners and are never a toggle. (D-274)

### The four templates
The four templates are starting points. Any workspace can edit them and can reset a template to its starting defaults; changes apply at once to members with that role; removing all permissions from a role is allowed, except an owner keeps the ownership powers. (D-211, D-282)

- **Owner:** starts with every permission; only an owner can make another person an owner; every workspace keeps at least one owner; owner powers can be edited like any role except making owners, transferring ownership and deleting the workspace; the workspace owner handles plan and payment when billing exists (parked, D-256). (D-275)
- **Admin:** starts with every permission except making owners, transferring ownership, deleting the workspace and changing the owner role; manages members, roles (except owner), settings, agents, connections, plugins, workflows, imports, whole-workspace export, the record and comment moderation. (D-276)
- **Editor:** starts with view, comment, edit content, share items and folders, use connections, use and chat with workspace agents, draft and test workflows, import into folders they can edit, and export items or folders they can view; no inviting, no managing roles, settings, agents, connections, plugins, live workflows, whole-workspace export or the record. (D-277)
- **Viewer:** starts with view and comment only; can comment, follow threads and resolve threads on items they can comment on; no editing, sharing, inviting, importing, exporting or seeing the activity record. (D-278)

### Custom roles, stacking and agent roles
A custom role can be given any subset of the fixed permission list, plus folder scopes and per-item or per-field rules; a role with no view permission sees nothing; permissions apply only inside the folders, items and fields the role covers. (D-279)

A member can have one or more roles; roles stack (add together) with explicit shares, folder shares and per-item or per-field rules, and a deny still beats a grant (D-210). A role change applies at once. (D-283)

A workspace agent uses a role from the same list (a template or a custom role), and its scope narrows what the role allows; an agent role can carry any permission except ownership actions and deleting the workspace; workspace agents cannot be owners; a personal agent uses its owner's access with limits (D-23). (D-280)

### Public link visitors are not roles
Visitors through a public link are not workspace members and have no workspace role; the link's level (view, comment or edit) sets what a visitor can do, and commenting or editing needs a free account (D-28, D-234); a link is never wider than the sharer's own access (D-207). (D-281)

### How rules combine
A role and a share add to each other: a person gets the most access any of them gives, unless a deny rule applies. A deny always beats a grant. A narrower rule beats a wider one: a per-item rule, a field rule or a folder scope beats a folder share or a role. (D-210)

**Examples:** Sam's role lets him edit `notes/`. A folder share of `notes/launch/` with view only does not lower his edit power, but a per-item rule "view only" on `notes/launch/Pricing.md` stops him editing that note. A field rule hides the `budget` field from external editors even though a folder share allows edit. A custom role with edit power limited to `notes/` does not reach `clients/`.

### Folder shares and scopes cover subfolders
A share or agent scope on a folder covers that folder and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise. (D-37, D-123, D-210)

### Who can invite and who can share
Owners and admins can invite people and change roles. A custom role with the invite permission can invite people (D-37). Anyone with share permission on an item or folder can share that item or folder. Nobody can give more access than they have themselves. Public links can be made only by people with share permission. Only owners can make another person an owner or delete the workspace (Workspace and folders, D-121). (D-207)

### Invitations
A person with invite power invites by email address or makes an invite link with a role chosen; an optional expiry for an invite link is **Proposal**. The invitee sees the workspace name and accepts or declines. An invite link gives only the role chosen. Pending invites show in the members list and can be cancelled. A person without an account can accept by creating one. (D-208)

### Public links and comments
A **public link** can allow view, comment or edit; the sharer chooses the level for each link and can turn it off (D-28). Comments on items live in Agent OS data (D-33).

A link covers the chosen note or folder, including subfolders. View reads it and stays open to anyone with the link. Comment reads and adds a comment, and edit lets a visitor change the content; to comment or edit through a link, a visitor needs a free Agent OS account, and their comments and changes show under their account name (D-234). A public link shows the title, body and embedded files. Front matter fields are hidden unless the sharer turns them on. Comments are hidden from visitors unless the sharer turns them on. History, backlinks and other notes stay hidden. The sharer sees the level and can change it or turn the link off at any time; turning it off stops access at once. (D-209, D-234)

### Shares with people, roles and groups
A share on a note or folder goes to a person, a role or the whole workspace. There are no ad-hoc groups in the base product; teams and companies stay **Later** in Security, privacy and compliance. A visitor through a public link never becomes a member. An outside collaborator joins as a member with a role. Outside guest accounts are not in the base. (D-212)

### Publishing (Later)
Publishing is a **Later** scope row (D-81, D-165) and sits outside the base product. No product choice is made here. Public pages and sites made from workspace content stay **Ideas**: a person could pick notes, folders or a view and turn them into pages anyone with the link can read. A public link to a note stays a separate feature. (D-213)

## What it is not

- Not public by default (D-22).
- Not fixed roles. The four templates are editable examples, and every role can change in what it allows (D-211, D-282).
- Not one role only. A member can have one or more roles, and roles add together (D-283).
- Not a role for link visitors. Visitors through a public link are not members and have no role (D-281).
- Not only whole-workspace access. Single notes and folders can be shared (D-22), and nobody can give more access than they have (D-207).
- Not a way to see hidden parts through a link. Front matter, comments, history, backlinks and other notes stay hidden unless the sharer turns them on (D-209).
- Not open for anonymous comments or edits. A visitor needs a free account to comment or edit through a link (D-234).
- Not ad-hoc groups in the base product (D-212).
- Publishing is not part of the core product (D-81, D-213); it is a **Later** part of this domain (D-165).
- Publishing is not the same as sharing a single note by public link (D-28, D-209).

## How people work in it

### Workflows

#### Workflow: Invite a teammate (Proposal)

- **Goal:** Sam helps edit a shared workspace.
- **Steps:** an owner invites Sam with a role; Sam signs in with their own account (D-24); Sam sees only that workspace; a custom role can limit actions and folders (D-27, D-37); any template used as a base can be changed to fit the team (D-211).
- **What good looks like:** Sam sees the right work and nothing else.

#### Workflow: Share one note with a contractor without joining the workspace (Proposal)

- **Goal:** a contractor reads `Pricing` and comments, without joining the workspace.
- **Steps:** share `Pricing` by public link; choose "can comment" (D-28); send the link; the contractor opens it, creates a free account or signs in (D-234), and comments under their account name; comments live in Agent OS data (D-33); turn the link off when the work ends, and access stops at once (D-209).
- **What good looks like:** the contractor sees only that note, comments come from a named account, the front matter fields stay hidden, and the link can be stopped at any time.
- **Example:** the contractor cannot open the rest of `Work`.

#### Workflow: Keep budget fields private in a shared folder (Proposal)

- **Goal:** outside editors work in `clients/acme/` but never see the `budget` field.
- **Steps:** share the folder with a role or person (D-22); add a field rule that hides `budget` from external editors (D-37, D-210); the deny rule beats the folder share; the folder and its subfolders are covered (D-123, D-210).
- **What good looks like:** the team edits notes normally, and the field never shows to the outside editors.

#### Workflow: Publish a page from a note (Idea — Later)

- **Goal:** share a note as a public page without sharing the whole workspace.
- **Steps:** pick a note or folder in a workspace; choose to publish it as a page; pick a layout and what to show; get a public link; edits to the note update the page; turn publishing off to take the page down. **Open:** all of this, and Publishing stays **Later** (D-213).
- **What good looks like:** the page is easy to read, the link can be turned off, and the rest of the workspace stays private (D-22).
- **Example:** Maya publishes `Launch plan.md` as a launch page and sends the link to testers.

### Guides

#### Guide: Make a custom role and use it on a folder (Proposal)

1. Open workspace settings → Roles.
2. Start from a template (any of the four can be edited) or build a custom role: pick actions, folders and any per-item or per-field rules (D-211, D-37).
3. Preview what the role can see and do before using it (**Proposal**, D-211).
4. Invite a person with that role, or share a note or folder with it (D-22, D-207).
5. Remember the rule order: a deny beats a grant, and a narrower rule beats a wider one (D-210).

## How agents work in it

### Workspace agents get a role and a scope
Inside the scope they act, outside it they ask. An approval can be one time or a lasting allow for that step; scope can be updated (D-23, D-46). Owners, admins and custom roles with the right permission add workspace agents and set scopes (D-29).

### Personal agents act with their owner's access
The owner can set limits; a personal agent never has more access than the owner (D-23). An agent also cannot share or give more access than the person it acts for (D-171, D-207).

### People choose each agent's tools
A person adds and removes tools for each agent (D-45).

### Public links at comment level
A visitor who comments or edits through a public link needs a free account and shows under their account name (D-234). Owners and admins can hide or delete any comment (D-200). Public link contents follow D-209.

### Agent actions are recorded
Agent runs and access changes go in the workspace activity record (D-66).

### Agents can draft public pages (Idea)
An agent drafts or updates a public page from workspace notes, and a person approves publishing. Whether agents get these tools is **Open** (D-45). Agent changes are recorded in the activity record (D-66). Publishing stays **Later** (D-213).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- An invitation is by email or an invite link; exact flow and invite link expiry are **Proposal**.
- Approval and access-change screens show clearly who gets what.
- A preview of what a role can see and do before it is saved (D-211).
- A plain summary of what each role can do (D-211).
- Last owner, ownership transfer, archive and delete rules belong to Workspace and folders (D-121).

## What is research

Permissions feature research from the old map, plus old rules about agents earning access. Old rules are not decisions; the owner's model is D-23 and D-46.

## What is an idea

- Domain-based invites for companies (the **Later** company admin part of [Security, privacy and compliance](Security-privacy-and-compliance.md), D-81).
- Share expiry dates and passwords on public links.
- A view that lists who can see an item.
- Public pages from notes, folders or views (Publishing, Later).
- A small site with navigation and a home page.
- Custom domains and page themes.
- Embedding forms, views or images in a page.
- Publishing on a workflow or agent action.

## Open questions

- Exact invitation flow and invite link expiry (**Proposal**).
- What Publishing covers and whether it enters the base product (**Later**, D-213).
- How public pages relate to sharing a note by public link (D-28, D-209).
- Custom domains, themes and search visibility (Publishing **Ideas**).
- Which parts land in Version 0.1 and the build order (Q-72, Q-74).

## Research

- [Permissions feature research](../../research/permissions/feature-research.md)
