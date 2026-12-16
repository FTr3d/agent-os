import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AgentPolicy,
  ApprovalTier,
  Proposal,
  ProposalReview,
  TierRule,
} from "../../../shared/types";
import { APPROVAL_TIERS } from "../../../shared/types";
import { api, ApiError, type TierRuleInput } from "../../client/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { lineDiff } from "../../lib/line-diff";
import { registerShellUtility } from "../../app/navigation";
import { widenVerdict } from "../../../shared/policy/tiers";
import "./proposals.css";

/**
 * Approvals: the agent-write tiers and the proposals waiting under them.
 *
 * The tier half is the hand path for agent write authority — a workspace
 * default, per-agent and per-scope rules, and the explicit "record as a
 * widening grant" switch that Q11 requires. The queue half is the review
 * surface: the exact proposed Markdown and a line diff against the note as it
 * is now, then Approve (single-use, revision-bound), Reject or Rebase. Nothing
 * here writes a note; applying is the server's revision-checked write.
 */

const TIER_LABEL: Record<ApprovalTier, string> = {
  "read-only": "Read-only",
  propose: "Propose",
  auto: "Auto",
};

const TIER_HELP: Record<ApprovalTier, string> = {
  "read-only": "The agent reads; every write is refused by name.",
  propose: "The agent files a proposal; a person approves each write.",
  auto: "The agent writes through the same revision-checked save a person uses.",
};

const isTier = (value: string): value is ApprovalTier =>
  (APPROVAL_TIERS as string[]).includes(value);

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong.";
}

function scopeLabel(rule: TierRule): string {
  if (rule.scope.notePaths.length) return rule.scope.notePaths.join(", ");
  if (rule.scope.globs.length) return rule.scope.globs.join(", ");
  return "whole workspace";
}

function statusLabel(proposal: Proposal): string {
  if (proposal.status === "conflict")
    return "Conflict — the note changed after this was drafted";
  return proposal.status;
}

