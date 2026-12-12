import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
    testTimeout: 15000,
    hookTimeout: 15000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "server/files.ts",
        "server/policy.ts",
        "server/gate.ts",
        "server/ingest/**/*.ts",
        "src/components/notes/**/*.{ts,tsx}",
      ],
      thresholds: {
        statements: 84,
        branches: 74,
        functions: 91,
        lines: 87,
      },
    },
  },
});
