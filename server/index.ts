import { resolve } from "node:path";
import { createApp } from "./app.js";
const root = resolve(process.env.AGENT_OS_DATA_DIR ?? "data");
const host = process.env.AGENT_OS_HOST ?? "127.0.0.1";
const port = Number(process.env.AGENT_OS_PORT ?? 3001);
if (process.env.NODE_ENV === "production" && !process.env.AGENT_OS_PASSWORD)
  throw new Error(
    "Refusing to serve a network app without authentication: set AGENT_OS_PASSWORD.",
  );
createApp(root, {
  workspaceRoot: process.env.AGENT_OS_WORKSPACE
    ? resolve(process.env.AGENT_OS_WORKSPACE)
    : undefined,
}).listen(port, host, () =>
  console.log(
    `Agent OS ${host}:${port} — ${process.env.AGENT_OS_PASSWORD ? "single-user auth" : "loopback dev, NO auth"}, data: ${root}`,
  ),
);
