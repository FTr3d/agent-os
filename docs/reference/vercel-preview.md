# Vercel preview

Vercel builds the React website only. The website requests data from `/api`,
and this deployment provides no Express backend. The page can load and still
report that the API is unavailable. Use the [local setup](../README.md#run-it-locally)
to run the website and API together.

The browser demo was retired. Setting `VITE_DATA_MODE=demo` has no effect.
The sample data adapter in `src/client/demo.ts` is used only by tests.

## Deployment settings

Use the repository root and the settings in [vercel.json](../../vercel.json).
Remove any dashboard overrides that conflict with them.

- Framework preset: Vite
- Install command: `npm ci`
- Build command: `npx vite build --config config/vite.config.ts`
- Output directory: `dist`
- Node.js: 24.x or newer supported by Vercel and the package engine

Keep credentials out of the preview. Values exposed through `VITE_` variables
can be read by anyone who downloads the client.

## Check a deployment

Check the commit and environment in the Vercel dashboard. A production alias
can point to a different commit than a branch preview. Confirm the build
completed and the browser loaded the page assets. A successful static build
does not verify workspace access or saving.

GitHub Actions runs the automated tests. Check the commit’s `verify` result
using the [verification guide](../guides/verification.md).
