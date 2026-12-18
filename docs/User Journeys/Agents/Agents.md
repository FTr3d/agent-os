# Agents journey

Status: **Open item**. No Agents journey is approved or written yet. This doc
keeps the facts that exist and the questions that block the journey.

## Facts today (v0.0.2)

- The Chat surface has a thread, a composer, an agent chip, a model chip and a
  send button. The brief calls it an idea-holding skeleton.
- Agent configs support drivers `openai-compatible`, `hermes-cloud` and
  `hermes-local`. Chat sessions are stored by the app and a session is bound to
  one driver.
- A user can review agent proposals in the Approvals utility.
- The new direction says: anyone can bring their own agent, model and folder.
  Hermes is one optional connectable agent, not the backend. Users define agent
  roles. Agents share the user's workspace abilities within permissions.

## Open items

- Which harnesses connect first and how a user connects one (OQ-22).
- How models and credentials are supplied (OQ-23).
- What a user-defined agent role is (OQ-24).
- What terminals mean and how deep the agents/terminal talk goes (OQ-25).
- How MCP fits (OQ-26).
- Which permissions apply when an agent acts (OQ-07).
- Do not write steps here until the owner sets the scope.
