# Agent OS Workspace UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the agreed six-surface UX redesign, recoverable ordinary-file workspace and safe repository cloning.

**Architecture:** Keep existing owning stores and agent write gate. Add an independent raw-byte Git-backed recovery service below all file mutations, repository jobs above the workspace boundary, and a typed HTTP/demo interface consumed by the redesigned UI. Deliver recovery, repositories and UX as separately testable work packages on the same canonical branch, not parallel ownership of shared files.

**Tech Stack:** Existing React 19, TypeScript, Express 5, Vite, Vitest, Tailwind 4, shadcn/ui, Animate UI and Motion; host Git subprocesses. Add a Markdown parser only when implementing rendering; disable raw HTML. No new framework or component library.

**Spec:** `docs/specs/2026-12-07-workspace-ux-design.md` (builder check returned “nothing important left”; pending user approval).

## Global Constraints

- Branch `Base/V0.0.1`, canonical checkout `/opt/data/agent-os/starter`. No implementation until design and plan approval; no pushes/deploys without separate authorization.
- Node `>=24`, npm `>=11`; all six surfaces must use the component system in real flows, not merely import unused primitives.
- Preserve ordinary-file/Obsidian link compatibility, authoritative stores, default-deny agent policy, revision conflicts, honest simulation/demo labels and existing browser data.
- History lives outside every workspace; no native Git metadata changes, automatic pruning, secret uploads, repository execution or remote pushes.
- Complete desktop and phone workflows; keyboard/focus/accessibility and reduced motion are required. Physical S25 testing is separately reported, not inferred from viewport size.

## Review Focus

1. External writer changes a file between read, preview and restore: refuse stale intent and preserve recoverable state (Tasks 1–3).
2. Nested repo, `.git` pointer, ignored/untracked files or CRLF/binary bytes: raw byte recovery without touching native Git (Tasks 1–3).
3. Storage failure or process exit after mutation but before checkpoint finalization: journal survives and UI does not report protected success (Tasks 2–3).
4. Malicious clone URLs/config, cancellation and credential-bearing diagnostics: contained destination, controlled execution and redacted failure (Task 4).
5. Navigation/filter/auth changes while drafts or approvals are active: no silent loss, stale approval or widened grant (Tasks 5–6).

## Work packages and gates

A — Recovery and general files (Tasks 1–3): independently usable HTTP service with tests and demo contract.
B — Repositories (Task 4): clone/register on the protected file layer.
C — Product UX (Tasks 5–8): component/navigation system and end-to-end workflows.
D — Release verification (Task 9).

Do not call any package the complete deliverable until all four pass. Tasks below define proposed new interfaces; existing method signatures remain available until callers/tests migrate. Use the existing test style; snippets express required new assertions, not fabricated test output.

## Proposed contract map

Add to `shared/types.ts`:

```ts
export type WorkspaceFile = {
  path: string;
  kind: "text" | "binary";
  revision: string;
  size: number;
  mediaType: string;
};
export type Snapshot = {
  id: string;
  workspaceId: string;
  parentId: string | null;
  createdAt: string;
  cause: string;
  label: string | null;
};
export type RecoveryPolicy = { excludes: string[]; includes: string[] };
export type RestoreChange = {
  path: string;
  action: "add" | "change" | "remove";
  kind: "text" | "binary";
  expectedRevision: string | null;
  targetRevision: string | null;
};
export type RestorePreview = {
  token: string;
  snapshotId: string;
  workspaceId: string;
  path: string | null;
  changes: RestoreChange[];
  warnings: string[];
  expiresAt: string;
};
export type Repository = {
  id: string;
  workspaceId: string;
  path: string;
  protected: boolean;
};
export type CloneJob = {
  id: string;
  workspaceId: string;
  path: string;
  state:
    "queued" | "running" | "checkpointing" | "ready" | "cancelled" | "failed";
  detail: string;
  repositoryId: string | null;
};
```

Keep internal absolute paths, credential diagnostics and blob bytes out of list DTOs. Path IDs are workspace-relative; file revision is independent of chronological snapshot ID. For byte requests use authenticated binary endpoints rather than JSON string conversions.

## Task 1: General-file boundary and workspace ownership

