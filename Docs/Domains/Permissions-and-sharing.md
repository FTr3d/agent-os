# Permissions and sharing

_Status: partly **Decided**, partly **Proposal**. Open items are marked **Open**. Last mapped: 2026-12-20._

## What it is

**Decided.** Sharing works at two levels: invite people to a workspace with a role, and share a note or folder with a person or by public link. Everything is private by default; nothing is public unless someone chooses it (D-22).

**Roles** are custom, with templates. Every workspace starts with four templates: owner, admin, editor and viewer. Workspaces can make custom roles from custom permissions (D-27). A custom role can cover actions (view, comment, edit, share, invite people, manage agents, manage settings), chosen folders, and per-item or per-field rules (for example "can see the budget field but not edit it") (D-37).

A **public link** can allow view, comment or edit; the sharer chooses the level for each link and can turn it off (D-28). Comments on items live in Agent OS data (D-33).

## What it is not

- Not public by default (D-22).
- Not just fixed roles. Templates exist, and custom roles are allowed (D-27).
- Not only whole-workspace access. Single notes and folders can be shared (D-22).

## How people work in it

### Workflow: Invite a teammate (Proposal)

- **Goal:** Sam helps edit a shared workspace.
- **Steps:** an owner invites Sam with a role; Sam signs in with their own account (D-24); Sam sees only that workspace; a custom role can limit actions and folders (D-27, D-37). Default powers of each template are **deferred** to a later roles session (Q-50).
- **What good looks like:** Sam sees the right work and nothing else.

### Workflow: Share one note with a contractor without an account (Proposal)

- **Goal:** a contractor reads `Pricing` and comments, without joining the workspace.
- **Steps:** share `Pricing` by public link; choose "can comment" (D-28); send the link; the contractor opens it without an account and comments; comments live in Agent OS data (D-33); turn the link off when the work ends (D-28).
- **What good looks like:** the contractor sees only that note, and the link can be stopped at any time.
- **Example:** the contractor cannot open the rest of `Work`.

### Guide: Make a custom role and use it on a folder (Proposal)

1. Open workspace settings → Roles.
2. Start from a template or build a custom role: pick actions, folders and any per-item or per-field rules (D-27, D-37).
3. Invite a person with that role, or share a note or folder with it (D-22).
4. Preview what the role can see and do before using it.

## How agents work in it

- **Workspace agents:** get a role and a scope; inside the scope they act, outside it they ask. An approval can be one time or a lasting allow for that step; scope can be updated (D-23, D-46). Owners, admins and custom roles with the right permission add workspace agents and set scopes (D-29).
- **Personal agents:** act with their owner's access; the owner can set limits; never more access than the owner (D-23).
- **Tools:** a person adds and removes tools for each agent (D-45).
- **Public links:** comment-level links need comments (D-28, D-33). **Open:** who may comment, and whether public commenters leave a name.

## What is decided

D-14, D-22, D-23, D-24, D-27, D-28, D-29, D-33, D-37, D-45, D-46, D-66. See [Decisions](../Decisions.md).

## What is proposed

- An invitation is by email or an invite link; exact flow is **Proposal**.
- At least one owner always remains; transferring ownership is a guided action.
- Approval and access-change screens show clearly who gets what.

## What is research

Permissions feature research from the old map, plus old rules about agents earning access. Old rules are not decisions; the owner's model is D-23 and D-46.

## What is an idea

- Domain-based invites for companies (Admin and Security is later and unmapped, D-81).
- Share expiry dates and passwords on public links.
- A view that lists who can see an item.

## Open questions

- Default powers of each template are deferred to a later roles session (Q-50); the full permission list stays **Open**.
- How per-item and per-field rules combine with folder shares; invite flow; ownership transfer and workspace deletion.
- Anonymous public commenters; who may comment by default.

## Research

- [Permissions feature research](../../research/permissions/feature-research.md)
