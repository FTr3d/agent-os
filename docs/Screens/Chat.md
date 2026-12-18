# Chat screen

> Moved from the old `docs/ui-map.md` (§4) on 2026-12-18. Text, selectors and code pointers are kept as recorded on 2026-12-14. This is a map of the v0.0.2 Chat skeleton, not a spec.

## 4. Chat surface (`.surface-panel[aria-label="Chat workspace"]`)

```
page strip:  Kanban   Weekly review.md   Chat ×   +
──────────────────────────────────────────────────────────────────────────
New chat
                Ask your agent anything — your first message
                starts a new session.

                    ┌────────────────────────────────────────┐
                    │ (No agent)             Model: no model │
                    │ [ Ask your agent…            ]   Send  │
                    └────────────────────────────────────────┘
```

The composer is a floating rounded card at the bottom center of the thread
column. Thread and composer are a **720px column centred in the pane** (x
519–1239 at 1440×900), so "bottom of Chat" means that column, not the window
edge. There is **no session list inside Chat** — past sessions live in the
Notes rail's `Sessions` view (§2.1).

| What you see                                                 | Position                               | Component (`Chat.tsx`) | Selector                                                     |
| ------------------------------------------------------------ | -------------------------------------- | ---------------------- | ------------------------------------------------------------ |
| Thread title (`New chat` / session title)                    | Top of the surface                     | `606–610`              | `.chat-main-head`, `.chat-thread-title`                      |
| Surface-level alert                                          | Under the title                        | `611–615`              | `.chat-alert`                                                |
| Scroll region                                                | Everything between title and composer  | `616`                  | `.chat-scroll`                                               |
| Conversation log                                             | Inside the scroll region               | `617`                  | `.chat-thread[role="log"]`                                   |
| User message                                                 | Right-aligned bubble                   | `645–647`              | `.chat-msg.chat-msg-user`, `.chat-bubble`                    |
| Assistant answer card                                        | Left block with model label + Markdown | `662–698`              | `.chat-card`, `.chat-card-head`, `.chat-card-model`          |
| Code block (language tag + Copy)                             | Inside an answer                       | `157–168`              | `.chat-code`, `.chat-code-head`, `.chat-code-copy`           |
| Table                                                        | Inside an answer                       | `190–199`              | `.chat-table-wrap`                                           |
| Source chips (opened notes)                                  | Bottom of an answer                    | `680–695`              | `.chat-sources`, `.chat-chip`                                |
| "Working…" card                                              | After the user bubble, while pending   | `705–708`              | `.chat-card.chat-card-pending`                               |
| Error card + Retry / Start new session                       | After the user bubble on failure       | `715–738`              | `.chat-card-error`, `.chat-error-text`                       |
| Outcome-unknown card (`Outcome unknown — start new session`) | After an incomplete turn               | `86`, `648–657`        | `.chat-card`, `.chat-error-text`                             |
| Empty state                                                  | Center of the thread area              | `741–749`              | `.chat-empty`                                                |
| Composer                                                     | Floating card, bottom center           | `753–864`              | `.chat-composer`, `.chat-composer-card` (`chat.css:409–499`) |
| Agent chip (`No agent` / agent name)                         | Composer top-left                      | `762–774`              | `.chat-chip.chat-agent-chip`, aria-label `Agent: …`          |
| Agent picker popover                                         | Opens **upwards** from the chip        | `776–820`              | `.chat-menu.chat-agent-menu`, `.chat-agent-option`           |
| Model chip (`Model: …`)                                      | Composer top-right                     | `822`                  | `.chat-model-chip`                                           |
| Message textarea                                             | Composer bottom row, left              | `824–850`              | `[aria-label="Message"]`                                     |
| Send button                                                  | Composer bottom row, right             | `851–861`              | `.chat-send`                                                 |

Popovers are portalled outside the surface, so `.chat-surface`-scoped CSS never
reaches them — style `.chat-menu` and its children directly (see
`chat.css`).

---
