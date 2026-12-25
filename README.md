# Agent OS

Agent OS is a personal workspace with an agent development environment side. People and agents share the same tools, files and pages.

## Why Agent OS

Working with agents is split across chat tools, note apps, task boards and calendars. Each keeps its own data and tools. Agents see only what a chat gives them, and cannot do much of what a person does in one app.

Agent OS puts both in one workspace. Content stays in real files. Agents work through the same tools, permissions and approvals as the person, and every run leaves an entry in the activity record. It works for one person or a team, on the hosted service or a self-hosted install.

## What is in the workspace

Agent OS joins three tool families:

- **Agent development environment (ADE).** Hands-on work with coding agents: plans, tool actions, file diffs, command output, approvals, and three chat depths from a simple chat to a full IDE with code editor, terminal, file tree and Git tools. You can connect outside agent tools such as Claude Code, Codex CLI, Gemini CLI and Cursor Agent, or use the built-in agent with a model you bring.
- **Personal knowledge tools.** Markdown notes as real files, with properties, links, backlinks, tags, templates, views, live collaboration and quick capture. Notes use a rich editor with a source toggle, and other text or code files open in a source editor.
- **Workspace tools.** `.ics` calendar events, tasks, databases, forms, `.canvas` whiteboards and workflows, comments, notifications, search, sharing, roles and public links. History works like Git with versions, branches and merges, and export covers the workspace in open formats.

Agents and people use connected tools through open standards such as MCP, with plugins for tools that need extra setup.

## Principles

- **People and agents have parity.** Anything a person can do in the app, an agent can do through tools inside its permissions and scope.
- **Real files come first.** Notes, calendar events, canvases and attachments stay files in workspace folders. Tasks, views, agent chats, comments, roles and the activity record live in Agent OS data. Databases can be either.
- **Conflicts wait for a person.** Offline and sync changes that overlap, and branch merges, stop for a person to pick a version. Edits made together online merge in real time. Nothing is overwritten silently.
- **Agents act inside their scope.** Inside its role and scope an agent works without asking. Outside it, the agent asks and a person approves. Approvals and actions go in the append-only activity record.
- **Open source and portable.** Agent OS is AGPL 3.0. Self-hosting is first-class and free, with the same full app. Export covers files and app data in open formats. Agent OS does not train models on workspace content or sell data.
- **Simple for non-engineers, deep for engineers.** A non-engineer can connect an agent and model without the command line. The full ADE tools are there when wanted.

## Start here

- [Process](./Docs/Process.md): how the docs become a build and the gate at each stage.
- [Decisions](./Docs/Decisions.md): choices the owner has confirmed.
- [Glossary](./GLOSSARY.md): the shared words for the product.
- [Domains](./Docs/Domains/): the 17 product areas, their boundaries and open questions.
- [Workflows](./Docs/Workflows/Index.md): how people work step by step.
- [Non-functional requirements](./Docs/Non%20functional%20requirements.md): quality targets and how they are checked.
- [ADRs](./Docs/ADR/): choices that are hard to reverse.

## License

[AGPL 3.0](./Docs/ADR/0003%20AGPL%203.0%20Licensing.md).
