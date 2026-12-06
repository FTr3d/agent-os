import { resolve } from "node:path";
import { createApp } from "./app.js";
if (process.env.NODE_ENV === "production")
  throw new Error(
    "Not production ready: add authentication, HTTPS and deployment hardening before hosting.",
  );
const root = resolve(process.env.AGENT_OS_DATA_DIR ?? "data");
createApp(root).listen(3001, "127.0.0.1", () =>
  console.log(`Agent OS API http://127.0.0.1:3001 — local only, data: ${root}`),
);
