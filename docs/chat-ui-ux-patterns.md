# Chat UI/UX patterns — current AI chat surfaces (2026)

Research brief, 2026-12-08. Scope: layout, composer, message rendering, history navigation, agent/model configuration and session management in ChatGPT, Claude, Perplexity, Gemini, Grok, plus three open-source reference points (T3 Code, Open WebUI, LobeHub). Prices and model names change weekly; the durable part is _where controls live_ and _what the shell does at 360px_.

Evidence labels follow the wiki vocabulary. **Verified** = read in vendor docs, product teardowns, or measured in a browser during this pass. **Reported** = third-party documentation of a UI that was not inspected first-hand. Nothing here was tested behind a login.

Two notes on method:

- Widths labelled "measured" come from a live browser inspection of the public, logged-out surface at 1536 CSS px (Perplexity), or from published CSS/userscript measurements of the signed-in surface. Treat them as ranges, not brand constants.
- Native mobile apps and mobile web diverge. ChatGPT's 2026 app uses a bottom tab bar; the same account on mobile web still uses a drawer. Our target is a phone _browser_, so the app patterns are evidence for hierarchy, not chrome to copy literally.

---

## The five shifts that matter

1. **The conversation column stopped growing.** ChatGPT hard-caps at ~768px at any window size; Claude at 720px; Perplexity at 720px. Wider screens get more gutter, not longer lines.[1][15][34]
2. **The rail became a library, not a list.** Claude now shows Pinned, a deliberately short Recents (last day or three chats) and pushes the backlog into a Library with search scopes; ChatGPT splits Projects from Recents and moves the archive into Settings; Open WebUI has Pinned, Chats, Folders, Channels, Notes, Models as one predictable component.[11][4][26]
3. **The model picker moved into the composer.** Open WebUI explicitly moved it from the header into the input in v0.11; Claude, Gemini, Perplexity, Grok and T3 Code all put model/mode on the composer's right rail or inside the input card.[26][9][19][16][23][25]
4. **Agent configuration split into two layers.** The reusable thing (agent / project / model preset: prompt + tools + knowledge) is configured on its own page; the per-conversation thing (model, effort, reasoning) is switched in the composer. LobeHub, Open WebUI, ChatGPT Projects and T3 Code all converge on this split.[30][29][13][25]
5. **Mobile became navigation-first.** Bottom tabs (ChatGPT: Home / More / pinned shortcuts; Claude: Chat / Projects / Code / Artifacts), a full-screen chat list, and a docked composer that respects the keyboard and safe area — not a squeezed three-column desktop.[6][11][2]

---

## Product notes

### ChatGPT

**Layout.** Fixed left sidebar ~260–280px with New chat, Search, Projects, Recents, account footer; the thread is a centered column capped at **768px**, and the composer shares that cap. The rail can be closed entirely; width is fixed rather than user-resizable. In the standard desktop pattern the rail collapses to icons below ~1200px.[1][2][33] Projects sit in the sidebar above Recents rather than being a separate destination.

**Composer.** Docked at the bottom of the column. Deliberately empty on first load — no mode chips. A single `+` menu holds attach, Create image, Thinking, Deep research, Web search and Projects; a chosen mode becomes a **removable chip** above the input, and slow modes rewrite the placeholder and starter prompts so the cost is legible before send. Send is a filled circle that only activates with content; voice has two entry points (dictation vs conversation) that are easy to confuse. Model choice is not a free picker on the bar — it is plan/feature gated and lives in the model menu.[7]

**Messages.** The assistant answer is a **full-width row**, not a bubble; the user turn is the only right-aligned filled bubble. Per-message actions (copy, thumbs, share, regenerate, `N/N` version arrows, more) sit in a row under the completed answer. Reasoning is collapsed to a "Thought for 5s" label; clicking opens an Activity panel beside the chat instead of dumping chain-of-thought into the thread.[8]

**History.** Sidebar search (Ctrl/Cmd+K) has filters **All / Chats / Images / Documents / Projects**, matches titles _and_ message text, and includes archived chats (deleted chats never appear). Per-chat `•••` offers Archive and Delete; mobile uses press-and-hold. Archived chats live under **Settings → Archived chats** with their own search, Unarchive and Delete. Projects add Pin project, Pin chat, Rename, Archive chats as a group, and PIN-locked chats.[3][4][5]

