# Browser

_Status: scope **Decided** (Outside tool, D-81); details are **Idea** and **Open**. Last mapped: 2026-12-23._

## What it is

**Decided.** Domain triage (D-81): Browser is an **Outside tool** row. Agent OS does not build it. People use another browser and connect it through plugins or open standards (D-73).

**Idea.** A browser inside Agent OS for apps and builds. This was the old row idea; no choice has been made to build it.

## What it is not

- Not built by Agent OS (D-81).
- Not in the base product before public launch.
- Not decided. The scope is open.

## How people work in it

### Workflow: Use a browser beside Agent OS (Outside tool)

- **Goal:** use web apps and test builds while working in Agent OS.
- **Steps:** keep Agent OS open in its app or tab; use your own browser for web apps and builds; if the browser tool follows an open standard or has a plugin, connect it in Agent OS (D-44, D-73); keep actions inside your permissions.
- **What good looks like:** your browser stays yours, and any connection shows in Agent OS.
- **Example:** Maya opens her pricing site in Chrome and keeps `Launch plan.md` open in Agent OS beside it.

### Guide: Connect an outside tool today (Decided base)

1. Check whether the tool follows an open standard, such as MCP, or has a plugin in the directory (D-44, D-73).
2. Connect it in Agent OS inside your permissions.
3. Choose which tools each agent gets (D-45).
4. See [Connections](Connections.md) for the full base.

## How agents work in it

- **Idea:** an agent opens pages, fills forms or checks a build in a browser through an outside browser tool or plugin (D-45, D-73). **Open:** whether Agent OS builds its own browser.
- **Decided:** agent actions stay inside scope and approvals (D-23, D-46) and go in the activity record (D-66).

## What is decided

D-23, D-44, D-45, D-46, D-66, D-73, D-81. See [Decisions](../Decisions.md).

## What is proposed

No proposals yet. Research and a grill come later.

## What is research

No research notes yet for this domain.

## What is an idea

- A browser panel inside Agent OS for apps and builds.
- Previewing a local build beside notes.
- Browser tools for agents, such as open page, click and screenshot.
- Logged-in sessions shared with a person's browser.

## Open questions

- Whether Agent OS ever builds a browser panel, or keeps Browser an outside tool (D-81).
- If built: which browser engine, and how sessions and passwords stay safe.
- How an agent's browser actions stay in scope and need approval (D-23, D-46).
- How a browser panel works offline (D-59).

## Research

None yet.
