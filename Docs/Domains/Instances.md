# Instances

_Status: scope **Decided** (Outside tool, D-81); details are **Idea** and **Open**. Last mapped: 2026-12-23._

## What it is

**Decided.** Domain triage (D-81): Instances is an **Outside tool** row. Agent OS does not build it. People use their own servers, VPS or hosting and connect them through plugins or open standards (D-73).

**Decided.** Self-hosting Agent OS itself is separate and is first-class at public launch: official install docs and a short install path, the same full app, no paid gate (D-88).

**Idea.** Servers, VPS and hosting inside Agent OS. This was the old row idea; no choice has been made to build it.

## What it is not

- Not built by Agent OS (D-81).
- Not in the base product before public launch.
- Not decided. The scope is open.
- Not self-hosting Agent OS (D-88).

## How people work in it

### Guide: Run Agent OS on your own server (Decided base)

1. Follow the official install docs (D-88).
2. Use the short install path, for example a container or one command (D-88).
3. You get the same full app with no paid gate (D-88).
4. A self-hosted install sends nothing to the hosted service (D-89).

### Workflow: Manage a server from inside Agent OS (Idea — needs a decision)

- **Goal:** a person creates or checks a server without leaving Agent OS.
- **Steps:** connect a hosting account or server; see instances, logs and status; run a deploy or restart with approval; check the result. **Open:** all of this.
- **What good looks like:** credentials stay safe, and a person approves risky actions.
- **Example:** Sam connects a VPS and restarts the site from a panel beside the project notes.

## How agents work in it

- **Idea:** an agent deploys, restarts or reads logs on a server through tools, with approval for risky actions (D-23, D-45, D-46). **Open.**
- **Decided:** agent runs and tool actions are recorded in the activity record (D-66).

## What is decided

D-23, D-45, D-46, D-66, D-73, D-81, D-88, D-89. See [Decisions](../Decisions.md).

## What is proposed

No proposals yet. Research and a grill come later.

## What is research

No research notes yet for this domain.

## What is an idea

- A list of servers and VPS with status and logs.
- One-click deploy from a workspace folder or Git repo.
- Domains, DNS and certificates.
- A server panel beside notes and chats.
- Agent tools for deploy, restart and logs.

## Open questions

- Whether Agent OS ever manages servers, or keeps Instances an outside tool (D-81).
- Relation to self-hosting Agent OS (D-88).
- Which providers and protocols to support.
- How credentials are stored and kept safe.
- How agent actions stay in scope and need approval (D-23, D-46).

## Research

None yet.
