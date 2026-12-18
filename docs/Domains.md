# Domains

A domain is a part of the product with its own rules, flows and code. Each
domain has its own folder and doc. This file is a short overview.

| Domain          | What it covers                                                                                                                                                                                                 | Folder                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Notes**       | Markdown editing, links, properties, previews, file tree, split panes, data and sample folders, the Notes mockup. Scope rule: everything people do in Word, Notion, Obsidian and other note/file/text editors. | [Domains/Notes/Notes.md](Domains/Notes/Notes.md)                         |
| **Views**       | User-created views over workspace data, such as a Kanban view or a list view. There is no hardcoded Task Board.                                                                                                | [Domains/Views/Views.md](Domains/Views/Views.md)                         |
| **Calendar**    | Events, recurrence, event types, saved calendar views, ICS import, deadlines                                                                                                                                   | [Domains/Calendar/Calendar.md](Domains/Calendar/Calendar.md)             |
| **Agents**      | Bring-your-own harness, model and credentials, agent roles, chat, sessions, agent tools, MCP connections                                                                                                       | [Domains/Agents/Agents.md](Domains/Agents/Agents.md)                     |
| **Workspace**   | A user's folder, files, repositories, providers, routes, recovery, Hermes import, app API                                                                                                                      | [Domains/Workspace/Workspace.md](Domains/Workspace/Workspace.md)         |
| **Permissions** | Multiuser workspaces, members, roles, custom roles, per-note sharing, how rules combine                                                                                                                        | [Domains/Permissions/Permissions.md](Domains/Permissions/Permissions.md) |

## How domains relate

- A **workspace** holds the user's folder and members.
- **Permissions** control who can do what inside a workspace and in each note.
- **Notes** are the core content. Views and Calendar show data from the
  workspace and from notes.
- **Agents** work inside the workspace. They share the user's abilities, within
  the permissions.

Each domain doc keeps its own flows. User stories that cross domains live in
[User Journeys](User%20Journeys/User%20Journeys%20Map.md). Central open
questions live in [Open-Questions.md](Open-Questions.md). The v0.0.2 product
facts (old `docs/product.md`) live in [Vision.md](Vision.md) with status
labels; the visual direction lives in [Design](Design/Design.md).
