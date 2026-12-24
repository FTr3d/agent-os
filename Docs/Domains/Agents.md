# Agents

_This doc describes the Agents domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-22._

## What it is

### What an agent is
An agent is a helper that uses a language model to do work for a person or a workspace.

### Two ways to use agents
Agent OS uses agents in two ways (D-34):
- **Outside agent tools.** A person connects an agent they already use (for example Claude Code, Codex CLI, Gemini CLI or Cursor Agent) with its own account or install. It keeps its own models and login.
- **Agent OS's own agent.** A person brings a model (API key, local model or provider login) and picks an agent helper with instructions, tools and skills. It uses only the tools a person allows.

### Personal and workspace agents
Agents can belong to one person (**personal agent**) or to a workspace (**workspace agent**) (D-15). Agents run in Agent OS's cloud against cloud folders, or on a person's computer through the helper app against local folders (D-35, D-42).

### Three chat depths
Agent chats come in three depths and people choose: a simple chat with approvals; an ADE-level chat with plan, tool actions, diffs, command output and approvals; or a full IDE with code editor, terminal, file tree and Git tools (D-60).

### The agent setup
The agent setup is the built-in cloud agent with the middle chat depth (plan, tool actions, file diffs, command output and approvals), plus external agent connections, for example Claude Code running on a person's desktop. Runs start from the person only (D-82).

## What it is not

- Not the model. The model is what the agent thinks with; the agent is the helper that does the work.
- Not a workspace member. A workspace agent acts with a role and a scope (D-23).
- Not only a coding tool (D-01, D-02).

## How people work in it

### Workflows

#### Workflow: Ask a coding agent to change a file (Proposal)

- **Goal:** change the pricing page with a coding agent the person already uses.
- **Steps:** (1) Connect Claude Code in Settings → Agents (D-41). (2) Choose the folder `pricing-site` and pick the agent for the chat (D-35). (3) Ask: "Update the pricing page and run the checks." (4) The agent works inside its scope. (5) It asks approval for anything outside its scope; each approval is one time or a lasting allow for that step (D-23, D-46). (6) The person reviews the result.
- **What good looks like:** the work happens in the real folder; the person sees what the agent did and approves every step outside the scope.
- **Example:** Maya uses Claude Code on a local GitHub folder `pricing-site`. The agent asks to read `finance/`; Maya approves once. Later she changes its scope to include that folder (D-46).

#### Workflow: Run a helper every Monday morning (Proposal)

- **Goal:** a weekly plan note written before the week starts.
- **Steps:** (1) Start from the built-in helper "notes" and change its instructions (D-49). (2) Choose a model (D-34). (3) Add a schedule: every Monday at 8 (D-51). (4) The run happens in the cloud. (5) The helper writes the plan note and tells the person if something needs approval (D-43).
- **What good looks like:** the run stays inside its scope, and the result is waiting on Monday.
- **Example:** the helper reads open tasks and this week's `.ics` events, then writes `Weekly plan.md`.

### Guides

#### Guide: Connect an agent and run it on a folder (Proposal)

1. Open Settings → Agents.
2. Pick a built-in connector (for example Claude Code) or add a model (for example an OpenAI key or a local model). Plugins add more tools (D-41, D-44).
3. Choose a folder. Local folders need the desktop app or the helper app (D-35, D-42).
4. Pick the agent helper or custom agent (D-49).
5. Check the tools it may use. Tools can be added or removed for each agent (D-45).
6. Send the first message, or add a schedule or trigger (D-51).

## How agents work in it

### Runs
A run starts from a person, a schedule or a trigger such as a new comment, a new file in a folder, a new mail, or an outside event through a plugin. Workflows can also start an agent run. Each run follows the agent's scope and approvals. (D-51, D-67)

### Tools
No fixed list. Plugins and models define the tools; people add and remove tools for each agent. (D-45)

### Access
Workspace agents get a role and a scope. Inside it they act; outside it they ask. Approvals can be one time or a lasting allow; scope can be updated. Owners, admins and custom roles with the right permission add workspace agents and set scopes. A personal agent never has more access than its owner. (D-23, D-46, D-29)

### Parity
Agent and user parity is a hard requirement: anything a person can do in the app, an agent can do through tools, inside its scope. The exact tools and MCP design are **Open**. (D-98)

### Templates
Agents can use note templates through a dedicated template tool. (D-97)

### Comments
Agents can read comments through Agent OS. (D-33)

### Attention
Approvals and other needs reach people in the app, by email, by push and on the desktop. (D-43)

### Plugins and directory
Plugins use an open community directory, plus reviewed "official plugins". (D-44, D-50)

### Record, apps and limits
Every agent run and tool action goes in the workspace activity record. Desktop and mobile apps have parity with the web app, so chats and approvals work on every app. Every app works offline, including agents where possible. Cloud agent time is limited by plan. (D-66, D-54, D-59, D-61)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Details inside the three chat depths (for example how diffs and plans look) are **Proposal** (D-60).
- Built-in helper names (notes, research, coding, writing) are examples; the short list is **Open**.
- Scheduled and triggered runs: who can add them, pause controls and exact cloud agent time limits are **Open** (cloud agent time is limited by plan, D-61).
- Sharing agent helpers as templates: the exact flow is **Open**.

## What is research

The old runtime landscape, chat UI patterns and agent feature research. They describe other products; they are not choices. Protocol names (MCP, ACP and others) and provider details are research until chosen.

## What is an idea

- Subagents and agent teams.
- A public gallery of agent helpers in a marketplace.
- A browser tool for agents.
- An agent that can reply to comments (also **Open**).

## Open questions

- Design details inside the three chat depths (D-60); exact cloud agent time limits and who can add schedules (D-61); how local agents run offline (D-59).
- Open details: the full list of tools and the approval screen; whether agents can reply to comments or resolve them; the protocol and provider list.
- How an external agent on a person's desktop connects to a workspace, for example through the helper app (D-35, D-42, D-82).

## Research

- [Agent feature research](../../research/agents/feature-research.md)
- [Agent runtime landscape](../../research/agents/agent-runtime-landscape.md)
- [Chat UI patterns](../../research/agents/chat-ui-ux-patterns.md)
