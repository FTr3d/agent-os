# Agents

_This doc describes the Agents domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Last mapped: 2026-12-24._

## What it is

### What an agent is
An agent is a helper that uses a language model to do work for a person or a workspace.

### Two ways to use agents
Agent OS uses agents in two ways (D-34):
- **Outside agent tools.** A person connects an agent they already use (for example Claude Code, Codex CLI, Gemini CLI or Cursor Agent) with its own account or install. It keeps its own models and login.
- **Agent OS's own agent.** A person brings a model (API key, local model or provider login) and picks an agent helper with instructions, tools and skills. It uses only the tools a person allows.

### Personal and workspace agents
Agents can belong to one person (**personal agent**) or to a workspace (**workspace agent**) (D-15). Agents run in Agent OS's cloud against cloud folders, or on a person's computer through the helper app against local folders (D-35, D-42).

### Outside agents run in an Agent OS chat tab
The helper app starts the outside agent tool on the person's computer against chosen local folders. Agent OS shows its session (messages, actions, diffs, command output and approvals) in an Agent OS chat tab. The tool keeps its own model, login and own tools. When it uses Agent OS tools, they follow the agent's scope and approvals. It runs while the helper app is on, from web or desktop. (D-167)

### Helpers and the agent setup
The built-in agent helpers are notes, research, coding and writing. Each agent is Agent OS app data with a name, instructions, model, tools, skills and context. A skill is an optional pack of extra instructions and adds no access by itself. People can edit helpers or make new agents, and can reset a helper to its default. (D-49, D-169)

### Shared helpers are templates
Sharing an agent helper through the sharing library copies its setup as a template a person can add. The template holds no models, keys or logins. The receiver's copy uses the receiver's own model and login. (D-169)

### Who uses a workspace agent and who sees chats
Any workspace member can chat with a workspace agent. The agent still acts only with its own role and scope. Approvals outside its scope go to people who can manage agents: owners, admins and custom roles with that permission. Workspace agent chats belong to the workspace and are visible to members who can see the activity record (D-70). Personal agent chats are private to their owner. People can delete their own chats. Deleting an agent keeps its activity record. (D-168)

### Three chat depths
Agent chats come in three depths and people choose: a simple chat with approvals; an ADE-level chat with plan, tool actions, diffs, command output and approvals; or a full IDE with code editor, terminal, file tree and Git tools (D-60).

### The agent setup
The built-in cloud agent uses the middle chat depth (plan, tool actions, file diffs, command output and approvals), plus outside agent connections, for example Claude Code running on a person's desktop. A run can start from a person, a schedule or a trigger (D-82, D-51, D-172).

## What it is not

- Not the model. The model is what the agent thinks with; the agent is the helper that does the work.
- Not a workspace member. A workspace agent acts with a role and a scope (D-23).
- Not only a coding tool (D-01, D-02).
- Not hidden memory. Lasting memory is ordinary workspace files the agent reads and writes inside its scope (D-170).
- Not a person's login session. Agents never sign in as a person (D-175).

## How people work in it

### Workflows

#### Workflow: Ask a coding agent to change a file (Proposal)

- **Goal:** change the pricing page with a coding agent the person already uses.
- **Steps:** (1) Connect Claude Code in Settings → Agents (D-41). (2) Choose the folder `pricing-site` and pick the agent for the chat (D-35). (3) Ask: "Update the pricing page and run the checks." (4) The session shows in an Agent OS chat tab (D-167). (5) The agent works inside its scope. (6) It asks approval for anything outside its scope; each approval is one time or a lasting allow for that step (D-23, D-46). (7) The person reviews the result.
- **What good looks like:** the work happens in the real folder; the person sees what the agent did and approves every step outside the scope.
- **Example:** Maya uses Claude Code on a local GitHub folder `pricing-site`. The agent asks to read `finance/`; Maya approves once. Later she changes its scope to include that folder (D-46).

#### Workflow: Run a helper every Monday morning (Proposal)

- **Goal:** a weekly plan note written before the week starts.
- **Steps:** (1) Start from the built-in helper "notes" and change its instructions (D-49, D-169). (2) Choose a model (D-34). (3) Add a schedule: every Monday at 8 (D-51, D-172). (4) The run happens in the cloud. (5) The helper writes the plan note and tells the person if something needs approval (D-43, D-172).
- **What good looks like:** the run stays inside its scope, and the result is waiting on Monday.
- **Example:** the helper reads open tasks and this week's `.ics` events, then writes `Weekly plan.md`.

### Guides

#### Guide: Connect an agent and run it on a folder (Proposal)

