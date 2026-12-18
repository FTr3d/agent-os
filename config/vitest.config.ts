import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  resolve: {
    alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/helpers/setup.ts"],
    fileParallelism: false,
    /* Several suites boot a real Express server and drive jsdom through it.
       The 5s default expires on cold CI runners, which reads as a logic
       failure; these budgets are for setup-heavy integration files, not a
       licence to hang. */
    testTimeout: 20000,
    hookTimeout: 20000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "domain/workspace/files.ts",
        "domain/core/policy.ts",
        "domain/core/gate.ts",
        "domain/ingest/**/*.ts",
        "src/components/notes/**/*.{ts,tsx}",
      ],
      // NotePreview lived outside the notes coverage glob before the move.
      exclude: ["src/components/notes/NotePreview.tsx"],
      thresholds: {
        statements: 84,
        branches: 74,
        functions: 91,
        lines: 87,
      },
    },
  },
});
