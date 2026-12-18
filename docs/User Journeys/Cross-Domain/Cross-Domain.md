# Cross-Domain journey

Status: **Open item**. No cross-domain journey is approved or written yet. This
doc keeps the facts that exist and the questions that block the journey.

## Candidate journeys and current facts

- **An agent proposes a note edit and the user approves it.** In v0.0.2 the
  Approvals utility shows the agent-write tier, rules and the proposal queue.
  Review loads a fresh comparison and shows a line diff before Approve is
  enabled. This is implemented in code and tests. Under the new direction it
  also depends on multiuser roles and per-note permissions
  ([Permissions](../../Domains/Permissions/Permissions.md), OQ-01 to OQ-07).
- **Share a note that is also shown in a view or on the calendar.** This needs
  views (OQ-16, OQ-17) and per-note sharing (OQ-03, OQ-04).

## Open items

- The multiuser permission model (OQ-01 to OQ-05).
- How agent grants and tiers work under multiuser roles (OQ-07).
- The Views model (OQ-16, OQ-17).
- Do not write steps here until the owner sets the scope.
