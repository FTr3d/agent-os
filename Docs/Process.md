# Process: from docs to build

This is the path from the current docs to a built product. Each stage ends at a gate. Do not start the next stage until its gate is true. If a later stage finds a gap, go back and fix the earlier doc.

## 1. Detail the plan and write the master PRD

**Output:** The [Master PRD](Master%20PRD.md), [Decisions](Decisions.md) and [Question log](Question%20log.md).

**Gate:** Each open item is decided or deferred. The first release has a defined scope. The Master PRD covers users, problems, scope, non-goals, success statements and the items to build.

### Review one product area at a time

1. Read the [glossary](../GLOSSARY.md), decisions and their rationale, previous answers and quality targets. Summarise each area's scope, status and last review date. Follow the [PRD order](Master%20PRD.md#product-areas) unless the owner chooses another.
2. Check the area's boundaries, user and agent workflows, terms, examples and success criteria against related areas. Look for gaps, conflicting claims and stale links. For Later items and outside tools, confirm only scope, boundaries, terms and links.
3. Check facts in the repo first. Ask the owner a numbered round of all questions that have no unresolved prerequisites. Give options, a recommendation, a reason and a concrete example or edge case. Phrase each recommendation so the owner can accept it with "yes". Wait for answers before the next round.
4. Record the options, recommendation, reasoning and answer in the Question log. Give each new question and decision the next free ID. Link each answer to its decision. Record the date, choice, reason and source question in Decisions. If a choice is hard to reverse, surprising without context and involves a real trade-off, add a numbered record under [Architecture decision records](Decisions.md#architecture-decision-records).
5. Update the PRD, related areas, quality targets and glossary as terms and choices settle. Summarise the changes and check with the owner before moving on. Do not change the area list without confirmation.

After the area reviews, settle the [quality targets](Question%20log.md#quality-targets). Agree on Version 0.1 (Q-72, D-82) and build order (Q-74). Revisit billing only when the owner is ready (Q-68, D-256). Record the release brief, app inventory and build order in the PRD. Check the gate with the owner before Stage 2.

## 2. System architecture

**Output:** `Docs/Architecture.md`.

**Gate:** Every area has options, trade-offs and a recommendation that breaks no decision. The owner confirms the direction.

## 3. Tech stack research

**Output:** `Docs/Tech stack.md`.

**Gate:** The owner confirms each core stack, including test, lint and CI/CD tools. The self-host path is clear.

## 4. UI/UX inspiration and design

**Output:** Screen designs and sources linked from the relevant PRD workflows.

**Gate:** Core screens and the look have sources and options. Every workflow and screen has a design with a success statement. The owner confirms the look, feel, key patterns and designs.

## 5. Specs and test plan

**Output:** Contracts and a test plan in the PRD. Define a check for each target and success statement. Automate checks in tests, lint or CI where possible.

**Gate:** Every contract has an example and error cases. Every workflow, success statement and target has a real test or check. The owner confirms the bar for done.

## 6. Build foundation

**Output:** Working skeleton with green CI: repo, checks and CI/CD, app shell, data model and file formats, accounts and sign-in, sync frame and the workflow test harness.

**Gate:** A failed check blocks the merge. One end-to-end workflow test passes in CI.

## 7. Build backend

**Output:** Working backend in order from the Master PRD and specs; workflow tests in CI; updated docs.

**Gate:** Every backend workflow test passes. No contract or decision is broken. The owner can try each item through tests or tools.

## 8. Build frontend

**Output:** Working app in order from the designs, wired to the real backend; end-to-end workflow tests in CI; updated docs.

**Gate:** Every workflow passes its end-to-end test on each app. The design, accessibility and quality checks pass. The owner confirms each item.

## After stage 8: public launch

Open hosted sign-up to all once all Core items ship and the launch gates pass: all Core items ship (D-79, D-81); sign-up is open to all (D-84); WCAG 2.2 AA passes (D-86); web, desktop and mobile systems work (D-87); the self-host path works (D-88); the privacy promise holds (D-89).

## Tests that keep behaviour working

Real tests that check workflows are part of the build, not a later step.

- Each workflow in the Master PRD gets tests for its happy path and its bad day: network loss, conflicts, permission change mid-task, delete during edit, revoked link, limits, agent approval and other edge cases.
- Write the tests with the item they cover, in stages 6, 7 and 8.
- Workflow tests test real behaviour through the real app, API or tools, not mocks of our own code.
- Tests stay in CI after they pass. A future change that breaks a workflow makes CI fail.
- A failed check blocks the merge. Never weaken, skip or delete a test to make it pass.

## When docs are unclear or conflict

No agent or person picks a product answer alone. Any conflict goes to the owner.

- If an answer affects visible behaviour, stored data, permissions, a contract, a limit or a default, pause that part. Record the conflict in [Question log](Question%20log.md) as **Open**. Keep both claims intact until the owner answers. Continue independent work.
- If the choice is internal and passes the contracts and checks, the builder may choose it. Do not silently change a product choice or a doc.
- When a later stage finds a gap or a conflict, fix the earlier doc through the owner's answer.

## Rules for every stage

- Only owner-confirmed choices are **Decided** (D-07).
- Mark every claim **Decided**, **Proposal**, **Research**, **Idea** or **Open** (D-10).
- Use plain names and plain sentences (D-08). Write docs as we go (D-09).
- Explain data choices with a checkable example (D-11).
- Keep requirements and workflows in the Master PRD, confirmed choices and their rationale in Decisions, and open items and answer history in the Question log. Mark a decision **Superseded** only after the owner confirms its replacement.
- Every feature, screen, look and behaviour has a **What success looks like** statement and a check.
- No item counts as done until its checks pass. Record build-time questions in [Question log](Question%20log.md).
