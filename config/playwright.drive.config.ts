import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * Config for `npm run drive` only: same browser projects and the same seeded
 * dev server as the suite, but the flows in `tests/flows` are its whole test set.
 * The main config ignores that directory so an observation flow can never
 * become a gate by accident.
 */
export default defineConfig({
  ...base,
  testDir: "../tests/flows",
  testIgnore: [],
  // Vite's first compile of the app on this box exceeds the 30s default, so an
  // observation run gets room to be slow rather than failing on a cold cache.
  timeout: 120_000,
});
