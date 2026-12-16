import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Policy } from "../../domain/core/policy.js";
import { WriteGate } from "../../domain/core/gate.js";
import { Proposals } from "../../domain/agents/proposals.js";
import { Store } from "../../domain/core/store.js";
import type { Proposal, Workspace } from "../../shared/types.js";

/**
 * Proposals filed by a tool (or any caller holding the text it would write).
 * The proposal is a whole-note replacement bound to a revision — applying it
 * must replace, never append, and must refuse a target that moved.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const PRINCIPAL = "agent:hermes-local:writer";

let root: string;
let vault: string;
let store: Store;
let policy: Policy;
let proposals: Proposals;

beforeEach(async () => {
  root = await mkdtemp(join(SCRATCH, "agent-os-proposal-file-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Inbox"), { recursive: true });
  await writeFile(join(vault, "Inbox", "note.md"), "# Note\n\nOriginal.\n");
  store = new Store(root, { workspaceRoot: vault });
  await store.init();
  policy = new Policy(store, "x-canonical");
  const workspace: Workspace = {
    id: "x-canonical",
    name: "Fixture",
    root: vault,
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
  };
  proposals = new Proposals(
    store,
    policy,
    new WriteGate(store, policy, undefined, workspace.id),
    workspace,
  );
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const fileIt = () =>
  proposals.file({
    principal: PRINCIPAL,
    sessionId: "chat-1",
    targetPath: "Inbox/note.md",
    content: "# Note\n\nReviewed edition.\n",
    source: "hermes-local",
  });

describe("file", () => {
  test("binds the proposal to the target's revision and its operation is replace", async () => {
    const current = await store.read("Inbox/note.md");
    const { proposal, created } = await fileIt();
    expect(created).toBe(true);
    expect(proposal.baseRevision).toBe(current.revision);
    expect(proposal.operation).toBe("replace");
    expect(proposal.status).toBe("pending");
    expect(proposal.principal).toBe(PRINCIPAL);
    expect(proposal.content).toBe("# Note\n\nReviewed edition.\n");
    expect(await readFile(join(vault, "Inbox", "note.md"), "utf8")).toBe(
      "# Note\n\nOriginal.\n",
    );
  });

  test("an identical re-file returns the sitting proposal instead of queueing a twin", async () => {
    const first = await fileIt();
    const second = await fileIt();
    expect(second.created).toBe(false);
    expect(second.proposal.id).toBe(first.proposal.id);
    expect(await store.json<Proposal[]>("proposals", [])).toHaveLength(1);
  });

  test("empty content is refused: a proposal always names the text it would write", async () => {
    await expect(
      proposals.file({
        principal: PRINCIPAL,
        sessionId: "chat-1",
        targetPath: "Inbox/note.md",
        content: "   \n",
        source: "hermes-local",
      }),
    ).rejects.toMatchObject({ status: 400, code: "proposal-empty" });
    expect(await store.json<Proposal[]>("proposals", [])).toEqual([]);
  });
});

describe("apply", () => {
  test("a replace proposal replaces the note rather than appending to it", async () => {
    await policy.create({
      principal: PRINCIPAL,
      scope: {
        workspaceId: "x-canonical",
        globs: ["Inbox/**"],
        notePaths: [],
        sessionId: null,
        taskId: null,
      },
      verbs: ["write", "append"],
    });
    const { proposal } = await fileIt();
    const result = await proposals.apply(proposal.id);
    expect(result.outcome).toBe("applied");
    expect(await readFile(join(vault, "Inbox", "note.md"), "utf8")).toBe(
      "# Note\n\nReviewed edition.\n",
    );
    const saved = await store.json<Proposal[]>("proposals", []);
    expect(saved[0].status).toBe("applied");
  });

  test("without a grant the apply is denied and the proposal records it", async () => {
    const { proposal } = await fileIt();
    const result = await proposals.apply(proposal.id);
    expect(result.outcome).toBe("denied");
    expect(result.detail).toContain("No grant");
    const saved = await store.json<Proposal[]>("proposals", []);
    expect(saved[0].status).toBe("pending");
    expect(saved[0].denial).toContain("No grant");
    expect(await readFile(join(vault, "Inbox", "note.md"), "utf8")).toBe(
      "# Note\n\nOriginal.\n",
    );
  });
});