**Agent/model config.** Projects carry instructions, files and optional project-only memory. Custom GPTs are being retired (standard retirement 2026-12-11) in favour of plugins that bundle instructions, reference files and connected apps; on web you can `@`-mention a GPT inside an existing chat, but not on mobile. Model switching is per message; the mobile app puts the Chat/Work switch _inside_ the model picker.[32][4][6]

**Session/agent management.** Projects view, Library, Dots, Codex local projects; artifacts and "writing blocks" stay in-thread as promoted blocks rather than a permanent right panel.[4][8]

### Claude

**Layout.** Centered content capped at **720px**, even on 4K.[15] The new (beta) web sidebar puts the logo and Chat/Code mode icons at top, a New button underneath, then Pinned, a short Recents (last day or three chats) with **Show all → Library**, user-defined sections (Work, Saved for later, Ideas, Personal), and Projects / Library / Explore / Search at the bottom. The old look remains one click away in the account menu.[11] Artifacts open in a panel beside the conversation only when a deliverable is promoted.[14]

**Composer.** A card, not a bar: starter pills on the empty state, `+` on the left (Add files or photos, Skills, Connectors, Design system, Plugins, Research, Memory), **model + effort** on the right, and the permission mode (Manual / Auto) below. Send appears when there is something to ship. Web search is on by default with no mode chip. On desktop the same card adds Project/folder and Record a skill; on web, Project and Devices.[9][10]

**Messages.** Assistant turns are full-width prose; the user turn is a right-aligned bubble capped at ~75% width. Actions sit under each assistant reply: copy, read aloud, thumbs, **Try again** with `1/N` version navigation. Selecting text in a reply exposes a "Reply" tooltip that drops a quote chip into the composer. Deliverables graduate to artifacts; short Q&A stays in-stream.[15][14][35]

**History.** Hover a conversation → `⋮` → Rename / Delete; "Chats and tasks" opens the full history with multi-select and Select all for bulk delete. Search opens a dialog with six scope tabs: **All, Artifacts, Sessions, Code, Projects, Scheduled**, plus a New session action. Recents is intentionally short; Library is the backlog.[12][11][10]

**Agent/model config.** Projects = instructions + knowledge base (RAG on paid plans) + their own chat history. The beta "new projects" turns a project into one long-running conversation that spawns parallel cloud threads, each starting from the project's files, repos, instructions and memory; the project Library collects files the user adds and files Claude produces. Model + effort are per-conversation; skills/connectors are per-message via `+`.[13][10]

**Session management.** Projects, artifacts gallery, scheduled tasks. Mobile adds a bottom bar for Chat, Projects, Code and Artifacts.[11][14]

### Perplexity

**Layout.** Measured logged-out at 1536px: sidebar **279px**, thread/composer column **720px**, centered. Sidebar sections: New session, Automations, Artifacts, Plugins, More, then Projects and Sessions (recents). A thread page adds Answer / Links / Images tabs and a Sources control that opens the source list.[34][16][17]

**Composer.** The ask bar carries **Search** and **Computer** mode chips _inside_ it, visible on first load; `+` on the left holds upload, connectors and Spaces/Projects; model picker, mic and submit on the right. Attachments render as a card with thumbnail, filename and size inside the bar, dismissible without clearing the query. In Computer mode the picker is relabelled "Orchestrator", acknowledging multi-model routing.[16]

**Messages.** User query is a right-aligned grey bubble; the answer is full-width, with inline citation chips, a short "answer" summary and a source list. Follow-ups are "Related" cards under the answer. Density is higher than ChatGPT/Claude: this is a research product, and the source surface is part of the answer.[16][34]

**History.** Every session is stored on the Sessions page (library), filterable by type (Deep Research, Create files/apps) and sortable newest/oldest; delete one or all. Sidebar keeps recent sessions. Projects (formerly Spaces) group threads, instructions (up to 8,000 chars), files and connectors; archive when done.[17][18]

**Agent/model config.** Model is chosen per query; Projects carry standing instructions and files; Automations are named, reusable runs. There is no separate "agent profile" — the project is the agent.[16][18]

### Gemini

**Layout.** A single centered column (reported ~640px) with a left side panel: New chat, Temporary chat, Library, Images, Scheduled, Customize, Videos, Notebooks, then the chat list. Settings sits at the bottom-left; the profile avatar/gear opens the redesigned settings groups.[22] The 2026 side-panel redesign adds a search control top-right and **filters: All, Ready, Needs attention, In progress**, plus a "Scheduled" item and suggested prompts.[21]