**Files:** modify `shared/types.ts`, `domain/core/store.ts`, `domain/workspace/workspace.ts`, `domain/app.ts`, `src/client/api.ts`, `src/client/demo.ts`; create `domain/workspace/files.ts`, `tests/workspace/files.test.ts`.

**Interfaces:** introduce `WorkspaceFiles.list(workspaceId): Promise<WorkspaceFile[]>`, `read(workspaceId,path): Promise<{ file: WorkspaceFile; bytes: Buffer }>`, and `resolveWritable(workspaceId,path): Promise<string>`. Registry rejects overlapping writable roots. Existing Note CRUD remains compatible and delegates common path checks. Add `files(workspaceId)` and `file(workspaceId,path)` to typed API; preserve `api: typeof httpApi`.

- [ ] Write tests `rejectsTraversalSymlinksAndMetadata`, `handlesDotfilesByPolicy`, `registersNonOverlappingRoots`, `readsBinaryWithoutUtf8Conversion`, `servesActiveFormatsAsDownloads`. Assert outside paths stay unchanged and `.git` directory/pointer is inaccessible to mutation.
- [ ] Run `npm test -- tests/workspace/files.test.ts`; expect new contract tests to fail before implementation, not infrastructure failure.
- [ ] Implement common containment, file classification, explicit recovery-vs-index policies and authenticated safe binary responses. Root/nested cache exclusions must have identical intent. Register workspace IDs without revealing arbitrary paths to unauthenticated callers. Keep raw workspaces out of app source Git.
- [ ] Implement demo contract fixtures/migration without filesystem claims. Preserve old storage before changing schemas and display quota/blocked-storage failures.
- [ ] Run focused tests, `npm test`, `npm run build`; only after passes commit `[verified] feat: add safe general-file workspace boundary`.

## Task 2: Independent Git checkpoint service

**Files:** create `domain/workspace/history.ts`, `domain/workspace/history-git.ts`, `tests/workspace/history.test.ts`; modify `domain/index.ts`, `domain/workspace/workspace.ts`, `shared/types.ts`.

**Interfaces:** `History.checkpoint(workspaceId, { cause, label?, actor }): Promise<Snapshot>`; `list(workspaceId,path?): Promise<Snapshot[]>`; `readFile(workspaceId,snapshotId,path): Promise<Buffer | null>`; `usage(workspaceId): Promise<{bytes:number}>`. `HistoryGit` is the only raw Git object process boundary. Store manifest/version format under private app data, recording file modes and empty directories.

- [ ] Add isolated real-Git tests `roundTripsNestedRepoWorkingBytes`, `preservesNativeGitMetadataAndIndex`, `preservesBinaryCrLfAndEmptyDirectories`, `doesNotRunGitFilters`, `retriesUnstableReads`, `refusesCheckpointWhenStoreUnwritable`. Use generated repo fixtures under the configured scratch root, never the user's vault. Assert `Buffer.equals` and exact native `.git` hashes before/after.
- [ ] Run `npm test -- tests/workspace/history.test.ts`; verify expected failures.
- [ ] Implement bare object store, controlled Git environment/config and raw `hash-object`/tree/commit/ref flow with no attributes, filters, gitlinks, shell or user index. Reachable linear parent chain retains all checkpoints; identical content may reuse objects, not chronology. Check manifests/objects before acknowledging capture.
- [ ] Add startup reconciliation and debounced/periodic scans with stable-read checks, explicit observation limitations and no silent omission. Expose storage health and policy exclusions. Do not initialize a service that survives app shutdown.
- [ ] Run focused and full tests/build; commit `[verified] feat: add raw-byte workspace checkpoints` after passes.

## Task 3: Protected mutation, restore and history APIs

**Files:** create `domain/workspace/recovery.ts`, `domain/workspace/history-routes.ts`, `tests/workspace/recovery.test.ts`, `tests/workspace/history-api.test.ts`; modify `domain/core/store.ts`, `domain/core/gate.ts`, `domain/agents/proposals.ts`, `domain/app.ts`, `src/client/api.ts`, `src/client/demo.ts`.

