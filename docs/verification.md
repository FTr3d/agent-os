# Observed verification

## Projects tab (2026-12-06, branch `feat/projects-tab` in `/opt/data/agent-os/starter`)

- `npm ci`: 234 packages, 0 vulnerabilities (same optional esbuild postinstall notices as the starter).
- `npm test`: **5 files, 29 tests passed**. Covers the project HTTP contract (create → update → stale 409 → restart persistence), validation and archive-before-delete, add-task/add-note linking, demo rules and v1→v3 migration, the React workspace lifecycle (quick-add task, brief, Ready, Start, complete with outcome, outcome-gated project completion, archive + undo, note link + open in X), search/status filters, plus the existing note/task suites.
- `npm run build`: TypeScript frontend + server checks and Vite build passed; CSS 24.51 kB, JS 262.96 kB (80.21 kB gzip). Demo build (`VITE_DATA_MODE=demo`): 272.05 kB JS (82.73 kB gzip).
- Playwright against the real dev server (scratch data dir): Projects list/detail workspace, task rows, notes, create form, light theme and 390px mobile rendered with **no page errors** and no horizontal overflow. Screenshots: `/opt/data/agent-os/projects-screens/v2-*.png`.
- Demo artifact check: three sample projects, sample task states, `Stale · 21d without change` on the old project, zero `/api` calls, no page errors (`v2-demo*.png`).
- Earlier run flagged `document.scrollWidth 422 > 390` from the fifth nav item. Hiding nav symbols and tightening mobile nav items removed the overflow; re-checked after the workspace rebuild.

## Earlier starter run (2026-12-06, `/opt/data/agent-os/starter`)

- `npm ci`: installed 234 packages; audit 0 vulnerabilities. npm emitted transitive `whatwg-encoding` deprecation and blocked optional esbuild postinstall scripts, but test/build binaries ran successfully.
- `npm test`: **2 test files passed, 9 tests passed**. Repeated consecutively: both runs green (2.19 s and 1.96 s).
- `npm run build`: TypeScript frontend/server checks and compiled API succeeded; Vite **36 modules transformed**, built in **1.50 s**. Assets: CSS 16.97 kB, JS 245.12 kB (75.98 kB gzip).
- `npm audit`: **found 0 vulnerabilities**.
- `npm run seed`: explicit disposable fixture created successfully. A second run refused the nonempty directory (expected exit 1).
- `npm run dev` smoke: UI HTTP **200** at 127.0.0.1:5173; API health **200**, `{"status":"ok","mode":"local-only","hermes":"disconnected"}`; listing returned Projects folder and two Markdown files; task count **2**. Processes then stopped. A Vite transform interruption was printed during process-group shutdown, not a build failure.
- Compiled API with `NODE_ENV=production`: refused startup with the expected authentication/HTTPS/hardening warning (exit 1).

Browser screenshot/visual checks are not claimed; parent review owns browser testing. React interaction tests use jsdom and real loopback HTTP, not a downloaded browser. Runtime `data/`, `dist/`, `dist-server/`, node_modules are ignored and left locally for review; no real/private data was used.

## Blocker

The requested `AGENTS.md` write was rejected by the environment's protected-instruction-file policy. It was not retried or bypassed. All other requested repository artifacts were created. README includes contributor guidance and explicitly records the omission. No Git commit/push/deployment was performed.
