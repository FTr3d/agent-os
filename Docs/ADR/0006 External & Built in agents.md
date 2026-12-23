# Agents: connect outside tools and run a built-in agent

Agent OS lets people bring their own agents and models (D-04). The owner chose both ways (D-34). A person can connect an outside agent tool they already use (for example Claude Code, Codex CLI, Gemini CLI or Cursor Agent) with its own account or local install. A person can also use Agent OS's built-in agent with a model they bring (an API key, a local model or a provider login). Outside agents keep their own models and logins. The built-in agent gets instructions, tools and skills, and uses only the tools a person allows. Agents run in Agent OS's cloud against cloud folders, or on a person's computer through a helper app against local folders (D-35, D-42).

## Considered options

- **Outside tools only:** use agents people already have. Little control over their interface and tools; no built-in agent for people who do not code.
- **Built-in agent only:** one interface and permission model; people cannot use existing subscriptions and tools directly.
- **Both:** chosen. One product shows both kinds of chat, with the same sharing and permission rules.

## Consequences

Agent chats need a shared interface for two kinds of runtimes: cloud and local, outside and built-in. Approvals and scopes apply to both (D-23). The helper app is part of the product and the desktop app includes it (D-42, D-54); desktop adds local folders and local agents (D-54). The base product offers three chat depths that people choose: a simple chat, an ADE-level chat or a full IDE (D-60). The first working version starts with the middle depth, plus external agent connections; the simple chat and full IDE come later (D-82).
