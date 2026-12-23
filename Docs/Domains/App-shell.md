# App shell

_Status: partly **Decided**, mostly **Proposal**. Open items are marked **Open**. Includes Customisation (merged 2026-12-23). Last mapped: 2026-12-23._

## What it is

**Decided.** The first screen is a workspace home: today's calendar, recent notes and files, saved views and open agent chats. A person opens any tool from there and can change what the home shows (D-17). Deep customisation is part of the base product: themes, colours, fonts, icons, keyboard shortcuts, a layout editor and custom CSS (D-55). A person can belong to several workspaces (D-14). Every app works offline (D-59). Desktop and mobile apps have full parity with the web app, plus platform extras (D-54). Notifications reach people in four channels, including in the app (D-43). Agent chats come in three depths people choose (D-60); the first working version uses the built-in cloud agent with the middle chat depth (D-82). Core note features include split panes, the file tree and quick open (D-65). Search runs from one bar (D-74).

**Proposal.** The app shell is the frame every screen sits in. It holds:

- A **top bar** with the workspace switcher, the search bar (D-74), quick capture and the notification inbox (D-43).
- A **left sidebar** with the main tools (home, notes and files, tasks, calendar, views, chats, settings) and the file tree (D-65).
- **Tabs** for open notes, views, chats and settings, plus **split panes** so two things sit side by side (D-65).
- A **right panel** for an agent chat, comments, details or history.
- **Menus, dialogs and a command bar** for actions from the keyboard.
- A **status strip** that shows sync state, offline state and running agent runs.
- A **phone layout** with bottom tabs and full-screen sheets.

## What it is not

- Not one fixed layout. The layout editor and custom CSS are part of it (D-55).
- Not only the home page. The home page sits inside the shell (D-17).
- Not a domain of stored content. The shell shows notes, views, chats and app data; it does not own them (D-13).
- Not desktop only. Web, desktop and mobile share the same shell with platform extras (D-54, D-59).

## How people work in it

### Workflow: Start the day from the workspace home (Proposal)

- **Goal:** see what matters today and get into work in one click.
- **Steps:** open Agent OS and land on the workspace home (D-17); look at today's calendar, recent notes and files, saved views and open agent chats; click a recent note or a saved board; or press the search shortcut and type a name (D-74).
- **What good looks like:** the home shows live content, opens every tool, and a person can change what it shows (D-17).
- **Example:** Maya opens her browser, sees the "Launch" board, a note from yesterday and her open chat with the notes helper, and clicks the chat to continue.

### Workflow: Keep working across panes and tabs (Proposal)

- **Goal:** see a note and its task board at the same time.
- **Steps:** open `Launch plan.md`; split the pane and open the "Launch work" board on the other side (D-65); keep an agent chat in the right panel (D-60, D-82); switch tabs between projects; the layout stays as you left it (D-55).
- **What good looks like:** no lost place when moving between notes, views and chats.
- **Example:** Maya edits the launch note on the left, sees the task card change on the right, and asks the agent in the side panel to update the pricing section.

### Workflow: Catch up on a phone (Proposal)

- **Goal:** do a quick check and a small edit from a phone.
- **Steps:** open the mobile app with the same account and workspace (D-14, D-54); the shell shows a bottom tab bar; read a note, approve an agent request or leave a comment; capture a quick note that lands in `inbox/` (D-72).
- **What good looks like:** the phone shows the same workspace and data, with a layout that fits a small screen (D-54).
- **Example:** Sam gets a push notice for an approval, opens the app, reads the diff and approves it.

### Workflow: Make Agent OS feel like yours (Proposal)

- **Goal:** a workspace that looks and works the way a person likes.
- **Steps:** open Settings → Appearance; pick a theme, colours, fonts and icons (D-55); change keyboard shortcuts; open the layout editor and arrange panels and the home page with views, notes and chats (D-17, D-36, D-55); add custom CSS if wanted (D-55).
- **What good looks like:** changes apply at once and stay after reload.
- **Example:** Maya picks a dark theme, sets a shortcut for quick capture and puts her "Launch work" board on the home page. **Open:** whether settings are per person or per workspace.