**Interfaces:** `Recovery.mutate(workspaceId,intent,operation): Promise<T>` wraps existing Store operations; `previewRestore(workspaceId,snapshotId,path?:string): Promise<RestorePreview>`; `applyRestore(token,confirmWorkspace:boolean): Promise<Snapshot>`. History endpoints: `GET/POST /workspaces/:id/snapshots`, `GET /workspaces/:id/snapshots/:snapshotId/file?path=...`, `POST /workspaces/:id/restore-preview`, `POST /workspaces/:id/restore`. Explicit confirmed history purge uses separate preview/apply endpoints, not ordinary delete. Client methods mirror DTOs in `httpApi` and demo.

- [ ] Write tests `checkpointsEveryMutationPath`, `refusesMutationIfPreCheckpointFails`, `recoversPostWriteCheckpointFailure`, `resumesInterruptedRestore`, `rejectsStalePreviewAndConcurrentAddition`, `blocksWholeRepositoryRemoval`, `doesNotRestoreApplicationState`, `purgeNeverClaimsSecureErase`. Exercise user save, project-created note and approved agent write through real owning services.
- [ ] Run new suites and verify failing assertions.
- [ ] Implement durable journal before side effects; final checkpoint before protected-success response. Startup resolves pending journals without discarding files or metadata. Per-workspace app serialization plus per-file preconditions; stop rather than overwrite external races. Make rename/trash/restore recoverable through the same seam.
- [ ] Implement preview-bound restore, text diff data/binary statuses, repository protection, reference warnings and stronger whole-workspace confirmation. Restore only policy-covered files as a new head; preserve native metadata, app state and newer history. Implement explicit purge reachability/integrity checks and disclosure of unavailable snapshots, with no auto-pruning.
- [ ] Add browser fixtures/history/restore parity and quota/migration tests. Browser mode is not host Git protection; disable host-only operations.
- [ ] Run focused suites plus all tests/build; commit `[verified] feat: protect file writes and restore snapshots` after passes.

## Task 4: Register and clone repositories

**Files:** create `domain/repositories/repositories.ts`, `domain/repositories/clone-jobs.ts`, `tests/workspace/repositories.test.ts`, `tests/workspace/clone-jobs.test.ts`; modify `domain/app.ts`, `domain/index.ts`, `src/client/api.ts`, `src/client/demo.ts`, `shared/types.ts`.

**Interfaces:** `registerRepository(workspaceId,path): Promise<Repository>` detects metadata without executing repository configuration. `startClone({workspaceId,path,url}): Promise<CloneJob>`, `cloneJob(id): Promise<CloneJob>`, `cancelClone(id): Promise<CloneJob>`. Endpoints `GET/POST /workspaces/:id/repositories`, `POST /workspaces/:id/clones`, `GET /clones/:id`, `POST /clones/:id/cancel`. Only authenticated user can start/cancel.

- [ ] Write tests `rejectsUnsafeTransportAndEmbeddedSecrets`, `refusesOccupiedAndSymlinkDestination`, `clonesIntoChosenWorkspacePath`, `cancellationPreservesPreexistingFiles`, `initialCheckpointFailureIsNotReady`, `doesNotRunHooksFiltersSubmodulesOrLfs`, `redactsCredentials`. Use an internal transport injection for local fixture remotes; public routes still reject `file`/local/ext transports.
- [ ] Run focused suites and verify failures.
- [ ] Implement host-authenticated HTTPS/SSH clone, explicit protocol/argument controls, bounded redacted logs, noninteractive timeout/cancellation and staging ownership. Never weaken SSH host verification. Publish successful destination, then initial checkpoint; failed capture reports unprotected state with retry.
- [ ] Add repository detection for `.git` directory/pointer and workspace-as-repo. Keep recovery store outside roots and exclude staged clone contents. Demo returns honest unsupported capability, not fabricated progress.
- [ ] Run full tests/build; commit `[verified] feat: clone repositories into registered workspaces` after passes.

## Task 5: Shared component shell, navigation and drafts

**Files:** modify `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/ui/*` as needed, `src/styles/styles.css`, `src/styles/tokens.css`, `src/styles/shadcn-theme.css`; create `src/app/navigation.ts`, `src/app/drafts.ts`, `tests/shell/navigation.test.tsx`; extend `tests/shell/app.test.tsx`, `tests/shell/animate-primitives.test.tsx`.

