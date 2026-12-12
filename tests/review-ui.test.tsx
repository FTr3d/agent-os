// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Digest, Proposal } from "../shared/types";
import { createApp } from "../server/app.js";
import { Review } from "../src/components/Review";
import App from "../src/App";

let root: string;
let vault: string;
let server: Server;
let base: string;
let fetchDelay: ((url: string) => Promise<void> | null) | null = null;
const nativeFetch = globalThis.fetch;

async function actionAlert(text: string): Promise<HTMLElement> {
  const title = await screen.findByText(text);
  const alert = title.closest('[role="alert"]');
  if (!(alert instanceof HTMLElement))
    throw new Error(`No alert contains: ${text}`);
  return alert;
}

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

async function startServer(env: Record<string, string>) {
  seedReviewedPolicySync(join(root, "data"));
  server = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env,
    sources: {
      codexHome: join(root, "codex"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  fetchDelay = null;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const wait = fetchDelay?.(String(input));
    if (wait) await wait;
    return nativeFetch(base + input, init);
  });
}

async function stopServer() {
  if (!server) return;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  server = undefined as unknown as Server;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-review-ui-"));
  const home = join(root, "codex");
  vault = join(root, "vault");
  await mkdir(home, { recursive: true });
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  codexFixture(home);

  // This suite exercises the reviewed write path, which is opt-in.
  await startServer({ AGENT_OS_ENABLE_APPROVAL: "1" });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchDelay = null;
  await stopServer();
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

async function dailyNote() {
  return readFile(join(vault, "Daily", "2026-12-07.md"), "utf8");
}

function revisionOf(content: string) {
  return createHash("sha256").update(content).digest("hex");
}

function digest(summary = "Recorded work."): Digest {
  return {
    summary,
    decisions: [],
    actions: [],
    toolCalls: 0,
    tools: [],
    files: [],
    noteRefs: [],
    outcome: "completed",
  };
}

function makeProposal(input: {
  id: string;
  title: string;
  targetPath: string;
  baseRevision: string | null;
  content?: string;
  status?: Proposal["status"];
  createdAt: string;
  principal?: string;
}): Proposal {
  return {
    id: input.id,
    key: `codex:${input.id}:item-1`,
    source: "codex",
    sessionId: `codex:${input.id}`,
    externalSessionId: input.id,
    principal: input.principal ?? "agent:codex:default",
    title: input.title,
    targetPath: input.targetPath,
    baseRevision: input.baseRevision,
    content: input.content ?? "\nA reviewed addition.\n",
    digest: digest(input.title),
    createdAt: input.createdAt,
    status: input.status ?? "pending",
    decidedAt: null,
    appliedRevision: null,
    denial: null,
  };
}

/** Seed proposals before the first read so ordering and identity are explicit. */
async function seedProposals(items: Proposal[]) {
  const state = join(root, "data", "state");
  await mkdir(state, { recursive: true });
  await writeFile(
    join(state, "proposals.json"),
    JSON.stringify(items, null, 2),
  );
}

async function mutateProposal(id: string, patch: Partial<Proposal>) {
  const file = join(root, "data", "state", "proposals.json");
  const items = JSON.parse(await readFile(file, "utf8")) as Proposal[];
  await writeFile(
    file,
    JSON.stringify(
      items.map((proposal) =>
        proposal.id === id ? { ...proposal, ...patch } : proposal,
      ),
      null,
      2,
    ),
  );
}

async function seedNote(path: string, content: string) {
  await mkdir(join(vault, path.split("/").slice(0, -1).join("/")), {
    recursive: true,
  });
  await writeFile(join(vault, path), content);
  return revisionOf(content);
}

async function grantCount() {
  const response = await fetch("/api/grants");
  return ((await response.json()) as unknown[]).length;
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

test("approves exactly one proposal without any persistent grant and advances the queue", async () => {
  const user = userEvent.setup();
  await loadPendingProposal(user);
  expect(await grantCount()).toBe(0);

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
  expect(await grantCount()).toBe(0);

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

test("keeps the agent apply path default-denied while user approval succeeds", async () => {
  const user = userEvent.setup();
  const proposal = await loadPendingProposal(user);
  const before = await dailyNote();

  // The agent-facing apply endpoint still requires a persistent grant.
  const denied = await fetch(`/api/proposals/${proposal.id}/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(denied.status).toBe(403);
  expect(await dailyNote()).toBe(before);
  expect(await grantCount()).toBe(0);

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );

  await screen.findByText("Approved and written");
  expect(await dailyNote()).toContain("read-only adapters");
  expect(await grantCount()).toBe(0);
});

test("blocks approval on a stale revision and requires an explicit reload", async () => {
  const user = userEvent.setup();
  await loadPendingProposal(user);

  // The note changes after the proposal was fetched. Nothing in the UI should
  // auto-apply; the next approval attempt must surface the stale state.
  await writeFile(
    join(vault, "Daily", "2026-12-07.md"),
    "# Today\n\nAn external edit.\n",
  );

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const alert = await actionAlert("Proposal needs a fresh review");
  expect(alert.textContent).toContain("changed since this proposal was created");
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

test("a deferred preflight for A cannot open or submit approval for B", async () => {
  const user = userEvent.setup();
  const aContent = "# A\n";
  const bContent = "# B\n";
  const aRevision = await seedNote("Daily/A.md", aContent);
  const bRevision = await seedNote("Daily/B.md", bContent);
  await seedProposals([
    makeProposal({
      id: "proposal-a",
      title: "Proposal A",
      targetPath: "Daily/A.md",
      baseRevision: aRevision,
      content: "\nA addition.\n",
      createdAt: "2026-12-07T12:00:00.000Z",
    }),
    makeProposal({
      id: "proposal-b",
      title: "Proposal B",
      targetPath: "Daily/B.md",
      baseRevision: bRevision,
      content: "\nB addition.\n",
      createdAt: "2026-12-07T11:00:00.000Z",
    }),
  ]);

  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  fetchDelay = (url) =>
    url.includes("/proposals/proposal-a/review") ? held : null;

  render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Proposal A" });

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  // While A's review is in flight the approval control is blocked, but the
  // queue stays usable so the person can move to B.
  expect(
    (screen.getByRole("button", { name: "Approve proposal" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await user.click(screen.getByRole("button", { name: /Proposal B/ }));
  await screen.findByRole("heading", { name: "Proposal B" });

  release();
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  // A's stale response must not have approved B either.
  expect(await readFile(join(vault, "Daily", "B.md"), "utf8")).toBe(bContent);

  // B's own fresh review still works.
  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );
  await screen.findByText("Approved and written");
  expect(await readFile(join(vault, "Daily", "B.md"), "utf8")).toContain(
    "B addition.",
  );
  expect(await readFile(join(vault, "Daily", "A.md"), "utf8")).toBe(aContent);
});

test("deleting the reviewed target at confirmation conflicts instead of recreating it, and the notice stays bound to A", async () => {
  const user = userEvent.setup();
  const aContent = "# A\n";
  const bContent = "# B\n";
  const aRevision = await seedNote("Daily/A.md", aContent);
  const bRevision = await seedNote("Daily/B.md", bContent);
  await seedProposals([
    makeProposal({
      id: "proposal-a",
      title: "Proposal A",
      targetPath: "Daily/A.md",
      baseRevision: aRevision,
      content: "\nA addition.\n",
      createdAt: "2026-12-07T12:00:00.000Z",
    }),
    makeProposal({
      id: "proposal-b",
      title: "Proposal B",
      targetPath: "Daily/B.md",
      baseRevision: bRevision,
      content: "\nB addition.\n",
      createdAt: "2026-12-07T11:00:00.000Z",
    }),
  ]);

  render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Proposal A" });
  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const dialog = await screen.findByRole("alertdialog");

  // Delete the reviewed existing target after the dialog opened. The confirmed
  // operation was append, so this must be a conflict, never a create.
  await rm(join(vault, "Daily", "A.md"));
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );

  const alert = await actionAlert("Proposal needs a fresh review");
  await expect(readFile(join(vault, "Daily", "A.md"), "utf8")).rejects.toMatchObject(
    { code: "ENOENT" },
  );

  // A's notice does not bleed over B.
  await user.click(screen.getByRole("button", { name: /^All/ }));
  await user.click(screen.getByRole("button", { name: /Proposal B/ }));
  await screen.findByRole("heading", { name: "Proposal B" });
  expect(screen.queryByText("Proposal needs a fresh review")).toBeNull();
});

test("rebasing a conflict switches to the pending queue, keeps the proposal selected and never auto-applies", async () => {
  const user = userEvent.setup();
  const content = "# Today\n\nChanged externally.\n";
  await seedNote("Daily/2026-12-07.md", content);
  await seedProposals([
    makeProposal({
      id: "proposal-conflict",
      title: "Conflict proposal",
      targetPath: "Daily/2026-12-07.md",
      baseRevision: "a".repeat(64),
      content: "\nRebased addition.\n",
      status: "conflict",
      createdAt: "2026-12-07T12:00:00.000Z",
    }),
    makeProposal({
      id: "proposal-other",
      title: "Other conflict",
      targetPath: "Daily/Other.md",
      baseRevision: "b".repeat(64),
      content: "\nOther addition.\n",
      status: "conflict",
      createdAt: "2026-12-07T11:00:00.000Z",
    }),
  ]);

  render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Nothing waiting for review." });
  await user.click(screen.getByRole("button", { name: /^Needs rebase/ }));
  await screen.findByRole("heading", { name: "Conflict proposal" });

  // The rebase action belongs to the asynchronously loaded detail pane.
  const rebase = await screen.findByRole("button", {
    name: "Rebase to current revision",
  });
  await user.click(rebase);
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Rebase to the current revision?")).toBeTruthy();
  await user.click(
    within(dialog).getByRole("button", { name: "Rebase and review again" }),
  );

  await screen.findByText(/Base revision updated/);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /^Pending/ }).getAttribute("aria-pressed"),
    ).toBe("true"),
  );
  expect(
    screen.getByRole("heading", { name: "Conflict proposal" }),
  ).toBeTruthy();
  // Nothing was written by the rebase.
  expect(await readFile(join(vault, "Daily", "2026-12-07.md"), "utf8")).toBe(
    content,
  );

  // A fresh review is available for the rebased proposal.
  const approve = screen.getByRole("button", { name: "Approve proposal" });
  await waitFor(() => expect((approve as HTMLButtonElement).disabled).toBe(false));
  await user.click(approve);
  const confirm = await screen.findByRole("alertdialog");
  expect(within(confirm).getByText("Approve this proposal?")).toBeTruthy();
  await user.click(
    within(confirm).getByRole("button", { name: "Keep reviewing" }),
  );
  expect(await readFile(join(vault, "Daily", "2026-12-07.md"), "utf8")).toBe(
    content,
  );
});

test("a proposal changed between list and review is shown again before any confirmation", async () => {
  const user = userEvent.setup();
  const aRevision = await seedNote("Daily/A.md", "# A\n");
  await seedProposals([
    makeProposal({
      id: "proposal-a",
      title: "Proposal A",
      targetPath: "Daily/A.md",
      baseRevision: aRevision,
      content: "\nOriginal addition.\n",
      createdAt: "2026-12-07T12:00:00.000Z",
    }),
  ]);

  render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Proposal A" });
  expect(screen.getAllByText(/Original addition/).length).toBeGreaterThan(0);

  // The server changes the proposal content before /review returns, but the
  // displayed/list identity still shows the old comparison. The review response
  // is authoritative and must not be approved without a second look.
  await mutateProposal("proposal-a", { content: "\nServer addition.\n" });

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  await screen.findByText(/different version of this proposal/);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getAllByText(/Server addition/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Original addition/)).toBeNull();

  const approve = screen.getByRole("button", { name: "Approve proposal" });
  await waitFor(() => expect((approve as HTMLButtonElement).disabled).toBe(false));
  await user.click(approve);
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText("Approve this proposal?")).toBeTruthy();
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );
  await screen.findByText("Approved and written");
  const note = await readFile(join(vault, "Daily", "A.md"), "utf8");
  expect(note).toContain("Server addition.");
  expect(note).not.toContain("Original addition.");
});

test("phone layout uses queue/detail panes, a labelled back action and keeps queue context", async () => {
  const user = userEvent.setup();
  const aRevision = await seedNote("Daily/A.md", "# A\n");
  await seedNote("Daily/B.md", "# B\n");
  await seedProposals([
    makeProposal({
      id: "proposal-a",
      title: "Proposal A",
      targetPath: "Daily/A.md",
      baseRevision: aRevision,
      createdAt: "2026-12-07T12:00:00.000Z",
    }),
  ]);

  const { container } = render(<Review openNote={vi.fn()} />);
  await screen.findByRole("heading", { name: "Proposal A" });
  const surface = container.querySelector(".review-surface")!;
  expect(surface.getAttribute("data-pane")).toBe("queue");

  // Source utilities live behind a deliberate disclosure in the queue.
  const summary = screen.getByText("Source status and details");
  expect(summary.closest("details")?.open).toBe(false);

  await user.click(screen.getByRole("button", { name: /Proposal A/ }));
  expect(surface.getAttribute("data-pane")).toBe("detail");

  const back = screen.getByRole("button", { name: "Proposals" });
  await user.click(back);
  expect(surface.getAttribute("data-pane")).toBe("queue");
  expect(
    screen
      .getByRole("button", { name: /Proposal A/ })
      .getAttribute("aria-current"),
  ).toBe("true");
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /Proposal A/ }),
    ),
  );

  // Filters survive the pane switch.
  await user.click(screen.getByRole("button", { name: /^All/ }));
  await user.click(screen.getByRole("button", { name: /Proposal A/ }));
  await user.click(screen.getByRole("button", { name: "Proposals" }));
  expect(
    screen.getByRole("button", { name: /^All/ }).getAttribute("aria-pressed"),
  ).toBe("true");
});

test("shows the deliberate release refusal as an explicit approval-unavailable state", async () => {
  await stopServer();
  await startServer({});
  const user = userEvent.setup();
  await loadPendingProposal(user);
  const before = await dailyNote();

  await user.click(screen.getByRole("button", { name: "Approve proposal" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Approve and write" }),
  );

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Approval unavailable in this release");
  expect(alert.textContent).toContain("disabled in this release");
  // Not a generic transport error and never a success state.
  expect(screen.queryByText("Approved and written")).toBeNull();
  expect(await dailyNote()).toBe(before);

  // The surface stops offering a decision it knows this release will refuse.
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Approval unavailable" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true),
  );
});

describe("Review URL state through the shared shell", () => {
  async function seedReviewable() {
    const revision = await seedNote("Daily/A.md", "# A\n");
    await seedProposals([
      makeProposal({
        id: "proposal-a",
        title: "Proposal A",
        targetPath: "Daily/A.md",
        baseRevision: revision,
        createdAt: "2026-12-07T12:00:00.000Z",
      }),
    ]);
  }

  function params() {
    return new URLSearchParams(window.location.search);
  }

  test("opens a deep-linked proposal with its status and source filters", async () => {
    await seedReviewable();
    window.history.replaceState(
      {},
      "",
      "/?surface=Review&entityId=proposal-a&filter=pending&source=codex",
    );

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Proposal A" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /^Pending/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect((screen.getByLabelText("Source") as HTMLSelectElement).value).toBe(
      "codex",
    );
    expect(params().get("entityId")).toBe("proposal-a");
    expect(params().get("filter")).toBe("pending");
    expect(params().get("source")).toBe("codex");
  });

  test("publishes selection and filters, then restores them after Back", async () => {
    await seedReviewable();
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?surface=Review");
    render(<App />);

    await user.click(await screen.findByRole("button", { name: /Proposal A/ }));
    await waitFor(() => expect(params().get("entityId")).toBe("proposal-a"));

    await user.click(screen.getByRole("button", { name: /^All/ }));
    await waitFor(() => expect(params().get("filter")).toBe("all"));
    expect(params().get("entityId")).toBe("proposal-a");

    await user.click(screen.getByRole("button", { name: "Notes" }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Notes" })
          .getAttribute("aria-current"),
      ).toBe("page"),
    );

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(
      await screen.findByRole("heading", { name: "Proposal A" }),
    ).toBeTruthy();
    expect(params().get("surface")).toBe("Review");
    expect(params().get("entityId")).toBe("proposal-a");
    expect(params().get("filter")).toBe("all");
    expect(
      screen
        .getByRole("button", { name: /^All/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  test("a deep link to a proposal that no longer exists fails to the queue", async () => {
    await seedReviewable();
    window.history.replaceState(
      {},
      "",
      "/?surface=Review&entityId=proposal-gone&filter=pending",
    );

    render(<App />);

    expect(
      await screen.findByRole("button", { name: /Proposal A/ }),
    ).toBeTruthy();
    const surface = document.querySelector(".review-surface")!;
    await waitFor(() =>
      expect(surface.getAttribute("data-pane")).toBe("queue"),
    );
    await waitFor(() => expect(params().get("entityId")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/no longer available/i)).toBeNull();
    expect(params().get("filter")).toBe("pending");
  });
});