### Guide: Find your way around Agent OS (Proposal)

1. Pick the workspace from the workspace switcher at the top (D-14).
2. Use the left sidebar to open home, notes and files, tasks, calendar, views or chats.
3. Open anything from the home page (D-17) or with quick open (D-65).
4. Search from the top bar or press the search shortcut (D-74).
5. Open an agent chat in a side panel or a tab (D-60, D-82).
6. Change the theme, layout or shortcuts in the layout editor (D-55).

### Guide: Change the look and layout of the frame (Proposal)

1. Open Settings → Appearance (D-55).
2. Pick a theme, colours, fonts and icons.
3. Choose what the workspace home shows: today's calendar, recent notes and files, saved views, open agent chats (D-17).
4. Drag items into place with the layout editor and save the layout (D-17, D-36, D-55).
5. Set keyboard shortcuts (D-55).
6. Add custom CSS if wanted (D-55).
7. Change the order or remove an item at any time.

## How agents work in it

- **Proposal:** an agent chat can sit in the right panel, a tab or its own screen, and stays open while a person moves between notes and views (D-60, D-82).
- **Proposal:** the shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests (D-60, D-82). Approvals can also arrive in the notification inbox, by email, by push and on the desktop (D-43).
- **Decided:** every agent run and tool action is recorded in the workspace activity record (D-66).
- **Decided:** plugins can add code and UI pieces to the app (D-80), so the shell can gain new panels, views and commands from plugins.
- **Idea:** agents that can drive the shell through tools, for example open a note, switch a view or start a run from a chat. Whether agents get these tools is **Open** (D-45).
- **Open:** how a plugin's UI pieces sit in the shell, and which permissions they ask for (D-80).
- **Open:** whether an agent can work inside the layout editor through tools (D-45). Agents do not change a person's theme or layout today.

## What is decided

D-14, D-17, D-36, D-43, D-54, D-55, D-59, D-60, D-65, D-74, D-80, D-82. See [Decisions](../Decisions.md).

## What is proposed

- The shell parts: top bar, left sidebar, tabs, split panes, right panel, menus, command bar and status strip.
- The workspace switcher and how a person moves between workspaces (D-14).
- Tabs that stay open after reload, and named layouts that can be switched quickly or reset to the default (D-55).
- Settings → Appearance holds theme, colours, fonts, icons, shortcuts, layout and custom CSS (D-55).
- A command bar that runs app actions, opens items and starts agent chats.
- Phone layout: bottom tabs, sheets and a compact home page.
- Offline indicator and sync state in the status strip (D-59).
- Empty, loading, error, offline and no-permission states for each screen.
- Where the builder may choose freely inside these limits: panel sizes, tab behaviour details, animations and screen structure that follow the Decided items.

## What is research

No research notes yet for this domain. Related old research: [Customisation](../../research/customisation/feature-research.md) and [Views](../../research/views/feature-research.md). They describe other tools and are not choices.

## What is an idea

- Detachable panels and multiple windows.
- Pinned tabs and a "recently closed" list.
- A side-by-side workspace view.
- A fully keyboard-driven mode.
- Shell pieces added by plugins (D-80).
- An agent panel that can be resized, docked or shown full screen.
- A theme gallery and sharing themes.
- Per-workspace default themes for teams.
- A marketplace for themes and layouts.

## Open questions

- The exact layout, controls and navigation model of the shell.
- Whether tabs, panes, layouts and customisation settings are saved per person, per workspace or per device. Where settings live and are stored is **Open** (D-13 names views, chats, sharing rules and accounts as app data; settings are not named yet).
- How split panes and tabs work on a phone.
- How the shell behaves offline and while syncing (D-59).
- What custom CSS may do and how it is kept safe; whether third-party themes are reviewed like official plugins (D-50).
- Which shell tools, shortcuts and customisation options appear in the first working version (Q-72 deferred).
- Whether an agent can work inside the layout editor through tools (D-45).
- How plugins add UI pieces and panels, and how people approve them (D-80).
- Accessibility details: focus order, keyboard use, screen reader labels, contrast and motion (Stage 7).

## Research

None yet.
