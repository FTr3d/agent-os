// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DatabaseSync } from "node:sqlite";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import App from "../src/App";

let root: string, server: Server;
const nativeFetch = globalThis.fetch;

function codexFixture(home: string) {
  const state = new DatabaseSync(join(home, "state_5.sqlite"));
  state.exec(`create table threads(
    id text primary key, title text, model text, cwd text, git_branch text,
    tokens_used integer, archived integer, updated_at_ms integer,
    created_at text, first_user_message text
  )`);
  state
    .prepare("insert into threads values(?,?,?,?,?,?,?,?,?,?)")
    .run(
      "t1",
      "Patch the importer",
      "gpt-5",
      "/home/x",
      "main",
      42,
      0,
      Date.parse("2026-12-07T10:00:00.000Z"),
      "2026-12-07T10:00:00.000Z",
      "Fix the importer",
    );
  state.close();
  const history = new DatabaseSync(join(home, "thread_history_1.sqlite"));
  history.exec(`create table thread_turns(
    id text primary key, thread_id text, status text, error_json text,
    started_at text, completed_at text, duration_ms integer
  )`);
  history.exec(`create table thread_items(
    id text, thread_id text, turn_id text, item_type text, item_json text, created_at text
  )`);
  history
    .prepare("insert into thread_turns values(?,?,?,?,?,?,?)")
    .run("turn-1", "t1", "completed", null, "2026-12-07T10:00:00.000Z", "2026-12-07T10:00:00.000Z", 1000);
  const insert = history.prepare("insert into thread_items values(?,?,?,?,?,?)");
  insert.run(
    "i1",
    "t1",
    "turn-1",
    "user_message",
    JSON.stringify({ role: "user", text: "Fix the importer" }),
    "2026-12-07T10:00:00.000Z",
  );
  insert.run(
    "i2",
    "t1",
    "turn-1",
    "assistant_message",
    JSON.stringify({
      role: "assistant",
      text: "Decision: read-only adapters.\n- [ ] Run the probe",
    }),
    "2026-12-07T10:00:00.000Z",
  );
  history.close();
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-review-ui-"));
  const home = join(root, "codex");
  const vault = join(root, "vault");
  await mkdir(home, { recursive: true });
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  codexFixture(home);
  server = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: {},
    sources: { codexHome: home, hermesHome: join(root, "missing"), cloud: null },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(base + input, init),
  );
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(root, { recursive: true, force: true });
});

test("Review starts empty, syncs a real read-only source, asks for permission, then applies through the gate", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Review" }));

  await screen.findByRole("heading", { name: "Nothing to review yet." });
  await user.click(
    screen.getAllByRole("button", { name: "Sync sources" })[0],
  );
  await screen.findByRole("heading", { name: "Patch the importer" });

  // The agent may propose but has no write grant yet.
  await screen.findByText(/This agent can propose but not write here/);
  const grant = await screen.findByRole("button", {
    name: "Grant append + write",
  });
  await user.click(grant);
  await screen.findByText(/Granted append \+ write/);

  const apply = await screen.findByRole("button", { name: "Apply to note" });
  await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
  await user.click(apply);
  await screen.findByText(/Appended to Daily\/2026-12-07\.md/);
  expect(
    await screen.findByRole("button", { name: "Open in Notes ↗" }),
  ).toBeTruthy();

  const content = await readFile(
    join(root, "vault", "Daily", "2026-12-07.md"),
    "utf8",
  );
  expect(content).toContain("# Today");
  expect(content).toContain("read-only adapters");
  expect(content).toContain("session:codex:t1");
});

test("Review shows source states and keeps permission denial visible", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Review" }));
  await user.click(screen.getAllByRole("button", { name: "Sync sources" })[0]);
  await screen.findByRole("heading", { name: "Patch the importer" });
  expect(screen.getAllByText("Hermes cloud").length).toBeGreaterThan(0);
  expect(screen.getAllByText("unconfigured").length).toBeGreaterThan(0);
  // Apply is still possible to attempt; a denial names the missing grant.
  await user.click(screen.getByRole("button", { name: "Apply to note" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("No grant covers");
  expect(screen.getByRole("button", { name: /Grant append \+ write to/ })).toBeTruthy();
  expect(screen.getByText(/Needs permission/)).toBeTruthy();
});
