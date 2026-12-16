// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentPolicy, Proposal, ProposalReview } from "../../shared/types";

/**
 * The Approvals panel: the proposal must show its exact Markdown and a line
 * diff BEFORE it can be applied, approve carries the reviewed token, and a
 * widening rule cannot be filed without the explicit-grant switch. The api is
 * mocked at the seam so the assertions are about the panel's own contract.
 */

const h = vi.hoisted(() => ({
  policy: {
    workspaceId: "x-canonical",
    defaultTier: "propose" as const,
    rules: [],
  } as AgentPolicy,
  proposals: [] as Proposal[],
  setTier: vi.fn(),
  createRule: vi.fn(),
  revokeRule: vi.fn(),
  review: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  rebase: vi.fn(),
}));

vi.mock("../../src/client/api", () => ({
  isDemo: false,
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
      public code?: string,
    ) {
      super(message);
      this.name = "ApiError";
    }
  },
  api: {
    agentPolicy: async () => h.policy,
    setAgentDefaultTier: (tier: string) => h.setTier(tier),
    createTierRule: (input: unknown) => h.createRule(input),
    revokeTierRule: (rule: unknown) => h.revokeRule(rule),
    proposals: async () => h.proposals,
    reviewProposal: (id: string) => h.review(id),
    approveProposal: (id: string, token: string) => h.approve(id, token),
    rejectProposal: (proposal: Proposal) => h.reject(proposal),
    rebaseProposal: (proposal: Proposal) => h.rebase(proposal),
  },
}));

import { ProposalsPanel } from "../../src/components/settings/Proposals";

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "proposal-1",
  key: "tool:agent:hermes-local:writer:Projects/alpha.md",
  source: "hermes-local",
  sessionId: "chat-1",
  externalSessionId: "",
  principal: "agent:hermes-local:writer",
  title: "Edit Projects/alpha.md",
  targetPath: "Projects/alpha.md",
  baseRevision: "r-old",
  content: "# Alpha\n\nA reviewed replacement.\n",
  operation: "replace",
  digest: {
    summary: "",
    decisions: [],
    actions: [],
    toolCalls: 0,
    tools: [],
    files: [],
    noteRefs: [],
    outcome: "completed",
  },
  createdAt: "2026-12-13T00:00:00.000Z",
  status: "pending",
  decidedAt: null,
  appliedRevision: null,
  denial: null,
  ...over,
});

const reviewOf = (p: Proposal): ProposalReview => ({
  proposal: p,
  current: {
    path: "Projects/alpha.md",
    content: "# Alpha\n\nFirst draft.\n",
    revision: "r-old",
  },
  reviewToken: "token-1",
  expiresAt: "2026-12-13T00:05:00.000Z",
});