**Interfaces:** `WorkspaceLocation = {surface: Surface; workspaceId?:string; path?:string; entityId?:string}`; `readLocation(url:URL): WorkspaceLocation`; `writeLocation(location,replace?:boolean): void`. `DraftStore.get(key): string|undefined`, `set(key,value):void`, `clear(key):void` is in-session only. Existing cross-surface requestedPath consumers clear handled intent.

- [ ] Write tests `restoresLocationOnBackForward`, `rejectsUnknownSurfaceAndUnsafePath`, `preservesDraftAcrossSurfaces`, `warnsBeforeDiscardAndReload`, `showsSignOutAndAuthExpiryWithoutLosingDraft`, `keyboardFocusReturnsAfterDialog`.
- [ ] Run focused UI tests; verify failures.
- [ ] Adopt actual shadcn buttons/inputs/dialogs/selects/tabs throughout shared shell and provide reusable accessible dirty-discard confirmation. Keep semantic tokens/theme. Implement URL selection/filter behavior, labelled mobile navigation and one-pane detail/back patterns, sign-out and honest capability labels. No framework migration required; History API is sufficient unless tests prove otherwise.
- [ ] Use Animate UI only for meaningful transitions, preserving matchMedia/ResizeObserver test setup and reduced-motion behavior. Read Impeccable craft-floor before first UI edit.
- [ ] Run full tests/build and browser-check shell at desktop/390px; commit `[verified] feat: unify workspace navigation and draft safety` after passes.

## Task 6: Today, Review and explicit permissions

**Files:** modify `src/components/Today.tsx`, `src/components/Review.tsx`, `domain/agents/proposals.ts`, `domain/core/gate.ts`, `domain/core/policy.ts`, `src/client/api.ts`, `src/client/demo.ts`, `shared/types.ts`; create `src/components/settings/Permissions.tsx`, `tests/proposal-approval.test.ts`; extend `tests/review-ui.test.tsx`.

**Interfaces:** `reviewProposal(id): Promise<{proposal:Proposal;current:Note|null;reviewToken:string}>`; `approveProposal(id,{reviewToken}): Promise<{proposal:Proposal;outcome:string;detail:string}>`. Token binds proposal content/status, target revision, workspace and principal; single-use server authorization consumed through gate, never a reusable folder grant. Existing persistent grant/revoke/audit APIs remain the source of policy UI.

- [ ] Add tests `oneApprovalCannotAuthorizeAnotherProposal`, `approvalRejectsReplayOrChangedRevision`, `doesNotCreatePersistentGrant`, `selectionAlwaysMatchesFilters`, `advancesQueueAfterDecision`, `rebaseRequiresFreshReview`, `todayLinksDailyNotePendingReviewAndReadyTask`.
- [ ] Run focused suites and verify failures.
- [ ] Implement reviewed-current/proposed comparison and exact single-proposal append capability server-side, with audit and checkpointed Store write. Preserve default deny for independent agent actions. Fix filtered selection and conflict view; show result link after queue advance.
- [ ] Wire Today to actual daily note/reviews/tasks, separate ingestion and execution states; implement explicit persistent-grant scope/verbs/binding inspection/create/revoke with accessible controls. Phone Current/Proposed comparison must not hide necessary context.
- [ ] Run full tests/build and keyboard/browser checks; commit `[verified] feat: make daily review explicit and actionable` after passes.

## Task 7: File workspace, history and repository UX

**Files:** modify `src/components/workspace/XWorkspace.tsx`, `src/components/notes/NotePreview.tsx`; create `src/components/workspace/FileHistory.tsx`, `src/components/workspace/RestorePreview.tsx`, `src/components/settings/RepositoryDialog.tsx`, `src/components/settings/RecoverySettings.tsx`, `tests/workspace-ui.test.tsx`; extend demo/API tests. Add only a maintained Markdown renderer/parser and required sanitization support.

**Interfaces:** UI consumes Tasks 1–4 methods; no direct storage/Git access. `FileHistory({workspaceId,path?,onRestored})`, `RestorePreview({preview,onConfirm,onCancel})`; restored event refreshes shared selections/revisions without replaying stale navigation.

