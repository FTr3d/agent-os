# Permissions

Status: **planned feature**. Multiuser workspaces and notes are a real planned
feature. The code today is single-user. The role model is **open**.

## Scope

- **Multiuser workspaces and notes.** More than one person shares a workspace
  and its notes.
- **Members.** People who belong to a workspace.
- **Roles, including custom roles.** A role bundles what a member can do.
- **Per-note sharing and permissions.** A single note can have its own access
  rules.
- **How rules combine.** A workspace role, a note share and a custom role may
  all apply. The result must be clear and predictable.
- **Agent permissions.** Agents share the same tools as the user. Agents earn
  permissions; they do not have them outright. Today's agent grants and
  agent-write tiers must fit the new model. How agents earn permissions is
  **open** (OQ-44).
- **User control.** The user sets and fully customises permissions. One
  approval covers one thing only, even inside the same domain.

## Plain-English goal (owner requirement)

> The control of Notion, but the flow must be much friendlier and more
> intuitive than a Google Admin console.

In plain words: a normal person should be able to invite someone, give them
access to a note or a workspace, and understand the result in a few clicks. The
user should not need an admin manual to answer "Who can see this note?" or
"Can this person edit it?"

This is a requirement, not a solved design. What "fluid" means on screen is an
open question (OQ-03).

## Seed from the old deferral text

The old `notes-deferred-features.md` §10 said:

> **Per-page ACLs and real-time co-editing.** Both need identities and a
> server-side access-control layer; the only meaningful gate here is the
> agent's approval tier (task 7). The person property is _not_ rejected — it is
> deferred in §9 until accounts exist.

That text was rejected because the app had one user and no accounts. Now
multiuser workspaces and per-note permissions are planned, so per-page ACLs
left the rejected list. Real-time co-editing stays in
[Deferrals](../../Deferrals.md). The note about the person property also
points back to accounts: person mentions and an `owner` relation were deferred
until accounts exist.

## Current state (v0.0.2)

| Area                           | What exists                                                                                                                                                                                                                                  | State                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth                           | Single-user password gate. `AGENT_OS_PASSWORD` enables `/session`, `/login`, `/logout`; every other `/api` call needs a signed cookie. Without it the server is loopback-dev only. Revocation is by rotating the password or secret.         | Current implementation fact. Must change for multiuser.                                                                                     |
| Accounts and members           | None. No sign-up, no user records, no workspace membership.                                                                                                                                                                                  | Idea                                                                                                                                        |
| Roles and custom roles         | None. No role model.                                                                                                                                                                                                                         | Idea (open, OQ-01, OQ-02)                                                                                                                   |
| Per-note sharing               | None.                                                                                                                                                                                                                                        | Idea (open, OQ-03, OQ-04)                                                                                                                   |
| Agent grants                   | `GET/POST /grants`, `POST /grants/:id/revoke`; principals are `user` or `agent:<id>:<scope>`; verbs are `read`, `propose`, `append`, `write`, `delete`, `rename`; scopes are paths, notes or the whole workspace. History is kept on revoke. | Implemented in code and tests (`tests/agents/`).                                                                                            |
| Agent write tiers              | `read-only`, `propose` (default) or `auto`, set per workspace and narrowed or widened per agent or path; a widening needs a labelled grant. `GET/PUT /agent-policy`, `POST /agent-policy/rules`.                                             | Implemented in code and tests. Default `propose` assumes one trusted user and must be re-decided before wider exposure (see Deferrals §12). |
| Effective permission and audit | `GET /permissions?principal&path&verb&sessionId`, `GET /audit?limit=`; the Permissions utility shows effective permission, grants, audit and agent rules.                                                                                    | Implemented; UI tested (`permissions-ui`, `permissions-wiring`).                                                                            |
| Real-time co-editing           | None.                                                                                                                                                                                                                                        | Idea (deferred, [Deferrals](../../Deferrals.md))                                                                                            |

The API auth and agent-policy parts are flagged **open** in
[Domains/Workspace/API.md](../Workspace/API.md). Do not treat them as settled.

## Open questions

These live in [Open-Questions.md](../../Open-Questions.md):

- **OQ-01** Role model: which roles exist and what can each do?
- **OQ-02** Who can create and edit custom roles?
- **OQ-03** What does "fluid" mean on screen?
- **OQ-04** Sharing by link or by person? Are public links allowed?
- **OQ-05** How do rules combine when a role and a note share disagree?
- **OQ-06** What replaces the single password gate?
- **OQ-07** How do agent tiers and grants work under multiuser roles?
- **OQ-08** Can a workspace be public? Who can join?

## Later decision for this domain

Do we keep the current grants, tiers and Permissions panel and extend them, or
replace them? Not decided.

## Flows

No flows are written yet. They wait for the role model and the sharing UX.

## Links

- [Feature Research](Feature%20Research.md) — researched feature catalogue.
