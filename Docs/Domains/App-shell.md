# App shell

_This doc describes the App shell domain. Items marked **Proposal**, **Idea** or **Open** are not settled. Includes Customisation. Last mapped: 2026-12-24._

## What it is

### Workspace home is the first screen
The first screen is a workspace home: today's calendar, recent notes and files, saved views and open agent chats. A person opens any tool from there and can change what the home shows (D-17).

### Deep customisation is part of the base product
Themes, colours, fonts, icons, keyboard shortcuts, a layout editor and custom CSS (D-55). Custom CSS belongs to one person, changes how their own app looks, and does not run scripts or reach other people's data. Themes and layouts that people share are plugins and follow the plugin rules and review (D-44, D-50, D-80, D-159).

### One account across workspaces and apps
A person can belong to several workspaces (D-14). Every app works offline (D-59). Desktop and mobile apps have full parity with the web app, plus platform extras (D-54).

### Where settings live
Settings are Agent OS app data (D-155, D-13). Appearance (theme, colours, fonts, icons, custom CSS) and keyboard shortcuts belong to the person across all their workspaces. The home layout, saved layouts and open tabs belong to the person per workspace. Device-level choices (for example a local folder path) belong to the device. A workspace default theme stays an **Idea**.

### Notifications and agent chats
Notifications reach people in four channels, including in the app (D-43). Agent chats come in three depths people choose (D-60); the built-in cloud agent uses the middle chat depth (D-82). An agent chat can sit in the right panel, a tab or its own screen, and stays open while a person moves between notes and views; on a phone it opens as a sheet or full screen. The shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests. (D-162)

### Notes, views, search and shell pieces
Core note features include split panes and the file tree (D-65, D-117). Saved views sit in the shell (D-36). Search runs from one bar (D-74). Plugins can add code and UI pieces to the app (D-80). Agent OS defines shell slots where plugins can place UI pieces: panels, tabs, views, commands and status items. A plugin cannot change the core shell layout or other plugins. Before install, the plugin lists which slots and permissions it uses, and a person approves them. (D-160)

### The app shell frame
The app shell is the frame every screen sits in (D-154). It holds:
- A **top bar** with the workspace switcher, the search bar (D-74), quick capture and the notification inbox (D-43, D-203).
- A **left sidebar** with the main tools (home, notes and files, tasks, calendar, views, chats, settings) and the file tree (D-65).
- **Tabs** for open notes, views, chats and settings, plus **split panes** so two things sit side by side (D-65, D-156).
- A **right panel** for an agent chat, comments, details or history.
- **Menus, dialogs and a command bar** for actions from the keyboard (D-157).
- A **status strip** that shows sync state, offline state and running agent runs (D-158).
- A **phone layout** with bottom tabs and full-screen sheets (D-156).

On web and desktop, tabs stay open after reload unless closed, split panes show two or more open items side by side, and named layouts can be switched quickly or reset to the default. On a phone, a person sees one screen at a time: bottom tabs switch tools, right-panel content opens as a sheet, and there are no split panes. (D-156)

One command bar, opened from the keyboard, holds app actions (for example new note, new event, switch layout, toggle theme, start agent chat) and commands from plugins. Opening items by name and content search stay in the search bar. Each action shows its keyboard shortcut. (D-157, D-74, D-117)

Empty, loading, error, offline and no-permission states exist for each screen. Panel sizes, tab behaviour details, animations and screen structure stay builder freedom inside these limits. (D-154)

### Offline, sync and accessibility
The shell stays fully usable offline from the local copy (home, notes, views, chats where possible). The status strip shows offline state, sync in progress, and pending changes. Conflicted items show a clear marker, and the conflict screen opens from the status strip or the item. Nothing is lost or overwritten while offline. (D-158, D-59, D-52)

Base quality for every screen: full keyboard reach, a clear focus order, screen reader labels, readable contrast, and respect for the system "reduce motion" setting. A fully keyboard-driven mode and compact density modes stay **Idea**. Exact details (for example key bindings) stay **Proposal**. (D-163)

## What it is not

- Not one fixed layout. The layout editor and custom CSS are part of it (D-55, D-154).
- Not only the home page. The home page sits inside the shell (D-17).
- Not a domain of stored content. The shell shows notes, views, chats and app data; it does not own them (D-13).
- Not desktop only. Web, desktop and mobile share the same shell with platform extras (D-54, D-59).
- Not a screen agents control. Agents act on content, not on a person's screen, layout, theme or shortcuts (D-161).

## How people work in it

### Workflows

#### Workflow: Start the day from the workspace home (Proposal)

- **Goal:** see what matters today and get into work in one click.
- **Steps:** open Agent OS and land on the workspace home (D-17); look at today's calendar, recent notes and files, saved views and open agent chats; click a recent note or a saved board; or press the search shortcut and type a name (D-74).
- **What good looks like:** the home shows live content, opens every tool, and a person can change what it shows (D-17).
- **Example:** Maya opens her browser, sees the "Launch" board, a note from yesterday and her open chat with the notes helper, and clicks the chat to continue.