1. Open Settings → Agents.
2. Pick a built-in connector (for example Claude Code) or add a model (for example an OpenAI key or a local model). Plugins add more tools (D-41, D-44).
3. Choose a folder. Local folders need the desktop app or the helper app (D-35, D-42).
4. Pick the agent helper or custom agent (D-49, D-169).
5. Check the tools it may use. Tools can be added or removed for each agent (D-45, D-171).
6. Check the connections it uses; remove any you do not want it to use (D-175).
7. Send the first message, or add a schedule or trigger (D-51, D-172).

## How agents work in it

### Runs
A run starts from a person, a schedule or a trigger such as a new comment, a new file in a folder, a new mail, a new form answer, or an outside event through a plugin. Workflows can also start an agent run. Each run follows the agent's scope and approvals. (D-51, D-148, D-67)

### Schedules and run controls
A schedule or trigger belongs to the agent. A personal agent's owner sets them. A workspace agent's schedules and triggers are set and changed by owners, admins and custom roles with the manage agents permission (D-29), and follow its scope and approvals. An unattended run that needs approval pauses and asks through the notification channels (D-43), then waits. People with permission can pause or turn off a schedule or trigger and stop a waiting or running run. Each run goes in the activity record. Cloud agent time follows the plan (D-61); exact limits stay with Billing (Q-68). (D-172)

### Tools and MCP
One Agent OS MCP server gives agents the same actions people have (D-98), grouped by area: files, search, tasks, events, views and rows, comments, templates, notifications and sharing. Agent OS's own agents and connected outside agents use it. Every call checks permissions, field rules and scope, and goes in the activity record. Plugins add tools. People add and remove tools for each agent. The exact tool names and parameters stay **Proposal**. (D-171, D-45)

### Memory and context
There is no hidden long-term memory. Each new chat starts with the agent's instructions and the context a person gives it (chosen folders, notes, views in context D-150, templates). Within a chat the agent remembers the thread. Lasting memory across chats is ordinary workspace files the agent reads and writes inside its scope, so people can see, edit and export it. (D-170)

### Access
Workspace agents get a role and a scope. Inside it they act; outside it they ask. Approvals can be one time or a lasting allow; scope can be updated. Owners, admins and custom roles with the right permission add workspace agents and set scopes. A personal agent never has more access than its owner. (D-23, D-46, D-29)

### Keys, sign-in and connections
Agents never sign in as a person and never get a person's login session. Each agent uses model connections and tool connections owned by the person or the workspace. Keys are stored as secrets and never show in chats, files, exports or the activity record. A person can see which connections an agent uses and remove them in Settings → Agents. Removing a connection stops that agent's access at once. Workspace connections are managed by owners, admins and custom roles with the connection permission (D-138). (D-175)

### Templates
Agents can use note templates through a dedicated template tool. (D-97)

### Comments and the activity record
Agents read comments, reply in threads and resolve them inside scope, like people (D-33, D-98). An agent's reply shows it came from an agent. Agents can search and read the activity record when the person or role they act for can see it (D-70), inside scope. Every reply and resolve goes in the activity record. (D-173)

### Offline and local agents
A local agent through the helper app works offline against local folders when its model runs on the computer (for example Ollama or LM Studio). With a cloud model it needs a connection and waits. Cloud agents need the internet. Offline runs and edits sync later under D-59, D-52 and D-120. (D-174)

### Attention
Approvals and other needs reach people in the app, by email, by push and on the desktop. (D-43)

### Plugins and directory
Plugins use an open community directory, plus reviewed "official plugins". Plugins can add tools for agents, and a plugin lists what it needs before install (D-178). The plugin directory lives in Connections and plugins. Agents can search the sharing library and prepare an install or publish draft; a person confirms (D-182). (D-44, D-50, D-171)

### Record, apps and limits
Every agent run and tool action goes in the workspace activity record. Desktop and mobile apps have parity with the web app, so chats and approvals work on every app. Every app works offline, including local agents where possible. Cloud agent time is limited by plan. (D-66, D-54, D-59, D-61, D-174)

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Details inside the three chat depths (for example how diffs and plans look) are **Proposal** (D-60).
- The exact tool names and parameters of the Agent OS MCP server are **Proposal** (D-171).

## What is research

The old runtime landscape, chat UI patterns and agent feature research. They describe other products; they are not choices. Protocol names (MCP, ACP and others) and provider details are research until chosen.

## What is an idea

- Subagents and agent teams.
- A public gallery of agent helpers in the sharing library (Connections and plugins).
- A browser tool for agents.

## Open questions

- Exact cloud agent time limits (Q-68, D-61).
- The exact list of built-in connectors and model providers (D-41; the connection setup is in [Connections and plugins](Connections-and-plugins.md)).

## Research

- [Agent feature research](../../research/agents/feature-research.md)
- [Agent runtime landscape](../../research/agents/agent-runtime-landscape.md)
- [Chat UI patterns](../../research/agents/chat-ui-ux-patterns.md)
