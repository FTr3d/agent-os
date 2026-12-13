import { defineConfig, devices } from "@playwright/test";
import process from "node:process";

export default defineConfig({
  testDir: "./e2e",
  // `e2e/flows` are observation flows for `npm run drive`, not gates. They take
  // screenshots for a human or agent to look at and never decide whether work
  // may land; keeping them out of the suite is what makes that true.
  testIgnore: ["**/flows/**"],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1400, height: 900 },
      },
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    // The parity gate made real at the editor: this suite types into the note
    // editor, waits for `saved`, and reads the bytes back — and it runs with
    // agent tools unregistered. If a person's flow needed the agent, nothing
    // in e2e could pass.
    command:
      "npx tsx e2e/seed.ts && AGENT_OS_DISABLE_AGENT_TOOLS=1 AGENT_OS_PASSWORD= AGENT_OS_DATA_DIR=.playwright-data npm run dev",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
