import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { fail, ok } from "../lib/report.mjs";

const GUARD = /Refusing to serve a network app without authentication/;
const PROD_TIMEOUT_MS = Number(process.env.POLICY_PROD_TIMEOUT_MS ?? 8000);

export function checkProd() {
  const entry = "dist-server/server/index.js";
  if (!existsSync(entry)) {
    return fail(
      "prod: dist-server/server/index.js missing — run npm run build first",
    );
  }
  const env = { ...process.env, NODE_ENV: "production", AGENT_OS_PORT: "0" };
  delete env.AGENT_OS_PASSWORD;
  env.AGENT_OS_DATA_DIR = mkdtempSync(join(tmpdir(), "policy-prod-"));

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [entry], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const tail = () =>
      output.trim().split("\n").slice(-3).join(" | ") || "(no output)";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(
        `prod: the process did not exit within ${PROD_TIMEOUT_MS}ms instead of refusing: ${tail()}`,
      );
      resolve();
    }, PROD_TIMEOUT_MS);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal) {
        fail(`prod: died on ${signal} instead of refusing: ${tail()}`);
      } else if (code === 0) {
        fail("prod: production start with no password exited 0");
      } else if (!GUARD.test(output)) {
        fail(`prod: exited ${code} without the auth message: ${tail()}`);
      } else {
        ok("prod: production start without AGENT_OS_PASSWORD refused");
      }
      resolve();
    });
  });
}
