# Admin and Security

_Status: scope **Decided** (Later, D-81); details are **Idea** and **Open**. Last mapped: 2026-12-23._

## What it is

**Decided.** Domain triage (D-81): Admin and Security is a **Later** row. It is not in the base product before public launch.

**Idea.** The admin layer above permissions for companies and teams: single sign-on, user provisioning, domain claims and data controls. No product choice has been made on scope or how it works.

## What it is not

- Not in the base product before public launch (D-81).
- Not decided. The scope is open.
- Not workspace permissions and sharing. Roles, sharing notes and folders, public links, agent scopes and approvals live in [Permissions and sharing](Permissions-and-sharing.md).
- Not account safety, encryption, legal pages and abuse controls. Those live in [Security, privacy and compliance](Security-privacy-and-compliance.md).

## How people work in it

### Workflow: Enforce company sign-in and manage accounts (Idea — needs a decision)

- **Goal:** a company controls who can join and how they sign in.
- **Steps:** a company admin connects its sign-in provider (single sign-on); it claims the company domain; new people get accounts and roles automatically; the admin sets data controls and can remove access. **Open:** all of this.
- **What good looks like:** people sign in with the company account, access follows roles, and one owner stays in control.
- **Example:** Sam's company requires single sign-on for its `Work` workspace and removes a contractor's access when the contract ends.

### Guide: Set up roles and sharing today (Decided base)

1. Invite people to a workspace with a role (D-22, D-27).
2. Make custom roles with the permissions you need (D-37).
3. Share a note or folder with a person or public link (D-22, D-28).
4. See [Permissions and sharing](Permissions-and-sharing.md) for the full base.

## How agents work in it

- **Idea:** company admins could limit what agents may do across the workspace; agent actions still follow scope and approvals (D-23, D-46). **Open.**
- **Decided:** agent runs and changes are recorded in the activity record (D-66).

## What is decided

D-22, D-23, D-27, D-28, D-37, D-46, D-66, D-81. See [Decisions](../Decisions.md).

## What is proposed

No proposals yet. Research and a grill come later.

## What is research

No research notes yet for this domain.

## What is an idea

- Single sign-on for companies.
- User provisioning and automatic accounts.
- Domain claims.
- Company data controls and retention rules.
- An admin console for a company's workspaces.

## Open questions

- What Admin and Security covers and when it is built.
- Which sign-in and provisioning standards to support.
- How company controls work with custom roles (D-37).
- Who can claim a domain, and what happens when people leave.
- Data controls, audit exports and data regions.
- Which plan includes admin features (D-61).

## Research

None yet.
