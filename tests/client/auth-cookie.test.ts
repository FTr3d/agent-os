import { afterEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";
import { createApp } from "../../domain/app.js";
import type { Server } from "node:http";

const PASSWORD = "correct horse";
const SECRET = "test-secret";

let root: string | null = null;
let server: Server | null = null;

async function start(env: Record<string, string> = {}, reuseRoot = false) {
  if (!reuseRoot || !root) {
    root = await mkdtemp(
      join(process.env.TMPDIR ?? tmpdir(), "agent-os-auth-cookie-"),
    );
    seedReviewedPolicySync(root);
  }
  server = createApp(root!, {
    env: { AGENT_OS_PASSWORD: PASSWORD, AGENT_OS_SECRET: SECRET, ...env },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  return `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
}

async function stop() {
  if (!server) return;
  await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
}

async function login(
  base: string,
  extraHeaders: Record<string, string> = {},
): Promise<string> {
  const response = await fetch(base + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify({ password: PASSWORD }),
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!;
}

function getFiles(base: string, cookie: string): Promise<Response> {
  return fetch(base + "/api/files", {
    headers: { Cookie: cookie.split(";")[0] },
  });
}

afterEach(async () => {
  await stop();
  if (root) {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
    root = null;
  }
});

test("rejects tampered, expired and malformed session cookies", async () => {
  const base = await start();
  const cookie = (await login(base)).split(";")[0];
  expect((await getFiles(base, cookie)).status).toBe(200);

  const tampered = cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A");
  expect((await getFiles(base, tampered)).status).toBe(401);

  const payload = "v1.1";
  const signature = createHmac("sha256", SECRET)
    .update(payload)
    .digest("base64url");
  expect(
    (await getFiles(base, `agent_os_session=${payload}.${signature}`)).status,
  ).toBe(401);

  for (const malformed of [
    "agent_os_session=v1.9999999999",
    "agent_os_session=v2.9999999999.signature",
    "agent_os_session=not-a-token",
    "agent_os_session=",
  ]) {
    expect((await getFiles(base, malformed)).status).toBe(401);
  }
});

test("rotating AGENT_OS_SECRET invalidates existing session cookies", async () => {
  const base = await start();
  const cookie = (await login(base)).split(";")[0];
  await stop();

  const rotated = await start({ AGENT_OS_SECRET: "rotated-secret" }, true);
  expect((await getFiles(rotated, cookie)).status).toBe(401);
  const fresh = (await login(rotated)).split(";")[0];
  expect((await getFiles(rotated, fresh)).status).toBe(200);
});

test("sets Secure on the session cookie only for HTTPS requests", async () => {
  const base = await start();
  const httpsCookie = await login(base, { "X-Forwarded-Proto": "https" });
  expect(httpsCookie).toMatch(/;\s*Secure/i);
  const httpCookie = await login(base);
  expect(httpCookie).not.toMatch(/;\s*Secure/i);
});