**Composer.** A pill bar with `+` on the left (Upload files, Add from Drive, Create image, Canvas, More tools → Deep research, Create music, Guided learning, Personal Intelligence), model nickname on the right ("Auto"/"Flash"), and thinking level inside the model picker flyout. Drive on the first `+` screen is the ecosystem hook.[19][22]

**Messages.** User query renders as a right-aligned card; the response is full-width with a sparkle mark, numbered sections, tables and **inline source chips** with hover popovers. A per-message row carries thumbs, regenerate, copy; contextual follow-up cards sit below; a Sources sidebar gives the audit view. Wide tables truncate on narrow viewports — a known weakness.[20]

**History.** Each chat's three-dot menu has **Share, Pin, Rename, Mark as unread, Delete**; search finds chats; "Branch in a new chat" starts from an answer. The list is flat — no native folders; Notebooks and Scheduled are the closest thing to projects.[22][21]

**Agent/model config.** Gems are being replaced by **Skills**, surfaced on a "Customize" page that reads like a mini app store; skills are activated with `@` in the composer. Model + thinking level are per conversation; deeper models are plan-gated in the picker.[21][22]

**Session management.** Notebooks (persistent research spaces), Scheduled actions, Deep research runs, Canvas artifacts.

### Grok

**Layout.** Nearly empty landing: sidebar of recent chats, Projects, and a top-right Imagine / Private pair. No starter pills or mode chips on first load. Measured logged-out at 1920px: the ask form is **764px**, centered. History has its own page at `/history`; chats started in X appear labelled "From X".[23][24][37]

**Composer.** `+` on the left (Upload a file, Recent, Projects, Skills, Add connector, Files), mode picker next to the box (**Auto, Fast, Expert, Build, Heavy**), mic and voice on the right. The current mode ("Fast") is visible before the first keystroke — honest cost tier on an otherwise blank page. Send appears as a filled arrow only when there is content.[23][24]

**Messages.** User turn is a compact right-aligned bubble; the answer is full-width with tables and a per-message action row. Voice mode swaps to a completely different full-screen shell with its own Stop control — a reminder that voice and text are different products.[23]

**History.** `/history` supports search, pin, rename and delete; Private chats are never stored; Projects group related chats. No native folders or single-chat export (third-party extensions fill that gap).[24]

**Agent/model config.** Modes are the primary "agent" choice; Skills and Connectors live in `+` and in Settings; custom instructions state is shown inside the model menu rather than a separate profile.[23][24]

### T3 Code (open source, agent control plane)

Included because it is the closest shipped analogue to "chat with agents + session history + configuration" rather than a single-vendor chatbot.

**Layout.** Project/thread sidebar on the left, conversation in the center, diff/review/files/browser panels on demand. A thread is the persistent unit; closing the client does not end it. Projects are directories; a thread has a workspace (current checkout or isolated worktree), approvals and linked issues/PRs.[25]

**Composer.** One bar carries **model, reasoning effort, permission mode, workspace and branch**. The model picker (`Cmd+Shift+M`) groups by provider, supports search and favourites, and the right arrow moves into reasoning effort and speed. This is the densest composer in the survey, and it works because every control is scoped to the run about to start.[25]

**Messages.** Agent turns contain text, tool calls, diffs and approval cards; checkpoints allow per-turn diff review and rewind. Not a bubble UI — the work product is the message.[25]

**History.** Threads persist server-side, grouped under projects; side chats (`/side`) branch without polluting the main thread; background dispatch and steering continue while the client is closed.[25]

**Config/management.** Providers are installed and authenticated per _environment_ in Settings, not per chat. Permission modes (Supervised/Auto/Full) are per thread. Approvals can be answered from any device; issues and PR badges open beside the conversation; a server-side queue keeps runs going.[25]

### Open WebUI (open source)

**Layout.** Six sidebar groups — **Pinned, Chats, Folders, Channels, Notes, Models** — all built on one section component so headers, chevrons and hover states behave identically. v0.11 narrowed the conversation column and lightened typography. Hovering a chat opens a read-only preview card with the last messages and turn count. Folders are project workspaces with their own page, default model, system prompt and knowledge.[26][28]

