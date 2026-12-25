# Process: from docs to build

This is the path from the current docs to a built product. Each stage ends at a gate. Do not start the next stage until its gate is true. If a later stage finds a gap, go back and fix the earlier doc.

## 1. Detail the plan and write the master PRD

**Output:** Updated domain docs, decisions and questions log; `Docs/PRD/Master PRD.md`.

**Gate:** Owner has checked all 17 domain docs. Open items are decided or deferred. Owner confirms the first-version scope, non-goals and every success statement. The Master PRD covers users, problems, scope, non-goals, success statements and the item list.

## 2. System architecture

**Output:** `Docs/Architecture.md` (Proposal).

**Gate:** Every area has options, trade-offs and a recommendation that breaks no decision. The owner confirms the direction.

## 3. Tech stack research

**Output:** `Docs/Techstack.md`.

**Gate:** The owner confirms each core stack, including test, lint and CI/CD tools. The self-host path is clear.

## 4. UI/UX inspiration and design

**Output:** `Docs/UI-UX.md`, `Docs/Design/`.

**Gate:** Core screens and the look have sources and options. Every workflow and screen has a design with a success statement. The owner confirms the look, feel, key patterns and designs.

## 5. Specs and test plan

**Output:** `Docs/Specs/`, `Docs/Quality.md`.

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

- If a doc is unclear or silent, and the answer changes what a person sees, what data is kept, who is allowed, a contract, a limit or a default: stop that part, write an **Open** question in `Docs/Questions log.md`, and bring it to the owner. Build other parts that do not depend on it.
- If the choice is internal and passes the contracts and checks, the builder may choose it. Do not silently change a product choice or a doc.
- When a later stage finds a gap or a conflict, fix the earlier doc through the owner's answer.

## Rules for every stage

- Only owner-confirmed choices are **Decided** (D-07).
- Mark every claim **Decided**, **Proposal**, **Research**, **Idea** or **Open** (D-10).
- Use plain names and plain sentences (D-08). Write docs as we go (D-09).
- Explain data choices with a checkable example (D-11).
- One source of truth: decisions for choices, the questions log for questions, domain docs for how work happens, ADRs for hard-to-change choices, the Master PRD and specs for build scope.
- Every feature, screen, look and behaviour has a **What success looks like** statement and a check.
- No item counts as done until its checks pass. Build-time questions go in `Docs/Questions log.md`.
