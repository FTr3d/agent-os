import { afterEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { request as httpRequest, type Server } from "node:http";
import { createApp } from "../../domain/app.js";

let root: string;
let server: Server;
afterEach(async () => {
  await new Promise<void>((r) => server?.close(() => r()));
  if (root)
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
});

async function start(env: Record<string, string>) {
  root = await mkdtemp(join(tmpdir(), "agent-os-auth-"));
  seedReviewedPolicySync(root);
  server = createApp(root, { env }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

test("with a password set, API reads require a signed cookie and login is the only way in", async () => {
  const base = await start({ AGENT_OS_PASSWORD: "correct horse" });
  const status = await fetch(base + "/api/session");
  expect(status.status).toBe(200);
  expect(await status.json()).toMatchObject({
    required: true,
    authenticated: false,
  });
  expect((await fetch(base + "/api/files")).status).toBe(401);

  const wrong = await fetch(base + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "nope" }),
  });
  expect(wrong.status).toBe(401);

  const login = await fetch(base + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "correct horse" }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  expect(cookie).toContain("agent_os_session=");
  const files = await fetch(base + "/api/files", {
    headers: { Cookie: cookie },
  });
  expect(files.status).toBe(200);
  const health = await (await fetch(base + "/api/health")).json();
  expect(health.auth).toBe("password");

  const logout = await fetch(base + "/api/logout", {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: "{}",
  });
  expect(logout.status).toBe(200);
  expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  const after = await fetch(base + "/api/files");
  expect(after.status).toBe(401);
});

test("tailnet access needs an explicit allowed host; origin checks allow same-host only", async () => {
  const base = await start({
    AGENT_OS_PASSWORD: "pw",
    AGENT_OS_ALLOWED_HOSTS: "s25.tailnet:4173",
  });
  const port = (server.address() as { port: number }).port;

  const hostStatus = (host: string) =>
    new Promise<number>((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path: "/api/session",
          headers: { Host: host },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode!);
        },
      );
      req.on("error", reject);
      req.end();
    });
  expect(await hostStatus("evil.example")).toBe(403);
  expect(await hostStatus("s25.tailnet:4173")).toBe(200);

  const evilOrigin = await fetch(base + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://evil.example",
    },
    body: JSON.stringify({ password: "pw" }),
  });
  expect(evilOrigin.status).toBe(403);

  const sameOrigin = await fetch(base + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: base,
    },
    body: JSON.stringify({ password: "pw" }),
  });
  expect(sameOrigin.status).toBe(200);
});