**Composer.** The model selector **left the header and moved inside the message input** in v0.11, with search, parameter sizes, "Set as default" at the bottom, and a **Compare** toggle that turns the list multi-select. `@` searches models, folders, knowledge collections and files in one menu. `+` holds per-session tools and attachments; tools are toggled per session, not globally.[26][27]

**Messages.** User bubble right; assistant full-width with avatar; rich Markdown including tables, LaTeX and Mermaid; code blocks with copy. Regenerate creates alternate versions with arrows under the reply; **Fork chat** copies history to a new chat; auto-scroll can be disabled so reading earlier text is not interrupted.[27]

**History.** Grouped **Today / Yesterday / Previous 7 Days**; `Cmd/Ctrl+K` search with filters and `tag:` queries; rename via pencil; archive with Status = Active/Archived/All and Sort = Last activity/Created; shift-click range selection with a bulk Archive/Delete bar. Archived chats are excluded from search unless `archived:true`.[28]

**Config.** **Workspace → Models** creates a preset on top of a base model: system prompt, knowledge, tools, skills, parameter overrides, model controls (approved parameter presets shown in chat), version history. A model can be read-only for users who may chat but not inspect its prompt.[29]

### LobeHub / LobeChat (open source)

**Layout.** Agent-first sidebar: agents and group chats are the top-level list, with groups, pinning and a Community/Agent Marketplace entry. Opening an agent shows its conversation plus a topic list; the Agent Profile/Builder page pairs configuration with a live chat panel.[30]

**Composer.** Standard `+` for web search (Smart/Provider), skills and connectors; model and params belong to the agent, not the bar — a deliberate contrast with the single-vendor products.

**History.** Conversations with an agent are **Topics**. The Topics panel has status tabs **All / Active / Running / Archived** with counts, filters (time, project), search, card/list views, sort, and grouping by time, project or status. Bulk actions: favourite, archive, move to agent, delete. Per-topic menu: rename/smart rename, duplicate, forward to another agent, move to another agent, export, delete. This is the richest session-browsing model in the survey and the best fit for agent runs that can be "running" or "waiting".[31]

**Agent config.** Agent Profile = avatar, name, description, **system prompt, model/provider, params (e.g. temperature), skills, connectors, knowledge**. Agent Builder generates a config from a plain-language description; agents can be duplicated, grouped, pinned, exported or published to the marketplace. External agents (including Hermes) can be connected through the same creation menu, retaining their own runtime.[30]

---

## Cross-product comparison

| Dimension         | ChatGPT                                    | Claude                                        | Perplexity                             | Gemini                      | Grok                       | T3 Code                                     | Open WebUI                       | LobeHub                     |
| ----------------- | ------------------------------------------ | --------------------------------------------- | -------------------------------------- | --------------------------- | -------------------------- | ------------------------------------------- | -------------------------------- | --------------------------- |
| Thread column     | ~768px fixed[1]                            | ~720px[15]                                    | 720px measured[34]                     | ~640px reported[36]         | ~764px measured[37]        | panel + diff                                | narrower in v0.11[26]            | standard centered           |
| Left nav          | ~260–280 rail, collapsible to icons[2][33] | Pinned + short Recents + Library/sections[11] | 279px sections + Projects/Sessions[34] | Side panel + filters[21]    | chat list + Projects       | projects/threads                            | 6 groups, one component[26]      | agents + groups             |
| Model picker      | in `+`/model menu, plan-gated              | right rail of composer, model + effort[9]     | right of ask bar[16]                   | right of pill, nickname[19] | mode picker beside box[23] | one bar: model/effort/permission/branch[25] | inside input, Compare toggle[26] | on agent profile[30]        |
| Assistant message | full-width row, actions below[8]           | full-width, actions below[8]                  | full-width + citations[34]             | full-width + chips[20]      | full-width + actions       | work product + approvals                    | full-width + avatar              | full-width                  |
| History model     | Projects + Recents + archive[4][5]         | Recents + Library + sections[11]              | Sessions library + Projects[17]        | flat list, pin/rename[22]   | /history, pin/rename[24]   | project > thread                            | folders + time groups[28]        | Topics with status tabs[31] |
| Agent config      | Project instructions / plugins[32]         | Project instructions + knowledge[13]          | Project instructions[18]               | Skills (ex-Gems)[21]        | Skills/connectors          | provider + permission                       | Workspace model preset[29]       | Agent profile + Builder[30] |
| Phone nav         | bottom tabs (app)[6]                       | bottom tabs (app)[11]                         | drawer (web)                           | side panel + filters[21]    | app                        | mobile app                                  | sidebar slides[28]               | TabBar component            |