- [ ] Write tests `browsesTextAndBinary`, `markdownLinksListsCodeWithoutActiveHtml`, `resolvesObsidianReferences`, `searchFailureIsVisible`, `restoresFileWithPreviewAndFreshRevision`, `workspaceRestoreRequiresStrongerConfirmation`, `showsExcludedPathsAndRetentionConsequences`, `cloneDialogShowsResolvedPathAndRealJobStates`.
- [ ] Run focused tests; verify failures.
- [ ] Implement tree/search/editor/reader using shared primitives, proper dirty handling, safe link navigation and binary download/preview. Keep daily notes ordinary and preserve conflict drafts.
- [ ] Implement named snapshots/timeline/diffs, scope-specific restore, usage, exclusion policy and confirmed history purge disclosures. Label browser-only data honestly; disable host registration/clone where unavailable. Show cloning/checkpointing/failure/cancel/retry and recovery-required states.
- [ ] Verify desktop/phone complete edit→history→restore and clone→browse flows, then full tests/build; commit `[verified] feat: add file recovery and repository workspace UX` after passes.

## Task 8: Projects, Kanban and Work adoption

**Files:** modify `src/components/Projects.tsx`, `src/components/kanban/TaskBoard.tsx`, `src/components/Work.tsx`, `src/styles/styles.css`; extend `tests/shell/app.test.tsx`.

**Interfaces:** reuse `api.updateTask(task,changes)` and project-owning task/note endpoints; no new task store or execution backend.

- [ ] Write tests `inboxTasksAreNotReportedAllDone`, `projectActionsStayInPlace`, `workCompletesWithRequiredOutcome`, `simulationDoesNotCompleteTask`, `taskBriefDraftSurvivesNavigation`, `archivingOffersUndoWithoutCascade`.
- [ ] Run focused tests; verify failures.
- [ ] Replace native/custom form and confirmation controls with shared primitives, preserving task validation and project ownership. Complete selected Work task in place using existing revision-checked update; refresh linked project views. Correct misleading empty states, maintain contextual return links and keyboard alternatives to pointer-only interactions.
- [ ] Run full tests/build and desktop/390px checks; commit `[verified] feat: complete project and task workflows in place` after passes.

## Task 9: End-to-end safety and product acceptance

**Files:** create `tests/workspace-integration.test.ts`; modify `docs/guides/testing.md`, `docs/status.md`, `README.md`, relevant wiki decision/build pages; add/update design documentation from actual approved/rendered implementation.

**Interfaces:** no new product APIs; exercise real HTTP service and actual Git in generated fixture workspaces plus demo browser mode.

- [ ] Test real HTTP edit→checkpoint→external edit→preview→stale refusal→refresh→restore; restart between journal phases. Assert binary equality, unchanged native Git metadata, no changes to tasks/grants/cursors, failed disk persistence never returns protected success.
- [ ] Test clone fixture/cancel/auth-failure controls and cross-surface daily workflow in both data modes. Test browser storage migration/quota and ensure demo makes no host/remote fetch claims.
- [ ] Run `npm test`, `npm run build`; record actual counts/output. Run production HTTP auth/host/origin and download security checks against generated data, not private X.
- [ ] Inspect real rendered desktop and 390px/S25-class flows, keyboard-only operation, reduced motion, light/dark, loading/empty/error/conflict states; assert no page overflow. Run Impeccable detector once when UI is finished and address valid findings. Record physical-device and network limitations honestly.
- [ ] Update evidence/decision docs, run full gates again after changes and commit `[verified] test: verify workspace recovery and redesigned workflows`. Report exact branch/commit, verified behavior, remaining limits and request separate push approval if desired.

## Self-review

Spec coverage maps to Tasks 1–4 (general files, history, restore, privacy, repositories), Tasks 5–8 (all six surfaces, phone, motion, permissions, drafts) and Task 9 (real verification/docs). New names are defined above or in their owning task; later tasks consume them, not parallel substitutes. Failure-focused tests explicitly cover all five Review Focus classes. No code changes, installed dependencies, test passes, commits or deployment are claimed by this plan.

## Approval and execution

Design and plan must be reviewed before implementation. Recommended execution: subagent-driven, because recovery journals, Git boundaries and one-use permissions merit independent per-task review. Native execution with one final independent review is the smaller/cheaper option. Either method operates serially on shared contracts and the canonical branch; execution approval does not grant push/deploy permission.