/** Radix selects need focus+Enter and a synthetic animationend in jsdom. */
async function chooseSelect(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
) {
  const trigger = screen.getByRole("combobox", { name: label });
  await waitFor(() =>
    expect((trigger as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(trigger);
  const item = await screen.findByRole("option", { name: option });
  item.focus();
  await user.keyboard("{Enter}");
  const content = document.querySelector('[data-slot="select-content"]');
  if (content) {
    const event = new Event("animationend", { bubbles: true });
    Object.defineProperty(event, "animationName", { value: "" });
    content.dispatchEvent(event);
    await waitFor(() => expect(content.isConnected).toBe(false));
  }
}

beforeEach(() => {
  h.policy = { workspaceId: "x-canonical", defaultTier: "propose", rules: [] };
  h.proposals = [proposal()];
  h.setTier.mockReset();
  h.createRule.mockReset();
  h.revokeRule.mockReset();
  h.review.mockReset();
  h.approve.mockReset();
  h.reject.mockReset();
  h.rebase.mockReset();
  h.review.mockImplementation(async (id: string) =>
    reviewOf(h.proposals.find((p) => p.id === id)!),
  );
  h.approve.mockResolvedValue({
    proposal: proposal({ status: "applied" }),
    outcome: "applied",
    detail: "Wrote Projects/alpha.md.",
  });
  h.reject.mockResolvedValue(proposal({ status: "rejected" }));
  h.rebase.mockResolvedValue(proposal({ baseRevision: "r-new" }));
  h.setTier.mockImplementation(async (tier: string) => ({
    ...h.policy,
    defaultTier: tier,
  }));
  h.createRule.mockImplementation(
    async (input: { tier: string; grant?: boolean }) => ({
      id: "rule-1",
      principal: null,
      scope: { workspaceId: "x-canonical", globs: ["Daily/**"], notePaths: [] },
      tier: input.tier,
      grant: input.grant === true,
      createdAt: "2026-12-13T00:00:00.000Z",
      note: "",
      revokedAt: null,
    }),
  );
  h.revokeRule.mockImplementation(async (rule: { id: string }) => ({
    ...rule,
    revokedAt: "2026-12-13T00:01:00.000Z",
  }));
});

afterEach(cleanup);

describe("proposal review", () => {
  it("shows the exact proposed Markdown and a diff before apply, then approves with the reviewed token", async () => {
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    const row = (await screen.findByText("Projects/alpha.md")).closest("li")!;
    expect(within(row).getByText(/agent:hermes-local:writer/)).toBeTruthy();

    // Nothing about the content is shown before the person asks to compare it.
    expect(screen.queryByLabelText("Exact proposed Markdown")).toBeNull();
    const approve = within(row).getByRole("button", { name: "Approve" });
    expect((approve as HTMLButtonElement).disabled).toBe(true);

    await user.click(within(row).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(h.review).toHaveBeenCalledWith("proposal-1"));

    // The diff is the real line comparison: the replaced paragraph shows as
    // one removal and one addition against the note as it is now.
    expect(await within(row).findByText(/\+1 added · −1 removed/)).toBeTruthy();
    expect(row.textContent).toContain("−First draft.");
    expect(row.textContent).toContain("+A reviewed replacement.");
    const exact = within(row).getByLabelText("Exact proposed Markdown");
    expect(exact.textContent).toBe("# Alpha\n\nA reviewed replacement.\n");

    await user.click(within(row).getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(h.approve).toHaveBeenCalledWith("proposal-1", "token-1"),
    );
  });

  it("rejects and rebases through the existing routes", async () => {
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    const row = (await screen.findByText("Projects/alpha.md")).closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(h.reject).toHaveBeenCalled());
    expect((h.reject.mock.calls[0][0] as Proposal).id).toBe("proposal-1");

    cleanup();
    h.proposals = [proposal({ status: "conflict" })];
    render(<ProposalsPanel onClose={() => {}} />);
    const conflicted = (await screen.findByText("Projects/alpha.md")).closest(
      "li",
    )!;
    expect(within(conflicted).getByText(/Conflict/)).toBeTruthy();
    await user.click(
      within(conflicted).getByRole("button", { name: "Rebase" }),
    );
    await waitFor(() => expect(h.rebase).toHaveBeenCalled());
  });

  it("a proposal with no actions still explains its status", async () => {
    h.proposals = [proposal({ status: "applied" })];
    render(<ProposalsPanel onClose={() => {}} />);
    const row = (await screen.findByText("Projects/alpha.md")).closest("li")!;
    expect(within(row).getByText(/applied/)).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "Approve" })).toBeNull();
  });
});

