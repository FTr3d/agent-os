# Rule promotions

Every correction in this repository either becomes a check, or it is not fixed.
One row per correction: what went wrong, what it became, and how we know the check
bites.

`verified-bites` is the column that matters. A check nobody has watched fail is a
comment — it records an intention, not a guarantee. The value is the name of the
fixture, test or compile error that fails when the rule is violated.

Rows dated 2026-12-13 were seeded from gates that already existed when this ledger
was created; the date is the seed date, not the incident date. Everything after
that row is written at the time of the fix.

| date       | correction (what went wrong)                                             | became                                                                        | verified-bites                                                                                                              |
| ---------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-13 | a UI change edited a file `docs/ui-map.md` cites and left the map stale  | `npm run policy` → `ui-map`                                                   | `scripts/policy/tests/ui-map.test.mjs`: "ui-map fails when a cited file changes without the map in that commit"             |
| 2026-12-13 | a commit declared `BREAKING` without recording the capability it removed | `npm run policy` → `breaking`                                                 | "breaking fails for a body declaration without a register change"; "breaking fails when the register only gains whitespace" |
| 2026-12-13 | a production build could start without `AGENT_OS_PASSWORD`               | `npm run policy` → `prod`                                                     | "prod fails for a non-zero exit without the auth message"; "prod fails for a process that stays up"                         |
| 2026-12-13 | an agent tool could be added with no hand path doing the same thing      | `PARITY` — a complete `Record` over `AgentToolId` (`shared/agents/parity.ts`) | `tsc`: a missing row is `TS2741`                                                                                            |
| 2026-12-13 | the client could import `domain/`                                        | `tests/agents/parity.test.ts`                                                 | that test fails on any `src/` import of `domain/`                                                                           |

## Where a rule goes, in order

1. **A type** that makes the wrong shape unrepresentable (`PARITY`, `AgentToolId`).
2. **An executable check** — `scripts/policy/index.mjs` for rules that need no test
   suite, a test when the rule is about behaviour. Each new check adds a fixture
   here and a row above.
3. **A decision record** — `docs/notes/decisions.md`, or an ADR for a choice a future
   reader cannot reconstruct from the code.
4. **`AGENTS.md`** only for what none of the above can carry. Nothing goes in that
   file that a check could enforce.

Dropping a correction is allowed and should be explicit: add the row with
`became = dropped` and one line of why. A correction remembered by nobody becomes
the same mistake again.