#### Workflow: Keep working across panes and tabs (Proposal)

- **Goal:** see a note and its task board at the same time.
- **Steps:** open `Launch plan.md`; split the pane and open the "Launch work" board on the other side (D-65, D-156); keep an agent chat in the right panel (D-60, D-82, D-162); switch tabs between projects; the layout stays as you left it (D-55, D-156).
- **What good looks like:** no lost place when moving between notes, views and chats.
- **Example:** Maya edits the launch note on the left, sees the task card change on the right, and asks the agent in the side panel to update the pricing section.

#### Workflow: Catch up on a phone (Proposal)

- **Goal:** do a quick check and a small edit from a phone.
- **Steps:** open the mobile app with the same account and workspace (D-14, D-54); the shell shows bottom tabs and opens one screen at a time, with right-panel content in a sheet (D-156); read a note, approve an agent request or leave a comment; capture a quick note that lands in `inbox/` (D-72).
- **What good looks like:** the phone shows the same workspace and data, with a layout that fits a small screen (D-54).
- **Example:** Sam gets a push notice for an approval, opens the app, reads the diff and approves it.

#### Workflow: Make Agent OS feel like yours (Proposal)

- **Goal:** a workspace that looks and works the way a person likes.
- **Steps:** open Settings → Appearance; pick a theme, colours, fonts and icons (D-55, D-159); change keyboard shortcuts (D-55); open the layout editor and arrange panels and the home page with views, notes and chats (D-17, D-36, D-55); add custom CSS if wanted (D-55, D-159). Appearance and shortcuts follow the person across workspaces; the home layout and tabs belong to each workspace (D-155).
- **What good looks like:** changes apply at once and stay after reload.
- **Example:** Maya picks a dark theme, sets a shortcut for quick capture and puts her "Launch work" board on the home page of `Work`. Her `Personal` home keeps its own layout.

### Guides

#### Guide: Find your way around Agent OS (Proposal)

1. Pick the workspace from the workspace switcher at the top (D-14).
2. Use the left sidebar to open home, notes and files, tasks, calendar, views or chats.
3. Open anything from the home page (D-17) or with the search bar (D-74, D-117).
4. Search from the top bar or press the search shortcut; press the command bar shortcut for app actions (D-74, D-157).
5. Open an agent chat in a side panel or a tab (D-60, D-82, D-162).
6. Change the theme, layout or shortcuts in the layout editor (D-55).

#### Guide: Change the look and layout of the frame (Proposal)

1. Open Settings → Appearance (D-55).
2. Pick a theme, colours, fonts and icons.
3. Choose what the workspace home shows: today's calendar, recent notes and files, saved views, open agent chats (D-17).
4. Drag items into place with the layout editor and save the layout (D-17, D-36, D-55).
5. Set keyboard shortcuts (D-55).
6. Add custom CSS if wanted (D-55, D-159).
7. Change the order or remove an item at any time.

## How agents work in it

### Agent chat sits in the shell
An agent chat can sit in the right panel, a tab or its own screen, and stays open while a person moves between notes and views; on a phone it opens as a sheet or full screen. (D-162, D-60, D-82)

### Agent runs show in the shell
The shell shows each run as it happens: the plan, tool actions, file diffs, command output and approval requests (D-160, D-60, D-82). Approvals can also arrive in the notification inbox, by email, by push and on the desktop (D-43).

### Agent runs are recorded and plugins add shell pieces
Every agent run and tool action is recorded in the workspace activity record (D-66). Plugins can add code and UI pieces to the app (D-80, D-160), so the shell can gain new panels, views and commands from plugins.

### Agents and the shell
Agents do not control a person's screen, layout, theme or shortcuts. Agents act on content through their tools (D-45, D-98). A chat answer can include links or an "Open" button a person clicks. Opening items, switching views and changing layouts stay with the person. (D-161)

### Agent shell ideas
- **Idea:** agents that can drive the shell through tools, for example open a note, switch a view or start a run from a chat.

## What is decided

Every decision ID cited in this doc exists in [Decisions](../Decisions.md). Unmarked claims above are settled. Items marked **Proposal**, **Idea** or **Open** are not settled.

## What is proposed

- Exact limits for panes and drag behaviour (D-156).
- Exact accessibility details, for example key bindings (D-163).
- The phone layout screen structure and compact home page details.

## What is research

No research notes for this domain. Related old research: [Customisation](../../research/customisation/feature-research.md) and [Views](../../research/views/feature-research.md). They describe other tools and are not choices.

## What is an idea

- Detachable panels and multiple windows.
- Pinned tabs and a "recently closed" list.
- A side-by-side workspace view.
- A fully keyboard-driven mode and compact density modes (D-163).
- An agent panel that can be resized, docked or shown full screen.
- A theme gallery and sharing themes (D-159).
- Per-workspace default themes for teams.
- Themes and layouts in the sharing library.

## Open questions

- Which shell tools, shortcuts and customisation options are in scope (Q-72).
- Empty, loading, error and no-permission state details are builder freedom (D-154).

## Research

None.
