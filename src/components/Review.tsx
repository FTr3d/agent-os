import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  RefreshCw,
  ShieldExclamationPoint,
  TriangleExclamationPoint,
  X,
} from "lucide-react";
import type {
  Proposal,
  ProposalStatus,
  SessionSummary,
  SourceId,
  SourceStatus,
  SyncResult,
} from "../../shared/types";
import { api, isDemo } from "../api";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm-dialog";
import "./review.css";

const SOURCE_LABELS: Record<SourceId, string> = {
  "hermes-cloud": "Hermes cloud",
  "hermes-local": "Hermes local",
  codex: "Codex",
};

const STATUS_LABELS: Record<ProposalStatus, string> = {
  pending: "Pending",
  applied: "Applied",
  rejected: "Rejected",
  conflict: "Needs rebase",
};

const FILTERS: { value: ProposalStatus | "all"; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "conflict", label: "Needs rebase" },
  { value: "applied", label: "Applied" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
];

/** The shared location contract carries Review status/source as short tokens. */
function statusFilterOf(value: string | undefined): ProposalStatus | "all" {
  return FILTERS.some((entry) => entry.value === value)
    ? (value as ProposalStatus | "all")
    : "pending";
}

function sourceFilterOf(value: string | undefined): SourceId | "all" {
  if (value === "all") return "all";
  return value && Object.prototype.hasOwnProperty.call(SOURCE_LABELS, value)
    ? (value as SourceId)
    : "all";
}

type TargetSnapshot = {
  exists: boolean;
  revision: string | null;
  content: string;
};

type StaleInfo = { reason: string };

type FailureKind = "denied" | "stale" | "error" | "unavailable";

type ActionFailure = {
  kind: FailureKind;
  title: string;
  message: string;
  proposalId: string | null;
  reload?: boolean;
};

type Notice = { text: string; proposalId: string | null };

type DetailState = {
  proposalId: string;
  baseRevision: string | null;
  status: ProposalStatus;
  target: TargetSnapshot | null;
  stale: StaleInfo | null;
  error: string;
  checking: boolean;
};

/** The exact proposal/target a confirmation was opened for, never live state. */
type ApprovalDraft = {
  proposalId: string;
  title: string;
  targetPath: string;
  baseRevision: string | null;
  status: ProposalStatus;
  principal: string;
  content: string;
  willCreate: boolean;
  lines: number;
  reviewToken: string;
  expiresAt: string;
};

type ConfirmState = { kind: ConfirmKind; proposalId: string };

type RecentDecision = {
  id: string;
  title: string;
  targetPath: string;
  status: ProposalStatus;
  detail: string;
};

type ConfirmKind = "approve" | "reject" | "rebase";

/** Only the Review state that belongs in the shared URL. */
export type ReviewStatePatch = {
  entityId?: string;
  filter?: ProposalStatus | "all";
  source?: SourceId | "all";
};

function statusOf(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    const value = (error as { status?: unknown }).status;
    if (typeof value === "number") return value;
  }
  return undefined;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The request failed.";
}

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const delta = Date.now() - Date.parse(iso);
  if (!Number.isFinite(delta) || delta < 0) return "just now";
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

