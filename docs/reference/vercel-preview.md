# Browser-only Vercel preview

This deploys the **same React codebase**, with an explicitly selected browser sample-data adapter. It does **not** deploy Express, mount X, connect Hermes, call a model, or provide hosted authentication. The local filesystem app is unchanged by default.

## Exact Vercel settings

For the connected `FTr3d/agent-os` repository (the starter is the repository root):

- Root Directory: repository root (`.`), not `src` or an extra `starter` subdirectory.
- Framework Preset: **Vite**.
- Install Command: `npm ci`.
- Build Command: `VITE_DATA_MODE=demo npx vite build --config config/vite.config.ts`.
- Output Directory: `dist`.
- Node.js: **24.x** or newer supported by Vercel and the package engine.
- No secrets, backend start command, serverless API functions, or filesystem volume.

The committed `vercel.json` supplies framework/install/build/output settings. Remove stale dashboard overrides or align them exactly. `VITE_DATA_MODE=demo` is a **public compile-time flag**, not a secret; every `VITE_` value is client-visible. Do not enter credentials. The command sets the flag explicitly so local development does not accidentally switch to samples. There is deliberately no `.env` default and no automatic demo fallback on HTTP failure.

A GitHub push to a connected branch should trigger Vercel according to its configured Git integration. No deployment is initiated by this documentation or by the adapter. Check the deployment commit and build logs after a reviewed push. The supplied `https://agent-os-three-lake.vercel.app/` may be a **production alias**, not a branch-specific Preview URL; its hostname alone does not establish the environment. Both can serve this clearly labeled, disconnected demo. This does not make the real backend production-ready.

## Verify

```sh
npm test
npm run build                       # type-checks and builds normal local app + API
VITE_DATA_MODE=demo npx vite build --config config/vite.config.ts   # exact static preview artifact
npx vite preview --host 127.0.0.1   # local review only; no API needed
```

At the deployed URL, verify the amber **DEMO · browser storage · disconnected** badge and sample-only banner. Today shows a sample task and sample note count. Open X, edit/save/reload a sample, create/rename/trash/restore a note, and create/move a task on Kanban. Work must say simulation; running it never invokes an agent. The browser should issue **no `/api` requests**. `/api/health` is intentionally absent on this static deployment: a 404 there is not the demo's health check. Missing/non-JSON HTTP responses in normal local mode now explain the missing API rather than exposing a JSON parser error.

## Persistence and recovery boundary

Samples seed only when `localStorage["agent-os-demo-v1"]` is absent. Notes, folders, trash and tasks are stored together in a versioned, validated document. The adapter reloads current stored state for every operation and checks optimistic note/task revisions, including stale simulation requests. It never fetches or writes files. Sequential stale writes (including another tab's saved edit) are rejected. localStorage is not a cross-tab transaction database; simultaneous independent tabs can race. Use one tab for edits.

Changes persist only for this browser profile and **origin**, not across devices, browsers or Vercel preview hostnames. Private browsing, storage eviction, site-data clearing or quota limits can lose/prevent persistence. There is no backup, export UI, encryption or sync. Do not use this for real/private data. A browser's built-in developer tools can inspect or modify it; this is not an authorization boundary.

Malformed/incompatible data is **not overwritten or silently reset**. The app reports an actionable error and preserves the value. To recover, first copy/export the value from browser developer tools → Application/Storage → Local Storage. Only after keeping anything needed, remove the `agent-os-demo-v1` key and reload to reseed disposable samples. A quota or blocked-storage failure reports that the edit was not saved; unsaved editor content remains. Theme persistence is best-effort and does not crash the app when site storage is blocked.

The local Express production-mode refusal and loopback request guards remain intact. Do not deploy that unauthenticated backend or point this preview at real X.
