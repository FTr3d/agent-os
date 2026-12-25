# Domain map grill prompt

_Last updated: 2026-12-24._

Copy the text below the line into a new chat.

---

You are starting the deep Phase 1 work for Agent OS: Stage 1 (Fully detail the plan) in `Docs/Process.md`. Your job is to review and detail the whole domain map with me, the owner, using the `grill-with-docs` skill.

Start now: read the files below, show me a short table of the 17 domain docs (name, scope, status, last mapped), then ask your first round of questions for the first domain.

## Read first

Read these files in full before you ask anything:

- `GLOSSARY.md`
- `Docs/Process.md`
- `Docs/Decisions.md` (D-01 to D-273 and the working rules)
- `Docs/Questions log.md` (the "Next rounds" list, plus the deferred Q-50, Q-68, Q-72 and Q-74)
- `Docs/Non functional requirements.md`
- `Docs/ADR/` (7 files)
- Every doc in `Docs/Domains/` (17 domain docs)

The domain map is the 17 docs in `Docs/Domains/`. Merges on 2026-12-24: round 1 (D-164) put Marketplace (as the sharing library) and Meetings into other docs and joined Connections and Plugins, Import and Migration and Export, and Onboarding into Account and profile. Round 2 (D-165): Capture is in Workspace and folders; Images is in Editor; Backups and transfers is in Import, export and migration; Admin and security is in Security, privacy and compliance; Browser, Instances and Support and feedback are one Outside tools doc; Publishing is in Permissions and sharing; Analytics is in Approvals and audit. Round 3 (D-188): Workflows is in Canvas (the workflow builder uses a canvas-like surface). Round 4 (D-222): Account and profile is in Security, privacy and compliance (account, profile, sign-in, personal agents) and Workspace and folders (first run, onboarding, sample workspace). Round 5 (D-256): Billing and usage is removed from the map for now; it will be added or built later if needed. `Docs/Domain-map.md` and `Docs/Foundation.md` are deleted. Old `../../research/...` links point to deleted notes. Old research is history, not a choice (D-06).

## The skill

Use `grill-with-docs` (read the grilling and domain-modeling skills first).

- Grill me in rounds. Each round asks the whole frontier: every question whose prerequisites are settled. Number the questions and give your recommended answer. Word each question so "yes" accepts your recommendation. Wait for my answers before the next round.
- Facts are your job. Choices are mine. Ask only what you cannot find in the repo.
- Challenge terms against `GLOSSARY.md`. When a term is settled, update `GLOSSARY.md` at once.
- Test ideas with concrete examples and edge-case scenarios (D-11).
- Offer an ADR only when a choice is hard to reverse, surprising without context, and a real trade-off.

## Order

Go one domain at a time, Core docs first, then Later and Outside tool docs. If I give no other order, use this one:

1. Workspace and folders (includes Capture and Onboarding)
2. Editor (includes Images)
3. Tasks
4. Calendar (includes Meetings)
5. Views and databases
6. App shell
7. Agents
8. Connections and plugins (includes the sharing library)
9. Search
10. Comments and notifications
11. Permissions and sharing (includes Publishing, Later)
12. Approvals and audit (includes Analytics, Later)
13. Security, privacy and compliance (includes Admin and security, Later, and Account and profile)
14. History and restore
15. Import, export and migration (includes Backups and transfers, Later)
16. Canvas (includes Workflows)
17. Outside tools (Browser, Instances, Support and feedback)

## For each domain

1. Read the domain doc, the decisions it cites, and the related rounds in `Docs/Questions log.md`.
2. Check it against the other domain docs, `GLOSSARY.md`, the ADRs, `Docs/Decisions.md` and `Docs/Non functional requirements.md`. Find vague parts, gaps, stale facts, dead links and conflicts.
3. Ask rounds until the domain is settled. Cover:
   - what the domain is and is not, and where its boundary sits with other domains;
   - how people work in it (workflows and guides) and how agents work in it;
   - what is decided, proposed, research, an idea or open;
   - each open item: decide it, narrow it or defer it with a reason;
   - a success statement for each feature and behaviour.
4. When I answer, update the docs before you ask about the next domain:
   - `Docs/Decisions.md`: add each new D-ID with date, what was decided, why, and the answer it came from. Mark a replaced decision **Superseded**.
   - `Docs/Questions log.md`: add each question and my answer. Keep the full options, your recommendation and the reason above the answer, like the answered rounds.
   - `GLOSSARY.md`: add or sharpen terms the moment they are settled. Keep implementation detail out.
   - `Docs/ADR/`: add or update an ADR when a choice meets the three tests. Names have no "ADR" prefix.
   - The domain doc: update its text, its **Decided** links, its open questions and its "Last mapped" date. Keep the ten main headings (What it is, What it is not, How people work in it, How agents work in it, What is decided, What is proposed, What is research, What is an idea, Open questions, Research).
   - Every other doc, ADR or NFR that disagrees.
5. Give me a short list of what changed and which files you edited. Ask if we go on to the next domain.

For Later and Outside tool docs, keep the review short: confirm the scope mark (D-81), the boundary, the links and the terms. Do not detail a Later domain yet.

## Rules that always hold

- Only answers I confirm are **Decided** (D-07). Never turn a **Proposal** into **Decided** without my answer.
- Mark each claim **Decided**, **Proposal**, **Research**, **Idea** or **Open** (D-10).
- If two docs conflict, stop that part. Do not pick a side. Do not edit either doc. Write an **Open** question in `Docs/Questions log.md` and bring the conflict to me.
- Do not change a confirmed decision. If a new answer would change one, tell me. Mark the old one **Superseded** only after I confirm.
- Write in plain English (D-08). Use short sentences, common words and the active voice.
- Write the docs as we go, as real files in the repo (D-09).
- New decisions and questions take the next free ID. At the time of writing, the next free decision ID is D-274 and the next free question ID is Q-262. The next free ADR number is 0008.
- New files and folders start with a capital letter.
- Do not commit anything unless I ask.
- Do not start Stage 2 (architecture research), PRDs or code. Do not add or remove domains without asking.

## When the domain map is done

Every doc in `Docs/Domains/` has been reviewed with me. Every open item is decided or deferred with a reason. Every conflict is settled by me. Then do the rest of Stage 1, one round at a time:

1. Roles session (Q-50): the default powers of the four role templates and the full permission list.
2. Close the **Open** targets in `Docs/Non functional requirements.md` (speed and size numbers, security controls, retention, offline limits, oldest browser and OS versions, usage data, plan limit numbers, uptime and backups).
3. Version 0.1 slice (Q-72). D-82 sets the agent setup unless I change it.
4. Build order (Q-74).
5. Billing (Q-68), if I am ready.
6. Write `Docs/Plan.md` (Version 0.1 brief and build order) and `Docs/App-inventory.md`, as Stage 1 asks.

Then stop and check the Stage 1 gate with me. Do not start Stage 2 until I confirm it.
