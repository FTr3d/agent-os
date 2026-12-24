# Live collaboration in base product

Agent OS keeps files real and stops on overlapping changes (D-13, D-52), and every app works offline (D-59). Domain triage first marked live collaboration as Later (D-81). The owner moved it to the base product (D-96) and set its reach: every shared item with an editor updates live (D-104), online edits merge in real time while D-52 still governs offline and sync conflicts and branch merges (D-105), presence follows access and each person can hide it (D-108), and an agent's live edits show like a person's inside its scope and approvals (D-107). How live edits fit versions and branches is deferred to History and Restore (D-106). The cost is deferred to the NFR and Version 0.1 planning rounds (D-116).

## Considered options

- **Later (not in the base product):** the first triage choice (D-81). Smaller base product; people still edit files and sync, but not together in real time.
- **Live for notes and text and code files first:** less work at launch; boards, views, comments and chats would update only after a refresh.
- **Live for every shared item, in the base product:** chosen. One live model for all items with an editor, with presence, cursors and live agent diffs (D-96, D-104).
- **Latest change wins online:** newer edits overwrite older edits at the same spot. Simpler, but it loses work and weakens D-52; not chosen. Online edits merge in real time, and D-52 still applies to offline and sync conflicts and branch merges (D-105).

## Consequences

- Online sessions merge changes without stopping. Offline and sync conflicts and branch merges still stop and wait for a person (D-52, D-105).
- History and Restore must say how live edits become versions and branches (D-106, D-58).
- Every area with an editor, including views, comments and agents, shares one live model and one presence rule (D-104, D-107, D-108).
- The cost and work of live collaboration is still **Open** and is handled with the NFR and Version 0.1 planning rounds (D-116).