---

## What to copy for Agent OS

Twelve decisions, ordered from shell to pixels. The recommendation assumes the existing 228px app rail, 760px phone breakpoint, dark purple/blue surfaces and shadcn primitives — no router.

**1. Keep one reading column and cap it at 720px.** `max-w-[45rem] mx-auto` for messages _and_ composer. ChatGPT pays a hard 768px cap even on ultrawide; Claude stops at 720; the 65–72 character line is the reason. Let code blocks and tables break out to the full column width, not the viewport.[1][15][2]

**2. Desktop shell: app rail + one collapsible session panel, not two permanent sidebars.** At ≥1280px: existing 228px rail + 248px session panel + 720px thread + gutters fits ~1280. Below 1280px the session panel becomes an overlay `Sheet`; below 768px it becomes a full-screen list. Do not add a third column for artifacts; use a sheet.[2][26]

**3. Make the session panel a library, not a dump.** Order: New chat button → Pinned agents → sessions grouped **Today / Yesterday / Previous 7 days** → "All sessions" link → footer settings. Put search at the top (`Cmd/Ctrl+K` opens a command dialog). Claude's short Recents and Open WebUI's time groups are the two best models; copying the full backlog into the rail is what makes these sidebars unreadable.[11][28]

**4. Session rows: outcome title, one metadata line, hover `⋯`.** Auto-title to 2–4 words without emoji (Open WebUI v0.11's explicit change). `⋯` holds Rename / Archive / Delete; Archive is primary, Delete sits behind the existing confirm dialog and routes through `trash.json`. On touch, show `⋯` always — never hover-only. Desktop-only hover preview is a nice-to-have, not v1.[26][28][5]

**5. Dock the composer as a card that shares the column width.** 12–16px radius, one surface step above the thread, 12–16px inner padding, autogrow to ~8 lines then scroll. Left: `+` attachments and an **agent chip**. Right: model chip, then a 32–36px circular send that becomes **Stop** in place while a turn runs (44px on phone). Enter sends, Shift+Enter newlines. Attachment thumbnails live _inside_ the card with a dismiss `×` and filename — every product converged on this.[7][9][19][16]

**6. Separate "agent" from "model" in the picker, and show the constraint.** Agent = persona + system prompt + tools + default model; model = driver + model id + effort. One popover, two columns: agents left, models for the selected agent right, with plain-language outcome labels ("fast", "deep", "code") and a check on the current choice. Because a session is bound to one driver, switching to an agent on another driver must say **"Starts a new session"** and disable in-place switching. This is the single most important adaptation of the surveyed patterns to our spec.[30][29][9]

**7. Render assistant turns as rows, user turns as one bubble.** Assistant: full width, no bubble, small agent avatar + name only when the agent changes (or in a multi-agent thread), 15–16px/1.6 prose, headings and lists with tight vertical rhythm. User: right-aligned filled bubble, max 80%, subtle border. Code blocks get a header with language + copy; tables get `overflow-x-auto`; no timestamp on every message — put one on hover or at the turn's action row. Claude's 75% user bubble and ChatGPT's row/bubble split are the reference.[15][8][2]

**8. Put a stable action row under every completed assistant turn.** Copy, Regenerate (with `1/N` version arrows when used), Fork (deferred but reserve space), More. Keep it always visible on phone; reveal on hover on desktop. Add a collapsed "Thought for Ns" / "Used 2 tools" disclosure above the answer for reasoning and tool traces — never dump the trace into the prose.[8][27]

**9. Design the full turn state machine now, even with non-streaming v1.** `queued` (skeleton within 150ms) → `working` (elapsed timer + Stop) → `done` / `stopped` (partial preserved, Continue + Regenerate) / `error` (one-line cause + Retry or Switch model). Optimistically append the user message before the request. When SSE lands, add a caret and auto-scroll only while the viewport is within ~100px of the bottom; otherwise show "Jump to latest". This is cheap to build now and expensive to retrofit.[2][27]

**10. Make history search a command dialog with scopes; add run status when runs become async.** `Cmd/Ctrl+K`: All / Sessions / Agents, plus filter chips for agent (and, in v1.1, status). LobeHub's **All / Active / Running / Archived** tabs are the right model once agent runs can outlive the view; Perplexity's type filters and Claude's six scope tabs show the same instinct. Search titles _and_ message text, show a snippet with the match, and keep archived results behind an explicit filter.[31][10][17][3]

**11. Give agents their own page, with a live test chat.** List view: avatar, name, one-line description, driver/model badge, last used, `⋯` Duplicate/Delete. Editor: name, avatar, description, system prompt (large, folded preview when saved), driver, model, tools/playbooks, temperature. Right side: a real chat panel that uses the unsaved draft — LobeHub's Agent Builder and Open WebUI's model editor both prove that "configure next to a conversation" beats a modal form. Per-session overrides should be limited to model/effort within the same driver; the driver itself is fixed at session creation per the spec.[30][29]

**12. Treat the phone as a different shell, not a narrower one.** Galaxy S25 browser is ~360×780 CSS px before the URL bar. At ≤760px: Chat takes the full viewport; a 52–56px top bar holds history, title (truncated, tap to rename), agent chip and `⋯`; the session list is a full-screen sheet; the composer is sticky with `100dvh`/`dvh` and `pb-[env(safe-area-inset-bottom)]`; 16px gutters, 15px body, 44px targets. Hide the existing app rail while in Chat and expose Chat/Agents as a two-tab bottom bar, or keep the rail as a slim top strip — but do not stack the 228px rail, a session panel and a thread at 360px. Hover-only affordances must have tap equivalents; a persistent artifact panel must become a full-screen sheet.[2][6][11]

### Two things to deliberately not copy

- **Perplexity's mode chips on first load.** Search/Computer chips are correct for a research product; for a personal life OS they front-load a choice the user does not yet have. Keep the agent chip visible and put tools behind `+`.[16]
- **Claude's/Gemini's "effort" jargon on the bar.** "Sonnet 4.6 · Low" reads like a quality downgrade. If effort ships, label it inside the picker ("thorough / quick") and keep the bar to agent + model.[9][19]

### Concrete layout tokens for the React + Tailwind v4 build

| Token         | Desktop ≥1280           | Laptop 768–1279     | Phone ≤767                                 |
| ------------- | ----------------------- | ------------------- | ------------------------------------------ |
| App rail      | 228px (existing)        | 228px / icon rail   | hidden or bottom tabs                      |
| Session panel | 248px, collapsible      | overlay `Sheet`     | full-screen sheet                          |
| Thread        | `max-w-[45rem]` (720px) | fluid, 24px gutters | 100%, 16px gutters                         |
| Composer      | same 720px, docked      | same                | sticky, `pb-[env(safe-area-inset-bottom)]` |
| Artifacts     | right `Sheet` 400–480px | `Sheet` overlay     | full-screen `Sheet`                        |
| Type          | 16px/1.6 prose          | 16px                | 15–16px                                    |
| Touch target  | 36px                    | 40px                | 44px                                       |

Use `ScrollArea` for the thread, `Command` for search, `Popover` for the agent/model picker, `Collapsible` for reasoning/tool traces, `Sheet` for history and artifacts, `AlertDialog` for delete. Keep three surface levels (canvas / panel / raised) and one accent for send, active agent and focus — the purple/blue theme already supplies the accent; the chat surface should not add a second one.

---

## Sources

[1] https://usermods.kennethballenegger.com/chatgpt/wide-chat — ChatGPT conversation and composer capped at 768px (checked 2026-11-17)
[2] https://www.setproduct.com/blog/ai-chat-interface-ui-design — Anatomy, 720–768px reading width, rail collapse under ~1200px, mobile docked composer (2026-05-29)
[3] https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt — Sidebar search, filters, archived/deleted behaviour
[4] https://learn.chatgpt.com/docs/projects — Projects and chats: pin, rename, search, archive, locked chats
[5] https://help.openai.com/en/articles/8809935-deleting-and-archiving-chats-in-chatgpt — Archive/delete, archived chats management
[6] https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app — Home/More, Projects under More, pin to tab bar; layout summary: https://www.terapep.com/blog/chatgpt-new-mobile-design-turn-on-projects-pin-tab-bar-guide-2026/
[7] https://aiuxplayground.com/teardowns/chatgpt/composer — Calm bar, one `+` menu, removable chips, send states
[8] https://aiuxplayground.com/teardowns/chatgpt/output — In-thread replies, reasoning Activity panel, version navigation, actions below the answer
[9] https://aiuxplayground.com/teardowns/claude/composer — Composer card, model + effort right rail, `+` menu, send-on-content
[10] https://www.weloveclaude.com/features/chat-composer — Unified composer contents, `+` menu, search scopes (also /whats-new, 2026-12-06)
[11] https://www.testingcatalog.com/anthropic-rolling-out-a-new-look-for-claude-on-the-web/ — Pinned, short Recents, Library, custom sections, mobile bottom bar (2026-12-04)
[12] https://support.claude.com/en/articles/8230524-delete-or-rename-a-conversation — Rename/delete, multi-select in Chats and tasks
[13] https://support.claude.com/en/articles/9517075-what-are-projects — Project instructions, knowledge, RAG, beta parallel threads
[14] https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them — Artifacts and templates
[15] https://github.com/Khalidabdi1/design-ai/blob/c46449573bafa883484dcfcfd5499eec39725554/design-md/anthropic/DESIGN.md — Claude 720px centered content, user bubble max-width 75%
[16] https://aiuxplayground.com/teardowns/perplexity/composer — Search/Computer chips, `+` menu, file card, Orchestrator/model pickers
[17] https://www.perplexity.ai/help-center/en/articles/10354769-what-is-a-thread — Sessions page, filters, delete
[18] https://www.voxota.com/articles/use-perplexity-spaces/ — Perplexity Projects (ex-Spaces): sidebar entry, instructions, files, sharing (help center read 2026-10-15)
[19] https://aiuxplayground.com/teardowns/gemini/composer — Pill bar, `+` tree with Drive, nickname on right, thinking flyout
[20] https://aiuxplayground.com/teardowns/gemini/output — Structured answers, tables, inline source chips, follow-up cards
[21] https://9to5google.com/2026/09/28/gemini-side-panel-settings-redesign/ — Side panel filters (All/Ready/Needs attention/In progress), Scheduled, Customize/skills replacing Gems (reported)
[22] https://www.ai-toolbox.co/gemini-management-and-productivity/how-to-use-gemini-2026 — Sidebar items, three-dot chat menu, model picker, Settings placement (2026-11-19)
[23] https://aiuxplayground.com/teardowns/grok/composer — Empty landing, Fast on bar, `+` menu, send/voice states
[24] https://www.ai-toolbox.co/grok-management-and-productivity/how-to-use-grok-2026 — Modes, `+` menu, history search/pin/rename/delete, Private (2026-11-26)
[25] https://flaviocopes.com/t3-code/ — T3 Code: projects/threads, one-bar composer, provider model picker, approvals, checkpoints (2026-12-01)
[26] https://openwebui.com/blog/v0-11-0-the-interface-reorganized — Sidebar rebuild, six groups, model picker moved into input, hover previews, Compare
[27] https://docs.openwebui.com/features/chat-conversations/chat-features/ — Fork, regenerate versions, rich rendering, auto-scroll setting, `@` attachments
[28] https://docs.openwebui.com/features/chat-conversations/chat-features/history-search — Time grouping, search filters, rename, archive/status, multi-select, slide-in sidebar
[29] https://docs.openwebui.com/features/workspace/models/ — Model presets: base model + prompt + knowledge + tools + params, model controls
[30] https://lobehub.com/docs/usage/getting-started/agent — Agent profile, system role, model, skills, connectors, groups, pin, external agents
[31] https://lobehub.com/docs/usage/agent/topic — Topics panel: status tabs, filters, search, views, bulk actions, rename/archive/delete
[32] https://help.openai.com/en/articles/8554407 — GPTs in ChatGPT; retirement schedule and plugins migration
[33] https://github.com/Sebastians007/refero-design-library/blob/main/designs/chatgpt-DESIGN.md — ChatGPT sidebar 260–280px, 1200px page cap, control radii (normalized reconstruction)
[34] Browser measurement, https://www.perplexity.ai/ — logged-out thread at 1536 CSS px: sidebar 279px, thread/composer 720px (2026-12-08)
[35] https://aiuxplayground.com/teardowns/claude/output — In-thread answers, Try again version navigation, quote-to-reply, per-message actions
[36] https://www.justzix.com/en/blog/customize-chatgpt-claude-gemini-ui-css-justzix — Claude 720px default, ChatGPT ~768px, Gemini ~640px column (2026-05-15)
[37] Browser measurement, https://grok.com/ — logged-out ask form 764px wide at 1920 CSS px (2026-12-08)
