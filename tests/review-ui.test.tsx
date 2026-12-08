// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DatabaseSync } from "node:sqlite";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Proposal } from "../shared/types";
import { createApp } from "../server/app.js";
import { Review } from "../src/components/Review";

let root: string;
let server: Server;
let base: string;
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
    .run(
      "turn-1",
      "t1",
      "completed",
      null,
      "2026-12-07T10:00:00.000Z",
      "2026-12-07T10:00:00.000Z",
      1000,
    );
  const insert = history.prepare(
    "insert into thread_items values(?,?,?,?,?,?)",
  );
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
    sources: {
      codexHome: home,
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(base + input, init),
  );
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

async function loadPendingProposal(user: ReturnType<typeof userEvent.setup>) {
  render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Nothing waiting for review." });
  await user.click(
    screen.getAllByRole("button", { name: "Sync sources" })[0],
  );
  const heading = await screen.findByRole("heading", {
    name: "Patch the importer",
  });
  expect(heading).toBeTruthy();
  return pendingProposal();
}

async function pendingProposal(): Promise<Proposal> {
  const response = await fetch("/api/proposals?status=pending");
  const proposals = (await response.json()) as Proposal[];
  expect(proposals.length).toBeGreaterThan(0);
  return proposals[0];
}

async function grantAppend(proposal: Proposal) {
  const response = await fetch("/api/grants", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      principal: proposal.principal,
      scope: {
        workspaceId: "x-canonical",
        globs: ["Daily/**"],
        notePaths: [],
        sessionId: null,
        taskId: null,
      },
      verbs: ["append", "write"],
      note: "Review UI test grant.",
    }),
  });
  expect(response.ok).toBe(true);
}

async function dailyNote() {
  return readFile(join(root, "vault", "Daily", "2026-12-07.md"), "utf8");
}

test("renders the pending proposal with its current note and exact proposed addition", async () => {
  const user = userEvent.setup();
  await loadPendingProposal(user);

  expect(screen.getByText("What will change")).toBeTruthy();
  expect(screen.getAllByText(/Daily\/2026-12-07\.md/).length).toBeGreaterThan(
    0,
  );
  expect(screen.getAllByText("Current note").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Proposed addition").length).toBeGreaterThan(0);
  expect(screen.getAllByText(/read-only adapters/).length).toBeGreaterThan(0);
  expect(screen.getByText("# Today")).toBeTruthy();
  expect(screen.getByText("One proposal, one decision.")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Approve proposal" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Reject proposal" }),
  ).toBeTruthy();
  expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
});

test("approves exactly one proposal after an accessible confirmation and advances the queue", async () => {
  const user = userEvent.setup();
  const proposal = await loadPendingProposal(user);
  await grantAppend(proposal);

  const approve = screen.getByRole("button", { name: "Approve proposal" });
  await waitFor(() => expect((approve as HTMLButtonElement).disabled).toBe(false));
  await user.click(approve);

  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Approve this proposal?")).toBeTruthy();
  expect(within(dialog).getByText(/does not grant broader access/)).toBeTruthy();
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );

  await screen.findByText("Approved and written");
  const content = await dailyNote();
  expect(content).toContain("# Today");
  expect(content).toContain("read-only adapters");
  expect(content).toContain("session:codex:t1");

  // Access to the decided result is retained after the queue advances.
  await user.click(screen.getByRole("button", { name: "View result" }));
  expect(
    await screen.findByRole("heading", { name: "Patch the importer" }),
  ).toBeTruthy();
  expect(screen.getAllByText("Applied").length).toBeGreaterThan(0);
  expect(
    screen.getByRole("button", { name: "Open in Notes" }),
  ).toBeTruthy();
});

test("rejects a proposal without writing and keeps the result in the record", async () => {
  const user = userEvent.setup();
  await loadPendingProposal(user);
  const before = await dailyNote();

  await user.click(screen.getByRole("button", { name: "Reject proposal" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Reject this proposal?")).toBeTruthy();
  await user.click(
    within(dialog).getByRole("button", { name: "Reject and keep record" }),
  );

  await screen.findByText("Proposal rejected");
  expect(await dailyNote()).toBe(before);

  await user.click(screen.getByRole("button", { name: "View result" }));
  expect(
    await screen.findByRole("heading", { name: "Patch the importer" }),
  ).toBeTruthy();
  expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
});

test("shows a policy refusal from the real gate and writes nothing", async () => {
  const user = userEvent.setup();
  await loadPendingProposal(user);
  const before = await dailyNote();

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Policy refused this write");
  expect(alert.textContent).toContain("No grant covers");
  expect(await dailyNote()).toBe(before);

  const proposals = (await (
    await fetch("/api/proposals?status=pending")
  ).json()) as Proposal[];
  expect(proposals[0].status).toBe("pending");
  expect(proposals[0].denial).toContain("No grant covers");
});

test("blocks approval on a stale revision and requires an explicit reload", async () => {
  const user = userEvent.setup();
  const proposal = await loadPendingProposal(user);
  await grantAppend(proposal);

  // The note changes after the proposal was fetched. Nothing in the UI should
  // auto-apply; the next approval attempt must surface the stale state.
  await writeFile(
    join(root, "vault", "Daily", "2026-12-07.md"),
    "# Today\n\nAn external edit.\n",
  );

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("This proposal is stale");
  expect(alert.textContent).toContain("changed after this proposal was created");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(
    (screen.getByRole("button", { name: "Approve proposal" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);

  const content = await dailyNote();
  expect(content).toContain("An external edit.");
  expect(content).not.toContain("read-only adapters");

  await user.click(screen.getByRole("button", { name: "Reload proposal" }));
  await screen.findByText(/still out of date|Proposal reloaded/);
  expect(await dailyNote()).not.toContain("read-only adapters");
});
