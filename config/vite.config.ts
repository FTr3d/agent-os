import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));

export default defineConfig({
  root: src,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": src },
  },
  build: {
    outDir: fileURLToPath(new URL("../dist", import.meta.url)),
    emptyOutDir: true,
  },
  // Regex so `/api.ts` is served as a module, not proxied as an API path.
  // `/oauth/openai/*` is same-origin by construction (the backend derives the
  // redirect URI from the origin the client is served on), so it proxies too.
  server: {
    proxy: {
      "^/api/": "http://127.0.0.1:3001",
      "^/oauth/openai/": "http://127.0.0.1:3001",
    },
  },
});