function DiffBlock({ review }: { review: ProposalReview }) {
  const before = review.current?.content ?? "";
  const diff = useMemo(
    () => lineDiff(before, review.proposal.content),
    [before, review.proposal.content],
  );
  return (
    <div className="proposal-diff">
      <p className="proposal-diff-summary">
        {diff.truncated
          ? "This note is too large for a line diff; the exact proposed Markdown is below."
          : `+${diff.added} added · −${diff.removed} removed · against revision ${
              review.proposal.baseRevision ?? "a new note"
            }`}
      </p>
      {!diff.truncated && (
        <pre
          className="proposal-diff-lines"
          tabIndex={0}
          aria-label={`Proposed changes to ${review.proposal.targetPath}`}
        >
          {diff.lines.map((line, index) => (
            <span
              key={`${line.kind}:${index}:${line.text}`}
              className={`proposal-diff-line proposal-diff-line--${line.kind}`}
            >
              {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
              {line.text || " "}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      <details className="proposal-exact">
        <summary>Exact proposed Markdown</summary>
        <pre tabIndex={0} aria-label="Exact proposed Markdown">
          {review.proposal.content}
        </pre>
      </details>
    </div>
  );
}

export function ProposalsPanel({ onClose }: { onClose: () => void }) {
  const [policy, setPolicy] = useState<AgentPolicy | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftTier, setDraftTier] = useState<ApprovalTier>("propose");
  const [rulePrincipal, setRulePrincipal] = useState("");
  const [ruleGlobs, setRuleGlobs] = useState("");
  const [ruleNotePaths, setRuleNotePaths] = useState("");
  const [ruleTier, setRuleTier] = useState<ApprovalTier>("read-only");
  const [ruleWiden, setRuleWiden] = useState(false);
  const [reviewed, setReviewed] = useState<ProposalReview | null>(null);
  const [reviewedFor, setReviewedFor] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{
    id: string;
    message: string;
  } | null>(null);

  const load = useCallback(async () => {
    const [nextPolicy, nextProposals] = await Promise.all([
      api.agentPolicy(),
      api.proposals(),
    ]);
    setPolicy(nextPolicy);
    setDraftTier(nextPolicy.defaultTier);
    setProposals(nextProposals);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [nextPolicy, nextProposals] = await Promise.all([
          api.agentPolicy(),
          api.proposals(),
        ]);
        if (!live) return;
        setPolicy(nextPolicy);
        setDraftTier(nextPolicy.defaultTier);
        setProposals(nextProposals);
        setError("");
      } catch (reason) {
        if (live) setError(messageOf(reason));
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const activeRules = useMemo(
    () => (policy?.rules ?? []).filter((rule) => !rule.revokedAt),
    [policy],
  );
  /**
   * The widening judgement is the server's, not a second opinion: the form
   * previews exactly the rule it is about to file, so a specific rule that
   * re-widens what a broader rule tightened is warned about here even when it
   * does not exceed the workspace default.
   */
  const widen = useMemo(() => {
    const globs = ruleGlobs
      .split(",")
      .map((glob) => glob.trim())
      .filter(Boolean);
    const notePaths = ruleNotePaths
      .split(",")
      .map((path) => path.trim())
      .filter(Boolean);
    const principal = rulePrincipal.trim() || null;
    if (!policy || (!principal && !globs.length && !notePaths.length))
      return { widens: false, baseline: null as ApprovalTier | null, at: null };
    const verdict = widenVerdict(policy, {
      principal,
      scope: { globs, notePaths },
      tier: ruleTier,
    });
    return {
      widens: verdict.widens,
      baseline: verdict.baseline,
      at: verdict.at,
    };
  }, [policy, rulePrincipal, ruleGlobs, ruleNotePaths, ruleTier]);
  const widens = widen.widens;
  const widenCopy =
    widen.baseline === null
      ? ""
      : widen.baseline === policy?.defaultTier
        ? `This widens the ${widen.baseline} default at ${widen.at ?? "this scope"}.`
        : `This widens the ${widen.baseline} that governs ${widen.at ?? "this scope"}.`;
  const queue = useMemo(
    () =>
      [...proposals].sort((left, right) => {
        const rank = (proposal: Proposal) =>
          proposal.status === "pending"
            ? 0
            : proposal.status === "conflict"
              ? 1
              : 2;
        return (
          rank(left) - rank(right) ||
          right.createdAt.localeCompare(left.createdAt)
        );
      }),
    [proposals],
  );

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await action());
      await load();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  const saveTier = () =>
    run(async () => {
      await api.setAgentDefaultTier(draftTier);
      return `Workspace default is now ${TIER_LABEL[draftTier].toLowerCase()}.`;
    });

  const addRule = () =>
    run(async () => {
      const input: TierRuleInput = {
        principal: rulePrincipal.trim() || null,
        scope: {
          workspaceId: policy?.workspaceId ?? "",
          globs: ruleGlobs
            .split(",")
            .map((glob) => glob.trim())
            .filter(Boolean),
          notePaths: ruleNotePaths
            .split(",")
            .map((path) => path.trim())
            .filter(Boolean),
        },
        tier: ruleTier,
        ...(widens && ruleWiden ? { grant: true } : {}),
      };
      const rule = await api.createTierRule(input);
      setRulePrincipal("");
      setRuleGlobs("");
      setRuleNotePaths("");
      setRuleWiden(false);
      return rule.grant
        ? `Filed ${TIER_LABEL[rule.tier].toLowerCase()} on ${scopeLabel(rule)} as an explicit widening grant; the audit log now carries who, where and when.`
        : `Filed ${TIER_LABEL[rule.tier].toLowerCase()} on ${scopeLabel(rule)}.`;
    });

  const revokeRule = (rule: TierRule) =>
    run(async () => {
      await api.revokeTierRule(rule);
      return `Revoked the rule on ${scopeLabel(rule)}.`;
    });

  async function review(proposal: Proposal) {
    setBusy(true);
    setError("");
    setNotice("");
    setRowError(null);
    try {
      const fresh = await api.reviewProposal(proposal.id);
      setReviewed(fresh);
      setReviewedFor(proposal.id);
    } catch (reason) {
      setReviewed(null);
      setReviewedFor(null);
      setRowError({ id: proposal.id, message: messageOf(reason) });
    } finally {
      setBusy(false);
    }
  }

  const approve = (proposal: Proposal) =>
    run(async () => {
      if (!reviewed || reviewedFor !== proposal.id)
        throw new Error(
          "Review the proposal first; applying needs the reviewed revision.",
        );
      const result = await api.approveProposal(
        proposal.id,
        reviewed.reviewToken,
      );
      setReviewed(null);
      setReviewedFor(null);
      return result.detail;
    });

  const reject = (proposal: Proposal) =>
    run(async () => {
      await api.rejectProposal(proposal);
      setReviewed(null);
      setReviewedFor(null);
      return `Rejected the proposal for ${proposal.targetPath}.`;
    });

  const rebase = (proposal: Proposal) =>
    run(async () => {
      await api.rebaseProposal(proposal);
      setReviewed(null);
      setReviewedFor(null);
      return `Rebased ${proposal.targetPath} onto its current revision; review it again.`;
    });

  return (
    <div className="proposals-panel">
      <p className="proposals-intro">
        An agent's write meets one of three tiers. The workspace default is{" "}
        <strong>propose</strong>; rules may narrow it per agent or per folder
        freely, and may widen it only as an explicit grant that is recorded with
        its principal, scope and timestamp.
      </p>

      {error && (
        <p className="proposals-alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="proposals-notice" role="status">
          {notice}
        </p>
      )}

      <section
        className="proposals-section"
        aria-labelledby="proposals-default"
      >
        <h3 id="proposals-default">Workspace default</h3>
        <div className="proposals-inline">
          <Select
            value={draftTier}
            onValueChange={(value) => {
              if (isTier(value)) setDraftTier(value);
            }}
          >
            <SelectTrigger aria-label="Workspace default agent write tier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {APPROVAL_TIERS.map((tier) => (
                <SelectItem key={tier} value={tier}>
                  {TIER_LABEL[tier]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={() => void saveTier()}
            disabled={busy || !policy || draftTier === policy.defaultTier}
          >
            Save default
          </Button>
        </div>
        <p className="proposals-hint">{TIER_HELP[draftTier]}</p>
      </section>

      <section className="proposals-section" aria-labelledby="proposals-rules">
        <h3 id="proposals-rules">Scope rules</h3>
        {activeRules.length === 0 ? (
          <p className="proposals-hint">
            No rules. Every agent follows the workspace default.
          </p>
        ) : (
          <ul className="proposals-rules">
            {activeRules.map((rule) => (
              <li key={rule.id} className="proposals-rule">
                <span className="proposals-rule-tier">
                  {TIER_LABEL[rule.tier]}
                </span>
                <span className="proposals-rule-scope">
                  {rule.principal ?? "every agent"} · {scopeLabel(rule)}
                </span>
                {rule.grant && (
                  <span className="proposals-grant">
                    explicit widening grant
                  </span>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void revokeRule(rule)}
                  disabled={busy}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="proposals-rule-form">
          <div className="proposals-field">
            <Label htmlFor="rule-principal">Agent (optional)</Label>
            <Input
              id="rule-principal"
              value={rulePrincipal}
              onChange={(event) => setRulePrincipal(event.target.value)}
              placeholder="agent:hermes-local:researcher"
            />
          </div>
          <div className="proposals-field">
            <Label htmlFor="rule-globs">Globs</Label>
            <Input
              id="rule-globs"
              value={ruleGlobs}
              onChange={(event) => setRuleGlobs(event.target.value)}
              placeholder="Daily/**,  Projects/**"
            />
          </div>
          <div className="proposals-field">
            <Label htmlFor="rule-paths">Note paths</Label>
            <Input
              id="rule-paths"
              value={ruleNotePaths}
              onChange={(event) => setRuleNotePaths(event.target.value)}
              placeholder="Inbox/scratch.md"
            />
          </div>
          <div className="proposals-field">
            <Label htmlFor="rule-tier">Tier</Label>
            <Select
              value={ruleTier}
              onValueChange={(value) => {
                if (isTier(value)) setRuleTier(value);
              }}
            >
              <SelectTrigger id="rule-tier" aria-label="Rule tier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {APPROVAL_TIERS.map((tier) => (
                  <SelectItem key={tier} value={tier}>
                    {TIER_LABEL[tier]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {widens && (
            <div className="proposals-widen">
              <Checkbox
                id="rule-widen"
                checked={ruleWiden}
                onCheckedChange={(checked) => setRuleWiden(checked === true)}
                aria-label="Record this widening as an explicit grant"
              />
              <Label htmlFor="rule-widen">
                {widenCopy} Record it as an explicit grant (logged with
                principal, scope and timestamp).
              </Label>
            </div>
          )}
          <Button
            type="button"
            onClick={() => void addRule()}
            disabled={busy || (widens && !ruleWiden)}
          >
            Add rule
          </Button>
        </div>
      </section>

      <section className="proposals-section" aria-labelledby="proposals-queue">
        <h3 id="proposals-queue">Proposals</h3>
        {queue.length === 0 ? (
          <p className="proposals-hint">Nothing is waiting for review.</p>
        ) : (
          <ul className="proposals-queue">
            {queue.map((proposal) => (
              <li key={proposal.id} className="proposal">
                <div className="proposal-head">
                  <strong>{proposal.targetPath}</strong>
                  <span className="proposal-meta">
                    {proposal.principal} · {proposal.source} ·{" "}
                    {statusLabel(proposal)}
                  </span>
                </div>
                {proposal.denial && (
                  <p className="proposal-copy">{proposal.denial}</p>
                )}
                {rowError?.id === proposal.id && (
                  <p className="proposals-alert" role="alert">
                    {rowError.message}
                  </p>
                )}
                <div className="proposal-actions">
                  {(proposal.status === "pending" ||
                    proposal.status === "conflict") && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void review(proposal)}
                      disabled={busy}
                    >
                      Review
                    </Button>
                  )}
                  {proposal.status === "conflict" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void rebase(proposal)}
                      disabled={busy}
                    >
                      Rebase
                    </Button>
                  )}
                  {proposal.status === "pending" && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void approve(proposal)}
                        disabled={busy || reviewedFor !== proposal.id}
                      >
                        Approve
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void reject(proposal)}
                        disabled={busy}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                </div>
                {reviewedFor === proposal.id && reviewed && (
                  <DiffBlock review={reviewed} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="proposals-actions">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

/**
 * Explicit host integration. Importing this module does not register anything;
 * the App calls this once the shell is ready, so the utility appears in the
 * workspace menu beside Permissions and disappears on unmount.
 */
export function registerProposalsUtility(): () => void {
  return registerShellUtility({
    id: "approvals",
    label: "Approvals",
    description:
      "Agent write tiers, scope rules, and the proposals waiting for review.",
    status: "available",
    render: (close) => <ProposalsPanel onClose={close} />,
  });
}

export default ProposalsPanel;
