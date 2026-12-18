# Utilities screen

The utilities open from the hamburger at the bottom of the icon strip. Each one
opens in a utility dialog over the workspace. This doc lists them and their
state in v0.0.2. Selectors and component pointers are in
[Screens/Shell.md](../Shell.md) and [Screens/Notes/Screen.md](../Notes/Screen.md).

| Utility                  | What it does today                                                                                                                             | Component                                      | State                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Approvals**            | Agent-write tiers (read-only / propose / auto), per-agent and per-path rules, and the proposal queue. Review shows a line diff before Approve. | `src/components/settings/Proposals.tsx`        | Implemented in code and tests. Agent tiers are **open** under multiuser (OQ-07).                               |
| **Permissions**          | Grants, effective-permission inspector, audit list, agent rules. Principals are `user` or `agent:…`; no accounts or roles.                     | `src/components/settings/Permissions.tsx`      | Implemented in code and tests. Role model is **open** (OQ-01).                                                 |
| **Recovery**             | Trash and restore, recovery settings.                                                                                                          | `src/components/settings/RecoverySettings.tsx` | Implemented in code and tests.                                                                                 |
| **Repositories**         | Clone or register a workspace folder.                                                                                                          | `src/components/settings/RepositoryDialog.tsx` | Implemented in code and tests.                                                                                 |
| **Providers**            | Provider settings panel.                                                                                                                       | `src/components/settings/Providers.tsx`        | Implemented in code; not re-verified in this pass.                                                             |
| **Routes**               | Routes panel.                                                                                                                                  | `src/components/settings/RoutesScreen.tsx`     | Implemented in code; not re-verified in this pass.                                                             |
| **Import Hermes config** | Imports Hermes configuration into providers and MCP connections.                                                                               | `src/components/settings/Import.tsx`           | Implemented in code and tests (`tests/agents/import-hermes.test.ts`). Hermes is optional in the new direction. |
| **Sessions**             | Also appears as the `Sessions` view in the Notes rail; lists agent sessions.                                                                   | `src/components/chat/SessionsList.tsx`         | Implemented in code and tests. Stays in app code; out of the Notes mockup.                                     |

## Notes

- The Agents dialog is opened from **Utilities → Agents** in the workspace menu
  (`src/components/ui/workspace-menu.tsx`). It holds sources and the shared
  session feed. The separate settings panels above are what the utilities list
  refers to.
- A toast system does not exist. Feedback is inline.
- Screens for multiuser permissions, role management and sharing do not exist.
  Do not draw them as settled screens.