function shortRevision(revision: string | null): string {
  return revision ? revision.slice(0, 8) : "new";
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function isReviewable(proposal: Proposal): boolean {
  return proposal.status === "pending" || proposal.status === "conflict";
}

/** Every field the comparison and confirmation actually show or name. */
function sameReviewed(shown: Proposal, reviewed: Proposal): boolean {
  return (
    shown.id === reviewed.id &&
    shown.content === reviewed.content &&
    shown.title === reviewed.title &&
    shown.targetPath === reviewed.targetPath &&
    shown.baseRevision === reviewed.baseRevision &&
    shown.status === reviewed.status &&
    shown.principal === reviewed.principal
  );
}

function matchesQueue(
  proposal: Proposal,
  filter: ProposalStatus | "all",
  sourceFilter: SourceId | "all",
): boolean {
  return (
    (filter === "all" || proposal.status === filter) &&
    (sourceFilter === "all" || proposal.source === sourceFilter)
  );
}

function nextReviewable(
  proposals: Proposal[],
  currentId: string,
  filter: ProposalStatus | "all",
  sourceFilter: SourceId | "all",
): Proposal | null {
  const queue = proposals.filter((proposal) =>
    matchesQueue(proposal, filter, sourceFilter),
  );
  const index = queue.findIndex((proposal) => proposal.id === currentId);
  const ordered =
    index >= 0 ? [...queue.slice(index + 1), ...queue.slice(0, index)] : queue;
  return ordered.find(isReviewable) ?? null;
}

function evaluateStaleness(
  proposal: Proposal,
  target: TargetSnapshot,
): StaleInfo | null {
  if (!isReviewable(proposal)) return null;
  if (proposal.status === "conflict") {
    return {
      reason:
        "The note changed since this proposal was reviewed. Reload it and compare the current note before approving.",
    };
  }
  const expectedExists = proposal.baseRevision !== null;
  if (!expectedExists && target.exists) {
    return {
      reason:
        "The target note now exists, but this proposal expected to create it. Reload the proposal before deciding.",
    };
  }
  if (expectedExists && !target.exists) {
    return {
      reason:
        "The target note no longer exists, but this proposal expected to append to it. Reload the proposal before deciding.",
    };
  }
  if (
    expectedExists &&
    target.revision !== null &&
    target.revision !== proposal.baseRevision
  ) {
    return {
      reason:
        "The target note changed after this proposal was created. Reload it and compare the current note before approving.",
    };
  }
  return null;
}

async function readTarget(path: string): Promise<TargetSnapshot> {
  try {
    const note = await api.note(path);
    return { exists: true, revision: note.revision, content: note.content };
  } catch (error) {
    if (statusOf(error) === 404)
      return { exists: false, revision: null, content: "" };
    throw error;
  }
}

const statusVariant = (
  status: ProposalStatus,
): "outline" | "secondary" | "destructive" | "ghost" => {
  if (status === "applied") return "secondary";
  if (status === "conflict") return "destructive";
  if (status === "rejected") return "ghost";
  return "outline";
};

export function Review({
  openNote,
  initialProposalId,
  initialFilter,
  initialSource,
  onStateChange,
}: {
  openNote: (path: string) => void;
  /** Selected proposal restored from the shared location (deep link/Back). */
  initialProposalId?: string;
  /** Status filter token from the shared location. */
  initialFilter?: string;
  /** Source filter token from the shared location. */
  initialSource?: string;
  /** Publish selection/filter changes back to the shared location owner. */
  onStateChange?: (patch: ReviewStatePatch) => void;
}) {
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [filter, setFilter] = useState<ProposalStatus | "all">(() =>
    statusFilterOf(initialFilter),
  );
  const [sourceFilter, setSourceFilter] = useState<SourceId | "all">(() =>
    sourceFilterOf(initialSource),
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    initialProposalId ?? null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [actionFailure, setActionFailure] = useState<ActionFailure | null>(
    null,
  );
  const [approvalUnavailable, setApprovalUnavailable] = useState(false);
  const [message, setMessage] = useState<Notice | null>(null);
  const [syncResults, setSyncResults] = useState<SyncResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [recentDecision, setRecentDecision] = useState<RecentDecision | null>(
    null,
  );

  const [detail, setDetail] = useState<DetailState | null>(null);
  const [approval, setApproval] = useState<ApprovalDraft | null>(null);
  const [compareView, setCompareView] = useState<"current" | "proposed">(
    "proposed",
  );
  const [pane, setPane] = useState<"queue" | "detail">(
    initialProposalId ? "detail" : "queue",
  );

  const mounted = useRef(true);
  const loadGeneration = useRef(0);
  const targetGeneration = useRef(0);
  const approvalGeneration = useRef(0);
  const queueRef = useRef<HTMLUListElement | null>(null);

  const load = useCallback(async () => {
    const run = ++loadGeneration.current;
    const currentRun = () => mounted.current && run === loadGeneration.current;
    setLoading(true);
    setLoadError("");
    setSourceError("");

    try {
      const nextProposals = await api.proposals();
      if (!currentRun()) return;
      setProposals(nextProposals);

      // The server serializes requests. Load sources and sessions after the
      // queue so the surface's own reads never jump ahead of a decision.
      try {
        const nextSources = await api.sources();
        if (!currentRun()) return;
        setSources(nextSources);
      } catch (error) {
        if (!currentRun()) return;
        setSourceError(messageOf(error));
      }

      try {
        const nextSessions = await api.sessions();
        if (!currentRun()) return;
        setSessions(nextSessions);
      } catch {
        if (!currentRun()) return;
        setSessions([]);
      }
    } catch (error) {
      if (!currentRun()) return;
      setLoadError(messageOf(error));
    } finally {
      if (currentRun()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      loadGeneration.current += 1;
      targetGeneration.current += 1;
    };
  }, [load]);

  const visible = useMemo(
    () =>
      proposals
        ? proposals.filter((proposal) =>
            matchesQueue(proposal, filter, sourceFilter),
          )
        : [],
    [proposals, filter, sourceFilter],
  );

  // The detail pane always belongs to the filtered queue. A stale selection is
  // replaced by the first visible proposal instead of leaking across filters.
  const selected =
    visible.find((proposal) => proposal.id === selectedId) ??
    visible[0] ??
    null;
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.id ?? null;
  const stateChangeRef = useRef(onStateChange);
  stateChangeRef.current = onStateChange;
  const externalFilter = statusFilterOf(initialFilter);
  const externalSource = sourceFilterOf(initialSource);
  const requestedId = initialProposalId ?? null;
  const requestedIdRef = useRef(requestedId);

  // Deep links and Back/Forward are authoritative for the requested selection
  // and both filters. Selection remains component-local so the existing
  // stale-response and approval preflight generation guards stay in force.
  useEffect(() => {
    setFilter(externalFilter);
    setSourceFilter(externalSource);
    if (requestedIdRef.current !== requestedId) {
      requestedIdRef.current = requestedId;
      setSelectedId(requestedId);
      setPane(requestedId ? "detail" : "queue");
      return;
    }
    if (requestedId && selectedIdRef.current !== requestedId) {
      setSelectedId(requestedId);
    }
  }, [externalFilter, externalSource, requestedId]);

  // A proposal id that no longer exists (or falls outside the requested queue)
  // fails to the queue, not an error screen, and is dropped from the URL.
  useEffect(() => {
    if (loading || !proposals || !requestedId) return;
    const exists = proposals.some(
      (proposal: Proposal) =>
        proposal.id === requestedId &&
        matchesQueue(proposal, externalFilter, externalSource),
    );
    if (exists) {
      setPane("detail");
      return;
    }
    requestedIdRef.current = null;
    setSelectedId(null);
    setPane("queue");
    stateChangeRef.current?.({ entityId: undefined });
  }, [loading, proposals, requestedId, externalFilter, externalSource]);

  // Any identity, revision or status change invalidates an in-flight approval
  // preflight: its response can never open a decision for a different item.
  useEffect(() => {
    approvalGeneration.current += 1;
  }, [selected?.id, selected?.baseRevision, selected?.status]);

  // Selection changes cancel dialogs and clear proposal-bound notices, while a
  // rebase keeps the same selection so its result message survives refresh.
  const previousSelection = useRef<string | null>(null);
  useEffect(() => {
    const id = selected?.id ?? null;
    if (previousSelection.current !== id) {
      previousSelection.current = id;
      setConfirm(null);
      setApproval(null);
      setActionFailure(null);
      setMessage(null);
    }
    if (!id) setPane("queue");
  }, [selected?.id]);

  // A target snapshot is only rendered when it still belongs to the immutable
  // (id, base revision, status) identity that was read for it.
  useEffect(() => {
    const proposal = selected;
    const run = ++targetGeneration.current;
    const active = () => mounted.current && run === targetGeneration.current;

    if (!proposal) {
      setDetail(null);
      return;
    }

    setCompareView("proposed");
    setDetail({
      proposalId: proposal.id,
      baseRevision: proposal.baseRevision,
      status: proposal.status,
      target: null,
      stale: null,
      error: "",
      checking: true,
    });

    void (async () => {
      const same = (previous: DetailState | null) =>
        previous &&
        previous.proposalId === proposal.id &&
        previous.baseRevision === proposal.baseRevision &&
        previous.status === proposal.status
          ? previous
          : null;
      try {
        const target = await readTarget(proposal.targetPath);
        if (!active()) return;
        setDetail((previous: DetailState | null) => {
          const current = same(previous);
          if (!current) return previous;
          return {
            ...current,
            target,
            stale: evaluateStaleness(proposal, target),
            checking: false,
          };
        });
      } catch (error) {
        if (!active()) return;
        setDetail((previous: DetailState | null) => {
          const current = same(previous);
          if (!current) return previous;
          return {
            ...current,
            target: null,
            error: messageOf(error),
            checking: false,
          };
        });
      }
    })();
  }, [
    selected?.id,
    selected?.baseRevision,
    selected?.status,
    selected?.targetPath,
  ]);

  const detailForSelection =
    selected &&
    detail &&
    detail.proposalId === selected.id &&
    detail.baseRevision === selected.baseRevision &&
    detail.status === selected.status
      ? detail
      : null;
  const current = detailForSelection?.target ?? null;
  const checking = detailForSelection?.checking ?? false;
  const stale = detailForSelection?.stale ?? null;
  const checkError = detailForSelection?.error ?? "";

  const session = sessions.find((entry) => entry.id === selected?.sessionId);
  const pendingCount =
    proposals?.filter(
      (proposal) =>
        proposal.status === "pending" &&
        (sourceFilter === "all" || proposal.source === sourceFilter),
    ).length ?? 0;

  const count = (status: ProposalStatus | "all") =>
    proposals
      ? proposals.filter(
          (proposal) =>
            (status === "all" || proposal.status === status) &&
            (sourceFilter === "all" || proposal.source === sourceFilter),
        ).length
      : 0;

  function publish(patch: ReviewStatePatch) {
    stateChangeRef.current?.(patch);
  }

  /** Keep the current item when it survives the new queue; otherwise advance. */
  function selectionFor(
    nextFilter: ProposalStatus | "all",
    nextSource: SourceId | "all",
  ): Proposal | null {
    const queue = (proposals ?? []).filter((proposal: Proposal) =>
      matchesQueue(proposal, nextFilter, nextSource),
    );
    return (
      queue.find((proposal: Proposal) => proposal.id === selectedId) ??
      queue[0] ??
      null
    );
  }

  function applyFilter(nextFilter: ProposalStatus | "all") {
    const keep = selectionFor(nextFilter, sourceFilter);
    setFilter(nextFilter);
    setSelectedId(keep?.id ?? null);
    publish({ filter: nextFilter, entityId: keep?.id });
  }

  function applySource(nextSource: SourceId | "all") {
    const keep = selectionFor(filter, nextSource);
    setSourceFilter(nextSource);
    setSelectedId(keep?.id ?? null);
    publish({ source: nextSource, entityId: keep?.id });
  }

  function selectProposal(proposalId: string) {
    setSelectedId(proposalId);
    setPane("detail");
    publish({ entityId: proposalId });
  }

  function updateProposal(next: Proposal) {
    setProposals((all) =>
      all
        ? all.map((proposal) => (proposal.id === next.id ? next : proposal))
        : all,
    );
  }

  function handleDecisionError(error: unknown, proposalId: string | null) {
    const status = statusOf(error);
    const data = (error as { data?: unknown }).data as
      { proposal?: Proposal; code?: string } | undefined;
    if (data?.proposal) updateProposal(data.proposal);
    if (data?.proposal?.status === "conflict") {
      // Keep the item that just needed a rebase visible: the pending/current
      // filter no longer contains it, and hiding it would strand the result.
      setFilter("conflict");
      setSourceFilter("all");
      setSelectedId(data.proposal.id);
      publish({
        filter: "conflict",
        source: "all",
        entityId: data.proposal.id,
      });
    }

    const detail = messageOf(error);
    if (data?.code === "approval-disabled") {
      // A deliberate release refusal, not a transport or policy failure.
      setApprovalUnavailable(true);
      setActionFailure({
        kind: "unavailable",
        title: "Approval unavailable in this release",
        message: detail,
        proposalId,
      });
      setApproval(null);
      setConfirm(null);
    } else if (status === 403 || data?.code === "denied") {
      setActionFailure({
        kind: "denied",
        title: "Policy refused this write",
        message: detail,
        proposalId,
      });
    } else if (status === 409 && data?.code === "conflict") {
      setActionFailure({
        kind: "stale",
        title: "Proposal needs a fresh review",
        message: `${detail} Reload the proposal to compare the current note.`,
        proposalId,
        reload: true,
      });
      setApproval(null);
      setDetail((previous: DetailState | null) =>
        previous && previous.proposalId === proposalId
          ? { ...previous, stale: { reason: detail }, checking: false }
          : previous,
      );
    } else if (status === 409 && data?.code === "uncertain") {
      setActionFailure({
        kind: "error",
        title: "The write needs verification",
        message: detail,
        proposalId,
        reload: true,
      });
      setApproval(null);
      setDetail((previous: DetailState | null) =>
        previous && previous.proposalId === proposalId
          ? { ...previous, stale: { reason: detail }, checking: false }
          : previous,
      );
    } else if (status === 409 && data?.code === "review") {
      setActionFailure({
        kind: "error",
        title: "This approval is no longer valid",
        message: `${detail} Nothing was written.`,
        proposalId,
        reload: true,
      });
      setApproval(null);
    } else if (status === 409) {
      setActionFailure({
        kind: "error",
        title: "This proposal was already decided",
        message: `${detail} Reload the proposal to see its current state.`,
        proposalId,
        reload: true,
      });
      setApproval(null);
    } else {
      setActionFailure({
        kind: "error",
        title: "The decision failed",
        message: detail,
        proposalId,
      });
    }
  }

  async function run(
    action: () => Promise<void>,
    proposalId: string | null = null,
  ) {
    setBusy(true);
    setActionFailure(null);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      handleDecisionError(error, proposalId);
    } finally {
      setBusy(false);
    }
  }

  async function refreshLists(decidedId: string, advance: boolean) {
    const fresh = await api.proposals();
    setProposals(fresh);
    try {
      setSources(await api.sources());
    } catch (error) {
      setSourceError(messageOf(error));
    }
    if (advance) {
      const next = nextReviewable(fresh, decidedId, filter, sourceFilter);
      const nextId = next?.id ?? decidedId;
      setSelectedId(nextId);
      publish({ entityId: nextId });
    } else {
      setSelectedId(decidedId);
      publish({ entityId: decidedId });
    }
  }

  async function sync() {
    await run(async () => {
      const results = await api.sync("all");
      setSyncResults(results);
      const fresh = await api.proposals();
      setProposals(fresh);
      try {
        setSources(await api.sources());
      } catch (error) {
        setSourceError(messageOf(error));
      }
      const failed = results.filter((result) => result.state === "error");
      setMessage({
        text: failed.length
          ? `${failed.length} source(s) could not be read. Nothing was invented.`
          : "Sync finished. Check each source below.",
        proposalId: null,
      });
      setSelectedId((currentId) => currentId ?? fresh[0]?.id ?? null);
    });
  }

  async function checkTarget(proposal: Proposal) {
    const target = await readTarget(proposal.targetPath);
    setDetail({
      proposalId: proposal.id,
      baseRevision: proposal.baseRevision,
      status: proposal.status,
      target,
      stale: evaluateStaleness(proposal, target),
      error: "",
      checking: false,
    });
    return evaluateStaleness(proposal, target);
  }

  async function beginApprove() {
    if (!selected || busy || checking) return;
    const proposal = selected;
    const runId = ++approvalGeneration.current;
    setActionFailure(null);
    setMessage(null);
    setApproval(null);
    setDetail((previous: DetailState | null) => ({
      proposalId: proposal.id,
      baseRevision: proposal.baseRevision,
      status: proposal.status,
      target:
        previous &&
        previous.proposalId === proposal.id &&
        previous.baseRevision === proposal.baseRevision &&
        previous.status === proposal.status
          ? previous.target
          : null,
      stale: null,
      error: "",
      checking: true,
    }));
    try {
      const review = await api.reviewProposal(proposal.id);
      // A response for A may only open A's confirmation, and only while A is
      // still the selected proposal with the identity that was reviewed.
      if (
        !mounted.current ||
        runId !== approvalGeneration.current ||
        selectedIdRef.current !== proposal.id
      )
        return;
      if (review.proposal.id !== proposal.id) return;
      const changed = !sameReviewed(proposal, review.proposal);
      // The review response is authoritative. Replace the stored comparison so
      // the person sees exactly the content the token authorizes; if it differs
      // from what was on screen, require a second look, never a silent confirm.
      updateProposal(review.proposal);
      setDetail({
        proposalId: review.proposal.id,
        baseRevision: review.proposal.baseRevision,
        status: review.proposal.status,
        target: review.current
          ? {
              exists: true,
              revision: review.current.revision,
              content: review.current.content,
            }
          : { exists: false, revision: null, content: "" },
        stale: null,
        error: "",
        checking: false,
      });
      if (changed) {
        setApproval(null);
        setConfirm(null);
        setMessage({
          text: "The server returned a different version of this proposal. Review the updated comparison before approving. Nothing was written.",
          proposalId: review.proposal.id,
        });
        return;
      }
      setApproval({
        proposalId: review.proposal.id,
        title: review.proposal.title,
        targetPath: review.proposal.targetPath,
        baseRevision: review.proposal.baseRevision,
        status: review.proposal.status,
        principal: review.proposal.principal,
        content: review.proposal.content,
        willCreate: review.current === null,
        lines: review.proposal.content.trimEnd().split("\n").length,
        reviewToken: review.reviewToken,
        expiresAt: review.expiresAt,
      });
      setConfirm({ kind: "approve", proposalId: review.proposal.id });
    } catch (error) {
      if (!mounted.current || runId !== approvalGeneration.current) return;
      handleDecisionError(error, proposal.id);
      setDetail((previous: DetailState | null) =>
        previous && previous.proposalId === proposal.id
          ? { ...previous, checking: false }
          : previous,
      );
    }
  }

  async function approve(draft: ApprovalDraft) {
    await run(async () => {
      const result = await api.approveProposal(
        draft.proposalId,
        draft.reviewToken,
      );
      updateProposal(result.proposal);
      const detail =
        result.detail || `Applied ${fileName(result.proposal.targetPath)}.`;
      setRecentDecision({
        id: result.proposal.id,
        title: result.proposal.title,
        targetPath: result.proposal.targetPath,
        status: result.proposal.status,
        detail,
      });
      setApproval(null);
      await refreshLists(result.proposal.id, true);
    }, draft.proposalId);
  }

  async function reject(proposal: Proposal) {
    await run(async () => {
      const next = await api.rejectProposal(proposal);
      updateProposal(next);
      setRecentDecision({
        id: next.id,
        title: next.title,
        targetPath: next.targetPath,
        status: next.status,
        detail: "Rejected. The proposal and its session stay in the record.",
      });
      await refreshLists(next.id, true);
    }, proposal.id);
  }

  async function rebase(proposal: Proposal) {
    await run(async () => {
      const next = await api.rebaseProposal(proposal);
      updateProposal(next);
      // The conflict filter no longer contains a rebased pending proposal.
      // Deliberately switch to the queue that holds it and select it, so the
      // fresh comparison is shown instead of another conflict.
      setFilter("pending");
      setSourceFilter("all");
      setSelectedId(next.id);
      publish({ filter: "pending", source: "all", entityId: next.id });
      setApproval(null);
      setConfirm(null);
      setMessage({
        text: "Base revision updated. Review the comparison again before approving. Nothing was written.",
        proposalId: next.id,
      });
      await refreshLists(next.id, false);
    }, proposal.id);
  }

  async function reloadProposal() {
    if (!selected || busy) return;
    const proposalId = selected.id;
    setBusy(true);
    setActionFailure(null);
    setMessage(null);
    try {
      const fresh = await api.proposals();
      setProposals(fresh);
      const proposal = fresh.find((entry) => entry.id === proposalId);
      if (!proposal) {
        const fallback = fresh[0]?.id ?? null;
        setSelectedId(fallback);
        setDetail(null);
        publish({ entityId: fallback ?? undefined });
        setMessage({
          text: "The proposal is no longer in the queue.",
          proposalId,
        });
        return;
      }
      const info = await checkTarget(proposal);
      setMessage({
        text: info
          ? "Proposal reloaded. It is still out of date with the current note; nothing was written."
          : "Proposal reloaded from the server. Nothing was written.",
        proposalId: proposal.id,
      });
    } catch (error) {
      setActionFailure({
        kind: "error",
        title: "Could not reload the proposal",
        message: messageOf(error),
        proposalId,
      });
    } finally {
      setBusy(false);
    }
  }

  function showRecent() {
    if (!recentDecision) return;
    setFilter("all");
    setSourceFilter("all");
    setSelectedId(recentDecision.id);
    publish({
      filter: "all",
      source: "all",
      entityId: recentDecision.id,
    });
  }

  const lineCount = selected
    ? selected.content.trimEnd().split("\n").length
    : 0;
  const willCreate =
    selected !== null &&
    (current ? !current.exists : selected.baseRevision === null);
  const proposedContent =
    selected && approval && approval.proposalId === selected.id
      ? approval.content
      : (selected?.content ?? "");
  const decisionBlocked =
    busy || checking || Boolean(stale) || Boolean(checkError);

  function backToQueue() {
    setPane("queue");
    window.setTimeout(() => {
      queueRef.current
        ?.querySelector<HTMLButtonElement>('button[aria-current="true"]')
        ?.focus();
    }, 0);
  }

  function openConfirm(kind: ConfirmKind) {
    if (!selected) return;
    setConfirm({ kind, proposalId: selected.id });
  }

  function confirmedProposal(): Proposal | null {
    if (!confirm) return null;
    return (
      proposals?.find((proposal) => proposal.id === confirm.proposalId) ?? null
    );
  }

  return (
    <section
      className="review-surface"
      aria-label="Review proposals"
      data-pane={pane}
    >
      <aside className="rv-rail" aria-label="Proposal queue">
        <header className="rv-rail-head">
          <div>
            <h2>Review</h2>
            <p className="rv-caption">
              {isDemo ? "Sample proposals" : "Recorded proposals"} ·{" "}
              {pendingCount} pending
            </p>
          </div>
          <Badge variant={pendingCount > 0 ? "outline" : "secondary"}>
            {pendingCount} pending
          </Badge>
        </header>

        <div className="rv-filters" role="group" aria-label="Filter proposals">
          {FILTERS.map((entry) => (
            <button
              key={entry.value}
              type="button"
              className="rv-filter"
              aria-pressed={filter === entry.value}
              onClick={() => applyFilter(entry.value)}
            >
              {entry.label}
              <span className="rv-filter-count">{count(entry.value)}</span>
            </button>
          ))}
        </div>

        <label className="rv-source-select">
          <span>Source</span>
          <select
            value={sourceFilter}
            onChange={(event) =>
              applySource(event.target.value as SourceId | "all")
            }
          >
            <option value="all">All sources</option>
            {(Object.keys(SOURCE_LABELS) as SourceId[]).map((id) => (
              <option key={id} value={id}>
                {SOURCE_LABELS[id]}
              </option>
            ))}
          </select>
        </label>

        {loading ? (
          <div className="rv-queue-message" role="status">
            Reading proposals…
          </div>
        ) : loadError ? (
          <div
            className="rv-queue-message rv-queue-message--error"
            role="alert"
          >
            <p>{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : visible.length === 0 ? (
          <div className="rv-queue-message">
            <p>
              {proposals && proposals.length > 0
                ? "No proposals in this view."
                : "Nothing waiting for review."}
            </p>
            {proposals && proposals.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const keep = selectionFor("all", "all");
                  setFilter("all");
                  setSourceFilter("all");
                  setSelectedId(keep?.id ?? null);
                  publish({
                    filter: "all",
                    source: "all",
                    entityId: keep?.id,
                  });
                }}
              >
                Show all proposals
              </Button>
            )}
          </div>
        ) : (
          <ul className="rv-queue" ref={queueRef}>
            {visible.map((proposal) => (
              <li key={proposal.id}>
                <button
                  type="button"
                  className="rv-queue-row"
                  aria-current={
                    selected?.id === proposal.id ? "true" : undefined
                  }
                  onClick={() => selectProposal(proposal.id)}
                >
                  <span className="rv-queue-top">
                    <strong>{proposal.title}</strong>
                    <Badge variant={statusVariant(proposal.status)}>
                      {STATUS_LABELS[proposal.status]}
                    </Badge>
                  </span>
                  <span className="rv-queue-meta">
                    {SOURCE_LABELS[proposal.source]} ·{" "}
                    {timeAgo(proposal.createdAt)} ·{" "}
                    {fileName(proposal.targetPath)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="rv-sources">
          <div className="rv-sources-head">
            <h3>Sources</h3>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void sync()}
            >
              <RefreshCw aria-hidden="true" size={14} />
              {busy ? "Syncing…" : "Sync sources"}
            </Button>
          </div>
          {sourceError && (
            <p className="rv-inline-error" role="alert">
              {sourceError}
            </p>
          )}
          <details className="rv-source-utility">
            <summary>Source status and details</summary>
            <ul className="rv-source-list">
              {sources.map((source) => (
                <li key={source.id}>
                  <span
                    className={`rv-dot rv-dot--${source.state}`}
                    aria-hidden="true"
                  />
                  <span className="rv-source-name">{source.label}</span>
                  <span className="rv-source-state">
                    {source.state} · {source.sessionCount}
                  </span>
                </li>
              ))}
            </ul>
            {sources.length > 0 && (
              <details className="rv-source-details">
                <summary>Source details</summary>
                <ul>
                  {sources.map((source) => (
                    <li key={source.id}>
                      <strong>{source.label}</strong>
                      <span>{source.detail}</span>
                      <small>
                        {source.sessionCount} session(s) · synced{" "}
                        {timeAgo(source.lastSyncAt)}
                      </small>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {syncResults.length > 0 && (
              <ul className="rv-sync-results" aria-label="Sync results">
                {syncResults.map((result) => (
                  <li key={result.source}>
                    {SOURCE_LABELS[result.source]}: {result.state} —{" "}
                    {result.detail}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      </aside>

      <div className="rv-main" aria-busy={busy || checking}>
        <div className="rv-main-head">
          <button type="button" className="rv-back" onClick={backToQueue}>
            <ArrowLeft aria-hidden="true" size={15} />
            Proposals
          </button>
        </div>
        <div className="rv-notices" aria-live="polite">
          {actionFailure &&
            (actionFailure.proposalId === null ||
              actionFailure.proposalId === selected?.id) && (
              <div
                className={`rv-notice rv-notice--${actionFailure.kind}`}
                role="alert"
              >
                <div className="rv-notice-icon" aria-hidden="true">
                  {actionFailure.kind === "denied" ||
                  actionFailure.kind === "unavailable" ? (
                    <ShieldExclamationPoint size={17} />
                  ) : (
                    <TriangleExclamationPoint size={17} />
                  )}
                </div>
                <div className="rv-notice-copy">
                  <strong>{actionFailure.title}</strong>
                  <p>{actionFailure.message}</p>
                  {actionFailure.reload && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void reloadProposal()}
                      disabled={busy}
                    >
                      Reload proposal
                    </Button>
                  )}
                </div>
              </div>
            )}

          {message &&
            (message.proposalId === null ||
              message.proposalId === selected?.id) && (
              <div className="rv-notice rv-notice--info" role="status">
                <div className="rv-notice-copy">
                  <p>{message.text}</p>
                </div>
              </div>
            )}

          {recentDecision && (
            <div className="rv-notice rv-notice--success" role="status">
              <div className="rv-notice-icon" aria-hidden="true">
                {recentDecision.status === "rejected" ? (
                  <X size={17} />
                ) : (
                  <Check size={17} />
                )}
              </div>
              <div className="rv-notice-copy">
                <strong>
                  {recentDecision.status === "applied"
                    ? "Approved and written"
                    : "Proposal rejected"}
                </strong>
                <p>{recentDecision.detail}</p>
              </div>
              <Button variant="outline" size="sm" onClick={showRecent}>
                View result
              </Button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="rv-loading" role="status">
            <p>Reading recorded sessions…</p>
            <div className="rv-loading-line" />
            <div className="rv-loading-line rv-loading-line--short" />
          </div>
        ) : !selected ? (
          <div className="rv-empty">
            <span className="rv-empty-icon" aria-hidden="true">
              <FileText size={26} />
            </span>
            <h2>Nothing waiting for review.</h2>
            <p>
              Agent OS reads what Hermes and Codex already recorded, extracts
              decisions and next actions, and asks before touching a note.
            </p>
            <Button disabled={busy} onClick={() => void sync()}>
              <RefreshCw aria-hidden="true" size={15} />
              {busy ? "Syncing…" : "Sync sources"}
            </Button>
            <small>
              {isDemo
                ? "This preview uses sample sessions. Sync only replays them."
                : "Sources stay read-only. Raw transcripts never reach your notes."}
            </small>
          </div>
        ) : (
          <article className="rv-detail" key={selected.id}>
            <header className="rv-detail-head">
              <div className="rv-detail-title">
                <h2>{selected.title}</h2>
                <p>
                  {SOURCE_LABELS[selected.source]} · {selected.principal} ·{" "}
                  {timeAgo(selected.createdAt)}
                </p>
              </div>
              <Badge variant={statusVariant(selected.status)}>
                {STATUS_LABELS[selected.status]}
              </Badge>
            </header>

            {selected.denial &&
              actionFailure?.kind !== "denied" &&
              selected.status !== "applied" && (
                <div className="rv-denial" role="alert">
                  <div className="rv-notice-icon" aria-hidden="true">
                    <ShieldExclamationPoint size={17} />
                  </div>
                  <div className="rv-notice-copy">
                    <strong>Policy refused this write</strong>
                    <p>{selected.denial}</p>
                    <p className="rv-hint">
                      Approving retries the same single proposal through the
                      write gate. Permission changes belong in persistent grant
                      policy, not in this review.
                    </p>
                  </div>
                </div>
              )}

            {stale && actionFailure?.kind !== "stale" && (
              <div className="rv-notice rv-notice--stale" role="alert">
                <div className="rv-notice-icon" aria-hidden="true">
                  <TriangleExclamationPoint size={17} />
                </div>
                <div className="rv-notice-copy">
                  <strong>This proposal is stale</strong>
                  <p>{stale.reason}</p>
                  <p className="rv-hint">
                    Nothing was written. Reload the proposal to re-read the
                    server state; approval is disabled until the comparison is
                    current.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void reloadProposal()}
                    disabled={busy}
                  >
                    Reload proposal
                  </Button>
                </div>
              </div>
            )}

            {checkError && (
              <div className="rv-notice rv-notice--error" role="alert">
                <div className="rv-notice-copy">
                  <strong>Could not read the current note</strong>
                  <p>{checkError}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void reloadProposal()}
                    disabled={busy}
                  >
                    Try again
                  </Button>
                </div>
              </div>
            )}

            <section className="rv-compare" aria-labelledby="rv-compare-title">
              <div className="rv-compare-head">
                <div>
                  <h3 id="rv-compare-title">
                    {isReviewable(selected)
                      ? "What will change"
                      : "What was proposed"}
                  </h3>
                  <p>
                    {willCreate ? "Create" : "Append to"}{" "}
                    <code>{selected.targetPath}</code>
                    {selected.baseRevision
                      ? ` · base revision ${shortRevision(selected.baseRevision)}`
                      : " · new note"}
                  </p>
                </div>
                <div className="rv-change-summary">
                  <strong>+{lineCount}</strong>
                  <span>{lineCount === 1 ? "line" : "lines"} of Markdown</span>
                </div>
              </div>

              <div
                className="rv-compare-tabs"
                role="group"
                aria-label="Comparison view"
              >
                <button
                  type="button"
                  aria-pressed={compareView === "current"}
                  onClick={() => setCompareView("current")}
                >
                  Current note
                </button>
                <button
                  type="button"
                  aria-pressed={compareView === "proposed"}
                  onClick={() => setCompareView("proposed")}
                >
                  Proposed addition
                </button>
              </div>

              <div className="rv-compare-grid" data-view={compareView}>
                <div className="rv-pane rv-pane--current">
                  <h4>
                    Current note
                    {current?.exists && (
                      <span>revision {shortRevision(current.revision)}</span>
                    )}
                  </h4>
                  {checking && !current ? (
                    <p className="rv-pane-empty" role="status">
                      Reading the current note…
                    </p>
                  ) : current?.exists ? (
                    current.content.length === 0 ? (
                      <p className="rv-pane-empty">(the note is empty)</p>
                    ) : (
                      <pre className="rv-code">{current.content}</pre>
                    )
                  ) : (
                    <p className="rv-pane-empty">
                      The note does not exist yet. Approval creates it.
                    </p>
                  )}
                </div>
                <div className="rv-pane rv-pane--proposed">
                  <h4>
                    Proposed addition
                    <span>{willCreate ? "whole file" : "appended"}</span>
                  </h4>
                  <pre className="rv-code">{proposedContent}</pre>
                </div>
              </div>
              <p className="rv-diff-note">
                {isReviewable(selected)
                  ? "The proposed Markdown is the exact reviewed addition. Approval appends it once through the existing write gate, after the current content with the join normalized to a single newline; it never replaces the note."
                  : "This is the exact addition that was reviewed for this proposal."}
              </p>
            </section>

            <details className="rv-context">
              <summary>
                Session context
                <span>
                  {session
                    ? `${session.turnCount} turn(s) · ${session.toolCalls} tool call(s)`
                    : "metadata only"}
                </span>
              </summary>
              <div className="rv-context-body">
                <p>{selected.digest.summary}</p>
                {selected.digest.decisions.length > 0 && (
                  <div>
                    <h4>Decisions</h4>
                    <ul>
                      {selected.digest.decisions.map((decision) => (
                        <li key={decision}>{decision}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {selected.digest.actions.length > 0 && (
                  <div>
                    <h4>Next actions</h4>
                    <ul className="rv-actions-list">
                      {selected.digest.actions.map((action) => (
                        <li key={action}>
                          <span aria-hidden="true">☐</span> {action}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {selected.digest.noteRefs.length > 0 && (
                  <div>
                    <h4>Notes referenced</h4>
                    <ul className="rv-refs">
                      {selected.digest.noteRefs.map((ref) => (
                        <li key={ref.path}>
                          <button
                            type="button"
                            className="rv-link-button"
                            onClick={() => openNote(ref.path)}
                          >
                            {ref.link}
                          </button>
                          <small>{ref.reason}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="rv-session-line">
                  Session <code>{selected.sessionId}</code>
                  {session ? ` · ${session.messageCount ?? 0} messages` : ""}
                </p>
              </div>
            </details>

            <footer className="rv-actions">
              {selected.status === "applied" ? (
                <>
                  <p>
                    Applied {timeAgo(selected.decidedAt)} · revision{" "}
                    {shortRevision(selected.appliedRevision)}
                  </p>
                  <Button onClick={() => openNote(selected.targetPath)}>
                    Open in Notes
                    <ArrowRight aria-hidden="true" size={15} />
                  </Button>
                </>
              ) : selected.status === "rejected" ? (
                <p>Rejected {timeAgo(selected.decidedAt)}.</p>
              ) : (
                <>
                  <div className="rv-action-copy">
                    <strong>
                      {selected.status === "conflict"
                        ? "Compare the current note before rebasing."
                        : "One proposal, one decision."}
                    </strong>
                    <span>
                      Approval authorizes this proposal only. The server checks
                      permission, revision and writes an audit entry.
                    </span>
                  </div>
                  <div className="rv-action-buttons">
                    {stale && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => openConfirm("rebase")}
                      >
                        Rebase to current revision
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => openConfirm("reject")}
                    >
                      <X aria-hidden="true" size={15} />
                      Reject proposal
                    </Button>
                    <Button
                      disabled={decisionBlocked || approvalUnavailable}
                      aria-busy={checking}
                      title={
                        approvalUnavailable
                          ? "Live approval is disabled in this release."
                          : undefined
                      }
                      onClick={() => void beginApprove()}
                    >
                      <Check aria-hidden="true" size={15} />
                      {approvalUnavailable
                        ? "Approval unavailable"
                        : "Approve proposal"}
                    </Button>
                  </div>
                </>
              )}
            </footer>
          </article>
        )}
      </div>

      <ConfirmDialog
        open={confirm?.kind === "approve" && Boolean(approval)}
        title="Approve this proposal?"
        description={
          approval
            ? `${approval.willCreate ? "Create" : "Append to"} ${
                approval.targetPath
              } with the reviewed ${
                approval.lines === 1 ? "line" : `${approval.lines} lines`
              }? This writes once through the existing gate under a single-use approval that expires ${new Date(
                approval.expiresAt,
              ).toLocaleTimeString()}; it does not grant broader access.`
            : ""
        }
        confirmLabel="Approve and write"
        cancelLabel="Keep reviewing"
        onCancel={() => {
          setConfirm(null);
          setApproval(null);
        }}
        onConfirm={() => {
          const draft = approval;
          setConfirm(null);
          setApproval(null);
          if (draft) void approve(draft);
        }}
      />

      <ConfirmDialog
        open={confirm?.kind === "reject"}
        title="Reject this proposal?"
        description="Rejecting keeps the proposal and its session in the record, but nothing is written to the note."
        confirmLabel="Reject and keep record"
        cancelLabel="Keep reviewing"
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirmedProposal();
          setConfirm(null);
          if (target) void reject(target);
        }}
      />

      <ConfirmDialog
        open={confirm?.kind === "rebase"}
        title="Rebase to the current revision?"
        description="This updates the proposal's base revision to the note's current state. Nothing is written; compare the current note and approve again to apply."
        confirmLabel="Rebase and review again"
        cancelLabel="Cancel"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirmedProposal();
          setConfirm(null);
          if (target) void rebase(target);
        }}
      />
    </section>
  );
}
