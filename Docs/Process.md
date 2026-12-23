# Process: from docs to build

_Status: **Draft (Proposal)**. Not decided. Last updated: 2026-12-23._

This is the path from the current docs to a built product and public launch. Each stage ends at a gate. Do not start the next stage until its gate is true. If a later stage finds a gap, go back and fix the earlier doc.

## Stages

| # | Stage | What to do | Main output | Gate |
| --- | --- | --- | --- | --- |
| 1 | Fully detail the plan | Owner checks all 33 domain docs and closes open items. Write the Version 0.1 brief and build order (Q-72, Q-74). Hold the roles session (Q-50). Fill in the app inventory and non-functional targets. Give each item, target and behaviour a **What success looks like** statement. | Updated domain docs, decisions and questions log; `Docs/Plan.md`, `Docs/App-inventory.md`, updated non-functional requirements | Owner has reviewed every domain doc; open items are decided or deferred; owner confirms scope, non-goals, first version, build order, targets, app inventory and success statements |
| 2 | System architecture research | Research options for app structure, storage and sync, offline and collaboration, agent runtime, plugins and API, history, search, notifications, accounts, security, hosting, self-hosting and billing. Mark facts **Research** and recommendations **Proposal**. | `Docs/Architecture.md` (Proposal) | Every area has options, trade-offs and a recommendation; no option breaks a decision |
| 3 | Grill: architecture | Ask only what changes the architecture direction. Show options and a checkable example. Update decisions, ADRs and docs. | Updated docs, decisions and ADRs | Owner confirms the direction; every question is decided, deferred or **Open** |
| 4 | Detail user workflows | List roles and their core jobs. For each workflow (WF-xx), write goal, steps, screens, data, permissions, notices, agent actions, failures and acceptance checks. Cover the happy path and the bad day. | `Docs/Workflows/` | Workflows cover real use for each role; owner confirms them; no workflow depends on an open item without marking it **Open** |
| 5 | Edge case research | List failure cases for each core workflow and domain (network loss, conflicts, permission change mid-task, delete during edit, large files, sync retry, agent loop or approval, revoked link, limits, plugin crash, disk full, update mid-edit). Research how other tools handle them, with sources. Give each case a result and a check. | `Docs/Edge-cases.md` (Proposal) | Each core workflow and domain has edge cases, each with a stated result or **Open**; no result breaks a decision |
| 6 | Grill: edge cases | Ask only what changes behaviour. Show what the person sees and the data effect. Record choices in decisions, ADRs and docs. | Updated docs, decisions and ADRs | Owner confirms each result; every case is decided, deferred or **Open** |
| 7 | UI/UX research | Research patterns for core screens, states, accessibility (keyboard, screen reader, contrast, text size, motion), look (layout, type, colour, themes, tone) and screen sizes. Collect sources and examples. | `Docs/UI-UX.md` (Proposal) | Core screens, states, accessibility and look have sources and options; no recommendation breaks a decision |
| 8 | Grill: UI/UX | Ask only what sets the direction: navigation, layout, density, keyboard use, look, theme and tone. Record choices and mark details **Proposal** or **Open**. | Updated docs, decisions and ADRs | Owner confirms the look, feel and key UI patterns |
| 9 | UI/UX designs | Design every workflow, screen and edge case. State layout, controls, all states, keyboard use and plain text. Write look rules. Link designs to IDs and success statements. | `Docs/Design/` | Every workflow, inventory item and edge case is designed with a success statement; owner confirms the designs |
| 10 | Write PRDs | Write one PRD per feature area or milestone. Include problem, users, scope, requirements, targets, inventory items, workflows, edge cases, designs, data, permissions, success statements, dependencies and decision links. | `Docs/PRD/` | Each PRD links decisions, workflows, edge cases, designs, inventory items and targets; no PRD contradicts a decision |
| 11 | Final grill and refine | Test the PRDs against the workflows, architecture, designs, inventory and edge cases. Fix gaps. Update all docs. Run consistency checks. | Updated PRDs and docs | Owner signs off; every success statement is checkable; open items are decided or deferred |
| 12 | Tech stack research | List every tech choice needed. Compare options on fit, cost, maturity, skills, self-host needs, lock-in and upkeep. Draft the stack table as **Proposal**. | `Docs/Techstack.md` (Proposal) | Every core part has options, trade-offs and a recommendation; no option breaks a decision or an ADR |
| 13 | Grill: tech stacks | Owner picks each core choice, including test, lint and CI/CD tools. Record decisions and ADRs. Check the self-host path. | Final `Docs/Techstack.md`, decisions and ADRs | Owner confirms each core stack; the self-host path is clear |
| 14 | Specs and test plan | Write exact contracts (data schemas, APIs, events, webhooks, plugins, agent tools, file formats, limits), each with an example and error cases. Map every success statement, edge case result and target to a check. Set lint, type, docs and CI/CD checks and the bar for done. | `Docs/Specs/`, `Docs/Quality.md` | Every contract has an example and a test; every success statement, edge case result and target has a check; owner confirms the bar for done |
| 15 | Prompt and build | Split PRDs into tasks and milestones. Set up checks and CI/CD. Build in order. Write build-time questions in `Docs/Questions log.md`. Update docs when reality changes. | Working software, CI/CD, updated docs | Each milestone passes its PRD, design and quality checks; every success statement has a passing check or a signed manual check; a failed check blocks the merge |
| 16 | Public launch | Open hosted sign-up to everyone once all Core items ship. Check the launch gates. | Public launch | All Core items ship (D-79, D-81); sign-up is open to all (D-84); WCAG 2.2 AA passes (D-86); web, desktop and mobile systems work (D-87); the self-host path works (D-88); the privacy promise holds (D-89) |

A **gate** is what must be true before the next stage starts. After each research stage (2, 5, 7, 12), run a grill with docs before moving on.

## When docs are unclear or conflict

No agent or person picks a product answer alone. Any conflict goes to the owner.

**If a doc is unclear or silent:**

- If the answer changes what a person sees, what data is kept, who is allowed, a contract, a limit or a default: stop that part. Write an **Open** question in `Docs/Questions log.md` and bring it to the owner. Build other parts that do not depend on it.
- If the choice is internal and passes the contracts and checks: the builder may choose it. Do not silently change a product choice or a doc.

**If two docs conflict:**

- Stop that part. Do not choose a side. Do not change either doc. Write an **Open** question in `Docs/Questions log.md` and bring it to the owner.
- When the owner answers: update the decision or ADR, fix every doc that disagrees, and run the checks again.
- Old code, prototypes and research notes never settle a conflict.

## Rules for every stage

- Only owner-confirmed choices are **Decided** (D-07).
- Mark every claim **Decided**, **Proposal**, **Research**, **Idea** or **Open** (D-10).
- Use plain names and plain sentences (D-08). Write docs as we go (D-09).
- Explain data choices with a checkable example (D-11).
- One source of truth: decisions for choices, the questions log for questions, domain docs for how work happens, ADRs for hard-to-change choices, PRDs for build scope.
- Any conflict goes to the owner. Do not resolve it yourself. Do not silently change a doc.
- No agent makes a product choice alone. A new choice starts as an **Open** question.
- Every feature, screen, look and behaviour has a **What success looks like** statement.
- Every success statement, edge case result and non-functional requirement has a check. Use code, lint or CI when possible; use a manual list only when not.
- A failed check blocks the merge. Never weaken, skip or delete a check to make it pass.
- No item counts as done until its checks pass.
- Ask base questions first. Leave details as **Proposal** or **Open** for build time.
