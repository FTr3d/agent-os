# Permissions and sharing

_This doc describes the Permissions and sharing domain. Includes Publishing (Later). Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### Sharing works at two levels
Sharing works at two levels: invite people to a workspace with a role, and share a note or folder with a person or by public link. Everything is private by default; nothing is public unless someone chooses it (D-22). A workspace belongs to one or more people, and a person can belong to several workspaces (D-14).

### Roles are custom, with templates
**Roles** are custom, with templates. Every workspace starts with four templates: owner, admin, editor and viewer. Workspaces can make custom roles from custom permissions (D-27). A custom role can cover actions (view, comment, edit, share, invite people, manage agents, manage settings), chosen folders, and per-item or per-field rules (for example "can see the budget field but not edit it") (D-37).

### Folder shares and scopes cover subfolders
A share or agent scope on a folder covers that folder and all its subfolders, unless a narrower item rule, field rule or folder scope says otherwise. The full rules belong here. (D-37, D-123)

### Public links and comments
A **public link** can allow view, comment or edit; the sharer chooses the level for each link and can turn it off (D-28). Comments on items live in Agent OS data (D-33).

### Publishing (Later)
Publishing is a **Later** scope row (D-81, D-165) and sits outside the base product. Public pages and sites made from workspace content is an **Idea**: a person could pick notes, folders or a view and turn them into pages anyone with the link can read. No product choice sets the scope or how it works.

## What it is not

- Not public by default (D-22).
- Not just fixed roles. Templates exist, and custom roles are allowed (D-27).
- Not only whole-workspace access. Single notes and folders can be shared (D-22).
- Publishing is not part of the core product (D-81); it is a **Later** part of this domain (D-165), and its scope is open.
- Publishing is not the same as sharing a single note by public link (D-28).

## How people work in it

### Workflows

#### Workflow: Invite a teammate (Proposal)

- **Goal:** Sam helps edit a shared workspace.
- **Steps:** an owner invites Sam with a role; Sam signs in with their own account (D-24); Sam sees only that workspace; a custom role can limit actions and folders (D-27, D-37). Default powers of each template are **Open** (Q-50).
- **What good looks like:** Sam sees the right work and nothing else.

#### Workflow: Share one note with a contractor without an account (Proposal)

- **Goal:** a contractor reads `Pricing` and comments, without joining the workspace.
- **Steps:** share `Pricing` by public link; choose "can comment" (D-28); send the link; the contractor opens it without an account and comments; comments live in Agent OS data (D-33); turn the link off when the work ends (D-28).
- **What good looks like:** the contractor sees only that note, and the link can be stopped at any time.
- **Example:** the contractor cannot open the rest of `Work`.

#### Workflow: Publish a page from a note (Idea — needs a decision)

- **Goal:** share a note as a public page without sharing the whole workspace.
- **Steps:** pick a note or folder in a workspace; choose to publish it as a page; pick a layout and what to show; get a public link; edits to the note update the page; turn publishing off to take the page down. **Open:** all of this.
- **What good looks like:** the page is easy to read, the link can be turned off, and the rest of the workspace stays private (D-22).
- **Example:** Maya publishes `Launch plan.md` as a launch page and sends the link to testers.

### Guides

#### Guide: Make a custom role and use it on a folder (Proposal)

1. Open workspace settings → Roles.
2. Start from a template or build a custom role: pick actions, folders and any per-item or per-field rules (D-27, D-37).
3. Invite a person with that role, or share a note or folder with it (D-22).
4. Preview what the role can see and do before using it.

## How agents work in it

### Workspace agents get a role and a scope
Inside the scope they act, outside it they ask. An approval can be one time or a lasting allow for that step; scope can be updated (D-23, D-46). Owners, admins and custom roles with the right permission add workspace agents and set scopes (D-29).

### Personal agents act with their owner's access
The owner can set limits; a personal agent never has more access than the owner (D-23).

### People choose each agent's tools
A person adds and removes tools for each agent (D-45).

### Public links at comment level
Comment-level links need comments (D-28, D-33). **Open:** who may comment, and whether public commenters leave a name.

### Agent actions are recorded
Agent runs and access changes go in the workspace activity record (D-66).

### Agents can draft public pages (Idea)
An agent drafts or updates a public page from workspace notes, and a person approves publishing. Whether agents get these tools is **Open** (D-45). Agent changes are recorded in the activity record (D-66).

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- An invitation is by email or an invite link; exact flow is **Proposal**.
- Approval and access-change screens show clearly who gets what.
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

- Default powers of each template are **Open** (Q-50); the full permission list stays **Open**.
- How per-item and per-field rules combine with folder shares and subfolders (D-123); invite flow.
- Anonymous public commenters; who may comment by default.
- What a public link shows on a note, including its front matter fields and comments (owned by Editor, D-95).
- What Publishing covers and whether it enters the base product.
- How public pages relate to sharing a note by public link (D-28).
- Who can publish, and how pages stay private by default (D-22).
- Custom domains, themes and search visibility.
- How edits, drafts and unpublishing work.

## Research

- [Permissions feature research](../../research/permissions/feature-research.md)
