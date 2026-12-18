# User Journeys Map

A **user journey** is a story of what a person does, step by step, across the
product. Journeys live in this folder, one subfolder per domain. They are
separate from **recurring flows**: flows are the repeated system behaviour and
live in each domain doc (for example
[Domains/Notes/Notes.md](../Domains/Notes/Notes.md)).

Where a journey cannot be written yet, it is listed here as an **open item**,
not invented. The domain folders carry the facts that do exist and the open
items that block each journey.

## Index

| Journey                                                                 | Domain                        | Status                                                            | Doc                                                          |
| ----------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ |
| Type a note, link with `[`, open your own folder, edit with split panes | Notes                         | Draft seed                                                        | [Notes/Notes.md](Notes/Notes.md)                             |
| Create a view (for example a Kanban view) over workspace notes          | Views                         | Open item — waiting for OQ-16 and OQ-17                           | —                                                            |
| Schedule an event and see a task deadline on the calendar               | Calendar                      | Open item — current facts listed; waiting for OQ-19, OQ-21        | [Calendar/Calendar.md](Calendar/Calendar.md)                 |
| Invite a member and share one note with them                            | Permissions                   | Open item — waiting for OQ-01 to OQ-05                            | —                                                            |
| Bring your own agent, model and folder, then chat                       | Agents                        | Open item — current facts listed; waiting for OQ-22 to OQ-25      | [Agents/Agents.md](Agents/Agents.md)                         |
| An agent proposes a note edit and the user approves it                  | Agents + Notes (cross-domain) | Open item — current facts listed; depends on the permission model | [Cross-Domain/Cross-Domain.md](Cross-Domain/Cross-Domain.md) |

## Folder structure

```
User Journeys/
  User Journeys Map.md
  Notes/
  Calendar/
  Agents/
  Cross-Domain/
```

- [Notes/Notes.md](Notes/Notes.md) — draft seed built only from facts in the
  brief.
- [Calendar/Calendar.md](Calendar/Calendar.md) — open items with the facts that
  exist today.
- [Agents/Agents.md](Agents/Agents.md) — open items with the facts that exist
  today.
- [Cross-Domain/Cross-Domain.md](Cross-Domain/Cross-Domain.md) — open items with
  the facts that exist today.

## Rules for a journey doc

- Label a draft as **Draft**.
- Use the status labels from [Vision](../Vision.md).
- Do not present an open question as settled.
- Keep it in plain English: one idea per step, active voice.
