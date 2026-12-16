import { resolve } from "node:path";
import { createApp } from "./app.js";
import type { History } from "./workspace/history.js";
import type { CloneJobs } from "./repositories/clone-jobs.js";
const root = resolve(process.env.AGENT_OS_DATA_DIR ?? "data");
const host = process.env.AGENT_OS_HOST ?? "127.0.0.1";
const port = Number(process.env.AGENT_OS_PORT ?? 3001);
if (process.env.NODE_ENV === "production" && !process.env.AGENT_OS_PASSWORD)
  throw new Error(
    "Refusing to serve a network app without authentication: set AGENT_OS_PASSWORD.",
  );
const app = createApp(root, {
  workspaceRoot: process.env.AGENT_OS_WORKSPACE
    ? resolve(process.env.AGENT_OS_WORKSPACE)
    : undefined,
  historyStore: process.env.AGENT_OS_HISTORY_DIR
    ? resolve(process.env.AGENT_OS_HISTORY_DIR)
    : undefined,
});
// Observation is app-bound: timers live in this process and are stopped on
// shutdown. There is no separate durable daemon. Start it only after initial
// store/history ownership and recovery-journal resolution, so observation
// cannot capture a half-resolved restore as a competing checkpoint.
const history = app.locals.history as History | undefined;
const cloneJobs = app.locals.cloneJobs as CloneJobs | undefined;
const ready = app.locals.ready as Promise<unknown> | undefined;
void ready
  ?.then(() => history?.start())
  .catch((error) => {
    console.error("Agent OS startup failed:", error);
  });
const server = app.listen(port, host, () =>
  console.log(
    `Agent OS ${host}:${port} — ${process.env.AGENT_OS_PASSWORD ? "single-user auth" : "loopback dev, NO auth"}, data: ${root}`,
  ),
);
const shutdown = () => {
  void Promise.allSettled([
    cloneJobs?.stop() ?? Promise.resolve(),
    history?.stop() ?? Promise.resolve(),
  ]).finally(() => server.close(() => process.exit(0)));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
