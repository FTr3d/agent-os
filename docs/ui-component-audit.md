# UI component audit — Animate UI → shadcn → custom

Date: 2026-12-11. Branch `app-shell`. Purpose: every interactive element in the app is checked against the Animate UI registry first, then shadcn, and only what neither supplies stays hand-written. The registry is now declared in `components.json`:

```json
"registries": { "@animate-ui": "https://animate-ui.com/r/{name}.json" }
```

## What each registry actually offers (measured, not assumed)

- **Animate UI** (`@animate-ui`) — 789 items, almost all of them **icon wrappers** (`icons-lucide-*`, `icons-hugeicons-*`), **backgrounds** (`backgrounds-*`), **buttons** (`buttons-flip|liquid|github-stars|theme-toggler`) and **page transitions** (`components-page-transition*`). It ships **no** dropdown-menu, tooltip, popover, context-menu, sheet, command or separator item: registry searches for those return zero or only unrelated matches. Its Radix **primitives** arrive through the npm package `@animate-ui/react/primitives/radix-ui`, which is already what `dialog`, `tabs`, `select`, `checkbox` and `progress` import.
- **shadcn** (`@shadcn`) — supplies every missing primitive: `dropdown-menu`, `context-menu`, `popover`, `tooltip`, `sheet`, `separator`, `scroll-area`, `command`, `switch`, `alert`, `alert-dialog`, `skeleton`, `avatar`, `sonner`, `collapsible`.

## Decision table

| Element in the app | Where it is today | Replacement | Why |
|---|---|---|---|
| Modal dialogs (permissions, recovery, repositories, confirm) | `ui/dialog.tsx` (Animate UI primitive) + 3 custom compositions | **Keep.** Compose with `DropdownMenu`/`AlertDialog` parts where behaviour is missing | Already on the Animate UI primitive |
| ⋯ note menu, per-folder `+` menu, chat row actions, empty-page chooser | ⋯ menu and folder `+` now on `ui/dropdown-menu.tsx` (shadcn, phase 1): the ⋯ is a bottom Sheet under 760px; the rail Create menu stays `.rail-menu`; chat row actions still custom; the empty tab state's chooser (`tabs/NewPageChooser.tsx`, task 5 of the tab plan) is a shadcn dropdown-menu trigger inside the blank page | **shadcn `dropdown-menu`** | Real keyboard nav, typeahead, collision-aware placement, focus return — all currently hand-rolled and none of it complete; the chooser gets Escape-without-choosing and arrow-key reach for free |
| Right-click / long-press rows | custom `onContextMenu` handler + `SplitMenu` | **shadcn `context-menu`** | Same reason; also gives the phone long-press for free |
| Tooltips (icon buttons: strip, rail icons, dock) | `title=` attributes | **shadcn `tooltip`** | `title` is invisible to keyboard users and slow (1s) on touch |
| Per-folder `+` menu, hover previews | folder `+` on `dropdown-menu` now (chosen over `popover`: its rows are `menuitem`s, so menu semantics fit better); hover previews stay custom — they need editor-aware positioning | **shadcn `dropdown-menu`** for menus, `popover` for hover previews | Placement + dismissal + keyboard semantics |
| Mobile bottom sheet (`⋯` under 760px) | `ui/sheet.tsx` (shadcn `sheet`, `side="bottom"`, phase 1). Drag-to-dismiss did NOT come with it (Radix dialog, no gesture); Escape/outside-click, focus trap and scroll lock did — geometry preserved via `.note-actions-sheet` | **shadcn `sheet`** (`side="bottom"`) | Focus trap, scroll lock, dismissal semantics; revisit drag-to-dismiss if the sheet pattern spreads |
| Command palette | custom `CommandPalette.tsx` | **shadcn `command`** inside the existing dialog | Fuzzy ranking, groups, keyboard model — ours re-implements all three |
| Surface transition (fade between surfaces) | custom `ui/surface-transition.tsx` | **Animate UI `components-page-transition`** — evaluate first | It targets router transitions (Next/TanStack/React Router); our surfaces are components, not routes. Spike before adopting |
| Theme toggle | `WorkspaceMenu` text row | **Animate UI `buttons-theme-toggler`** | The one Animate UI component that is a straight upgrade: icon morphs through sun → moon → system |
| Alerts / notices (`.notice`, `role="alert"` blocks) | bespoke divs | **shadcn `alert`** | Consistent severity styling; 7 sites |
| Empty states, counts, separators | text + borders | **shadcn `separator`** where it is a real divider | Cosmetic; batch with the above |
| Toasts (none yet) | — | **shadcn `sonner`** when the first toast appears | Not needed today |
| Icons | `lucide-react` | **Keep** | Animate UI's icon items wrap Lucide/Hugeicons into animated components; the win is motion on interaction, worth adopting per-icon only where a hover animation earns it (strip, dock), not wholesale |
| Rail tabs, note rows, file rows, menu items, composer controls | raw `<button>` with bespoke CSS | **Keep raw** | Each is a row with a layout the primitives do not express; wrapping them in `Button` adds markup and a class battle for zero behaviour. Style them, do not componentise them |
| Text inputs, search fields, textareas | `ui/input`, `ui/textarea` (shadcn) | Keep | Already shadcn |
| Checkbox | Animate UI primitive | Reuse | Calendar filters, event and deadline editors, and first due date use the shared Checkbox for keyboard and checked state |
| Select | Animate UI primitive | Reuse | Event calendar, type, repeat pattern and weekday position share the registry Select |
| Tabs, progress | Animate UI primitives | Keep | Already Animate UI |
| Note-type picker (`type:` row in the properties inspector and the pinned stack) | native `<select className="props-value">` over the shared `NOTE_TYPES` list | **Keep raw** | Five fixed options inside a 12px property row: the registry `Select` adds a portal, a popper and a focus trap for no behaviour the native control does not already give (keyboard, screen reader, typeahead). The row is the product's own geometry — same rule as the row buttons below |
| Pin / Rename / Delete on a property row | raw `<button>` inside `.props-row-actions` | **Keep raw** | Row-level controls carrying the row's geometry; the standing exception in this table |

## Order of work

1. **Behavioural primitives** (highest value, tests cover them): `dropdown-menu`, `context-menu`, `tooltip`, `popover`, `sheet`, `command`, `alert`.
2. **Animate UI adoptions**: `buttons-theme-toggler` in the utilities menu; page-transition spike for surfaces.
3. **Cosmetic**: separators, empty-state consolidation, icon motion on strip/dock.
4. **Not adopted**: wholesale icon replacement, componentising row-level buttons, `sonner` before there is a toast.

## Deliberately unchanged

Row-level buttons (tabs, file rows, menu items), the note editor chrome, the chat thread and composer internals, `surface-transition` until the Animate UI spike says otherwise, and every `.css` file's bespoke layout rules. These are not "unstyled" — they are the product's own layout, and a primitive wrapper would fight them.