describe("tiers", () => {
  it("saves the workspace default", async () => {
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    const select = await screen.findByRole("combobox", {
      name: "Workspace default agent write tier",
    });
    expect(select.textContent).toContain("Propose");
    await chooseSelect(user, "Workspace default agent write tier", "Read-only");
    await user.click(screen.getByRole("button", { name: "Save default" }));
    await waitFor(() => expect(h.setTier).toHaveBeenCalledWith("read-only"));
  });

  it("a widening rule needs the explicit-grant switch before it can be filed", async () => {
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    await screen.findByText("Scope rules");
    await user.type(screen.getByLabelText("Globs"), "Daily/**");
    await chooseSelect(user, "Rule tier", "Auto");

    // propose → auto is a widening: the box appears and Add rule is blocked.
    const widen = await screen.findByRole("checkbox", {
      name: "Record this widening as an explicit grant",
    });
    const add = screen.getByRole("button", { name: "Add rule" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "LABEL" &&
          /widens the propose default/.test(element.textContent ?? ""),
      ),
    ).toBeTruthy();

    await user.click(widen);
    expect((add as HTMLButtonElement).disabled).toBe(false);
    await user.click(add);
    await waitFor(() => expect(h.createRule).toHaveBeenCalled());
    const input = h.createRule.mock.calls[0][0] as {
      tier: string;
      grant?: boolean;
      scope: { globs: string[] };
    };
    expect(input.tier).toBe("auto");
    expect(input.grant).toBe(true);
    expect(input.scope.globs).toEqual(["Daily/**"]);
  });

  it("a tightening rule is filed without the switch", async () => {
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    await screen.findByText("Scope rules");
    await user.type(screen.getByLabelText("Note paths"), "Inbox/scratch.md");
    // read-only is the form's default and tightens propose.
    expect(
      screen.queryByRole("checkbox", {
        name: "Record this widening as an explicit grant",
      }),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add rule" }));
    await waitFor(() => expect(h.createRule).toHaveBeenCalled());
    expect(
      (h.createRule.mock.calls[0][0] as { grant?: boolean }).grant,
    ).toBeUndefined();
  });

  it("warns when a specific rule would re-widen what a broader rule tightened", async () => {
    // default auto, then a read-only glob: a specific auto rule for one note
    // outranks that glob, so it widens the tier that already governs the
    // path even though it does not exceed the workspace default.
    h.policy = {
      workspaceId: "x-canonical",
      defaultTier: "auto",
      rules: [
        {
          id: "tight",
          principal: null,
          scope: { workspaceId: "x-canonical", globs: ["**"], notePaths: [] },
          tier: "read-only",
          grant: false,
          createdAt: "2026-12-13T00:00:00.000Z",
          note: "",
          revokedAt: null,
        },
      ],
    };
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    await screen.findByText("Scope rules");
    await user.type(screen.getByLabelText("Note paths"), "Inbox/secret.md");
    await chooseSelect(user, "Rule tier", "Auto");

    const widen = await screen.findByRole("checkbox", {
      name: "Record this widening as an explicit grant",
    });
    const add = screen.getByRole("button", { name: "Add rule" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "LABEL" &&
          /read-only/.test(element.textContent ?? "") &&
          /Inbox\/secret\.md/.test(element.textContent ?? ""),
      ),
    ).toBeTruthy();

    await user.click(widen);
    expect((add as HTMLButtonElement).disabled).toBe(false);
    await user.click(add);
    await waitFor(() => expect(h.createRule).toHaveBeenCalled());
    expect((h.createRule.mock.calls[0][0] as { grant?: boolean }).grant).toBe(
      true,
    );
  });

  it("shows a filed widening grant as such and can revoke it", async () => {
    h.policy = {
      workspaceId: "x-canonical",
      defaultTier: "propose",
      rules: [
        {
          id: "rule-grant",
          principal: "agent:hermes-local:writer",
          scope: {
            workspaceId: "x-canonical",
            globs: ["Daily/**"],
            notePaths: [],
          },
          tier: "auto",
          grant: true,
          createdAt: "2026-12-13T00:00:00.000Z",
          note: "",
          revokedAt: null,
        },
      ],
    };
    const user = userEvent.setup();
    render(<ProposalsPanel onClose={() => {}} />);
    expect(await screen.findByText("explicit widening grant")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(h.revokeRule).toHaveBeenCalled());
  });
});
