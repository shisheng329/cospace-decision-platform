import type { CandidateLayout, DesignVersion, SpatialAnalysisState } from "@/domain/design";
import type { CandidateOption, DecisionProposal } from "@/domain/decision";
import type { LayoutOperation, LayoutOperationStatus, LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { candidateOptions, createCandidateLayout, candidateOperationStatus, getCandidateOptionTransaction, getCandidateTransaction, isActiveCandidate, isCandidateOptionEvaluationFresh, nextCandidateUpdatedAt, normalizeCandidate, resolveCandidateLayoutStatus, revalidateCandidate, setCandidateOperationStatus } from "@/engines/candidate-layout-engine";
import { applyLayoutTransaction, createLayoutTransaction, makeLayoutOperationId } from "@/engines/layout-operation-engine";
import { LocalStorageDesignRepository } from "@/repositories";
import { DesignRevisionConflictError } from "@/repositories/local-storage/LocalStorageDesignRepository";
import { evaluateCandidateOptionAgainstCurrent, validateCandidateContext } from "@/engines/decision-engine/candidate-validation";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { fingerprintLayout } from "@/engines/decision-engine/fingerprint";
import { hydratePlacementInstanceNumbers } from "@/engines/placement-code-engine";
import { classifyRuntimeError, runtimeError, type DecisionAssistantRuntimeStage } from "@/engines/decision-engine/runtime-error";
import { recordRuntimeFailure, useRuntimeFailureStore, type RuntimeFailureScope } from "./runtime-failure-store";
import { candidateMutationBlocked, type CandidateDomainStatus, type CandidatePlanningGate } from "./candidate-planning-gate";

type P0BEditorState = {
  placedUnits: PlacedSpaceUnit[];
  nextInstanceNumberBySpaceUnitId?: Record<string, number>;
  activeLayoutId?: string;
  workingRevisionId?: string;
  candidate?: CandidateLayout;
  candidatePreviewOpen: boolean;
  canvasInteractionMode?: "select" | "place_unit" | "visibility_probe_create" | "visibility_probe_edit" | "candidate_review";
  hoveredCandidateOperationId?: string;
  focusedCandidateOptionId?: string;
  candidateRefreshStatus?: "idle" | "refreshing" | "failed";
  candidateRefreshRequestId?: string;
  candidatePlanningGate?: CandidatePlanningGate;
  lastOperationStatus: LayoutOperationStatus;
  visibilityProbes?: SpatialAnalysisState["visibilityProbes"];
  activeProbeId?: string;
  spatialAnalysisParameters?: SpatialAnalysisState["spatialAnalysisParameters"];
  executeTransaction: (project: Project, transaction: LayoutTransaction, selectedPlacedId?: string, candidate?: CandidateLayout, revisionId?: string) => LayoutOperationStatus;
};

export type CandidateCommandResult =
  | { kind: "domain"; status: CandidateDomainStatus }
  | { kind: "runtime_failure"; failureKey: string };

export function candidateCommandStatus(result: CandidateCommandResult): CandidateDomainStatus | undefined {
  return result.kind === "domain" ? result.status : undefined;
}

function domainResult(status: CandidateDomainStatus): CandidateCommandResult {
  return { kind: "domain", status };
}

function mutationIsBlocked(read: ReadState) {
  const state = read();
  return candidateMutationBlocked(state.candidatePlanningGate, state.candidate?.id);
}

type ReadState = () => P0BEditorState;
type WriteState = (patch: Partial<P0BEditorState>) => void;

let candidateRefreshSequence = 0;

function candidateRuntimeFailure(
  scope: RuntimeFailureScope,
  operationIdentity: string,
  stage: DecisionAssistantRuntimeStage,
  code: string,
  error: unknown,
  retryContext?: Parameters<typeof recordRuntimeFailure>[3]
): CandidateCommandResult {
  const classified = error instanceof Error && error.name === "DecisionAssistantRuntimeError"
    ? classifyRuntimeError(error, { requestId: operationIdentity, turnId: operationIdentity }, stage)
    : runtimeError(stage, code, { requestId: operationIdentity, turnId: operationIdentity }, { cause: error });
  const failure = recordRuntimeFailure(scope, operationIdentity, classified, retryContext);
  return { kind: "runtime_failure", failureKey: failure.failureKey };
}

function clearCandidateRuntimeFailure(scope: RuntimeFailureScope, operationIdentity: string) {
  useRuntimeFailureStore.getState().clear(scope, operationIdentity);
}

function makePlacedId(prefix: string, unitId: string) {
  return `${prefix}-${unitId}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function analysisState(read: ReadState): SpatialAnalysisState | undefined {
  const state = read();
  if (!state.visibilityProbes || !state.spatialAnalysisParameters) return undefined;
  return { visibilityProbes: state.visibilityProbes, activeProbeId: state.activeProbeId, spatialAnalysisParameters: state.spatialAnalysisParameters };
}

function persistWorkingRevision(project: Project, read: ReadState, write: WriteState) {
  const state = read();
  const repository = new LocalStorageDesignRepository();
  const design = state.activeLayoutId ? repository.getDesignRecord(state.activeLayoutId) : undefined;
  const revision = repository.saveWorkingRevision({
    projectId: project.id,
    designId: state.activeLayoutId,
    baseVersionId: design?.currentVersionId,
    placedUnits: state.placedUnits,
    analysisState: analysisState(read)
  });
  write({ workingRevisionId: revision.id });
  return revision;
}

function buildDemoOperations(project: Project, placedUnits: PlacedSpaceUnit[]) {
  const operations: LayoutOperation[] = [];
  let nextLayout = placedUnits;
  const cells = project.grid.allowedCells.length > 0 ? project.grid.allowedCells : Array.from({ length: project.grid.rows * project.grid.cols }, (_, index) => ({ row: Math.floor(index / project.grid.cols), col: index % project.grid.cols }));
  for (const unit of project.spaceUnits.slice(0, 3)) {
    for (const cell of cells) {
      const operation: LayoutOperation = { id: makeLayoutOperationId("add"), kind: "add", placement: { id: makePlacedId("candidate", unit.id), spaceUnitId: unit.id, row: cell.row, col: cell.col, rotationDeg: 0 } };
      const result = applyLayoutTransaction(project, nextLayout, createLayoutTransaction("Validate demo candidate", [operation], "candidate"));
      if (!result.ok) continue;
      operations.push(operation);
      nextLayout = result.placedUnits;
      break;
    }
    if (operations.length >= 2) break;
  }
  return operations;
}

function saveCandidateState(candidate: CandidateLayout, write: WriteState, patch: Partial<P0BEditorState>, successStatus: LayoutOperationStatus = "valid") {
  try {
    new LocalStorageDesignRepository().saveCandidate(candidate);
    write({ ...patch, candidate, lastOperationStatus: successStatus });
    return successStatus;
  } catch {
    write({ lastOperationStatus: "invalid_transaction" });
    return "invalid_transaction" as const;
  }
}

function markStale(candidate: CandidateLayout, write: WriteState) {
  const stale = { ...normalizeCandidate(candidate), status: "stale" as const, updatedAt: nextCandidateUpdatedAt(candidate.updatedAt) };
  return saveCandidateState(stale, write, {}, "stale_operation");
}

function materializeCandidateTransaction(read: ReadState, transaction: LayoutTransaction): LayoutTransaction {
  let hydration = hydratePlacementInstanceNumbers(read().placedUnits, { nextBySpaceUnitId: { ...(read().nextInstanceNumberBySpaceUnitId ?? {}) }, numberByPlacementId: {} }).state;
  const operations = transaction.operations.map((operation) => {
    if (operation.kind !== "add") return operation;
    const result = hydratePlacementInstanceNumbers([operation.placement], hydration);
    hydration = result.state;
    return { ...operation, placement: result.placedUnits[0] };
  });
  return { ...transaction, operations };
}
function pendingItems(candidate: CandidateLayout) {
  const normalized = normalizeCandidate(candidate);
  return normalized.operations.filter((item) => candidateOperationStatus(normalized, item.operation.id) === "pending");
}

function finalizeCandidate(candidate: CandidateLayout, status: CandidateLayout["status"]): CandidateLayout {
  return { ...normalizeCandidate(candidate), status, updatedAt: nextCandidateUpdatedAt(candidate.updatedAt) };
}

export function createDemoCandidateAction(project: Project, read: ReadState, write: WriteState): LayoutOperationStatus {
  try {
    const operations = buildDemoOperations(project, read().placedUnits);
    if (operations.length === 0) return "invalid_by_rule";
    const baseRevision = read().workingRevisionId ? { id: read().workingRevisionId as string } : persistWorkingRevision(project, read, write);
    const candidate = revalidateCandidate(project, read().placedUnits, createCandidateLayout({ projectId: project.id, designId: read().activeLayoutId, baseRevisionId: baseRevision.id, title: "Layout adjustment proposal", operations }));
    return saveCandidateState(candidate, write, { candidatePreviewOpen: true });
  } catch {
    write({ lastOperationStatus: "invalid_transaction" });
    return "invalid_transaction";
  }
}

function buildDecisionCandidate(project: Project, proposal: DecisionProposal, read: ReadState, write: WriteState, generatedAgainstGoalSetVersionId?: string) {
  if (proposal.projectId !== project.id || (proposal.designId && proposal.designId !== read().activeLayoutId)) return { ok: false as const, status: "not_found" as const };
  if (proposal.operations.length === 0) return { ok: false as const, status: "invalid_by_rule" as const };
  const baseRevision = read().workingRevisionId ? { id: read().workingRevisionId as string } : persistWorkingRevision(project, read, write);
  const validated = revalidateCandidate(project, read().placedUnits, createCandidateLayout({
      projectId: project.id,
      designId: read().activeLayoutId,
      baseRevisionId: baseRevision.id,
      baseLayoutFingerprint: proposal.baseLayoutFingerprint,
      baseContextFingerprint: proposal.baseContextFingerprint,
      title: proposal.summary,
      source: "ai",
      operations: proposal.operations.map((item) => item.operation),
      options: proposal.candidateOptions,
      decisionProposalSnapshot: proposal,
      generatedAgainstGoalSetVersionId
  }));
  const executableOptions = candidateOptions(validated).filter((option) => option.operationIds.every((operationId) => candidateOperationStatus(validated, operationId) === "pending"));
  const executableIds = new Set(executableOptions.flatMap((option) => option.operationIds));
  const executableOperations = validated.operations.filter((item) => executableIds.has(item.operation.id)).map((item) => item.operation);
  if (executableOperations.length === 0) return { ok: false as const, status: "invalid_transaction" as const };
  const candidate = executableOperations.length === validated.operations.length ? validated : createCandidateLayout({
      projectId: validated.projectId,
      designId: validated.designId,
      baseRevisionId: validated.baseRevisionId,
      baseLayoutFingerprint: validated.baseLayoutFingerprint,
      baseContextFingerprint: validated.baseContextFingerprint,
      title: validated.title,
      source: validated.source,
      operations: executableOperations,
      options: executableOptions,
      decisionProposalSnapshot: validated.decisionProposalSnapshot,
      generatedAgainstGoalSetVersionId: validated.generatedAgainstGoalSetVersionId
  });
  return { ok: true as const, candidate };
}

export type DecisionCandidateActionResult = {
  command: CandidateCommandResult;
  status: LayoutOperationStatus;
};

export function createDecisionCandidateActionDetailed(project: Project, proposal: DecisionProposal, read: ReadState, write: WriteState, generatedAgainstGoalSetVersionId?: string): DecisionCandidateActionResult {
  let prepared: ReturnType<typeof buildDecisionCandidate>;
  try {
    prepared = buildDecisionCandidate(project, proposal, read, write, generatedAgainstGoalSetVersionId);
  } catch (error) {
    const command = candidateRuntimeFailure("candidate_create", proposal.proposalId, "candidate_materialization", "candidate_invalid", error, { proposalId: proposal.proposalId });
    return { status: read().lastOperationStatus, command };
  }
  if (!prepared.ok) return { status: prepared.status, command: { kind: "domain", status: prepared.status } };
  try {
    new LocalStorageDesignRepository().saveCandidate(prepared.candidate);
    write({ candidate: prepared.candidate, candidatePreviewOpen: true, lastOperationStatus: "valid" });
    clearCandidateRuntimeFailure("candidate_create", proposal.proposalId);
    return { status: "valid", command: { kind: "domain", status: "valid" } };
  } catch (error) {
    const command = candidateRuntimeFailure("candidate_create", proposal.proposalId, "candidate_persistence", "candidate_write_failed", error, { proposalId: proposal.proposalId });
    return { status: read().lastOperationStatus, command };
  }
}

export function createDecisionCandidateAction(project: Project, proposal: DecisionProposal, read: ReadState, write: WriteState, generatedAgainstGoalSetVersionId?: string): LayoutOperationStatus {
  return createDecisionCandidateActionDetailed(project, proposal, read, write, generatedAgainstGoalSetVersionId).status;
}

type PreparedCandidateCommit = {
  ok: true;
  candidate: CandidateLayout;
  materialized: LayoutTransaction;
  nextLayout: PlacedSpaceUnit[];
  revisionId: string;
  sourceCandidateId: string;
  sourceCandidateUpdatedAt: string;
  sourceWorkingRevisionId?: string;
} | {
  ok: false;
  status: LayoutOperationStatus;
  candidate?: CandidateLayout;
};

function makeCandidateRevisionId(project: Project, read: ReadState) {
  const state = read();
  return `revision-${project.id}-${state.activeLayoutId ?? "draft"}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function prepareSingleCandidateCommit(project: Project, operationId: string, read: ReadState): PreparedCandidateCommit {
  const candidate = read().candidate;
  if (!candidate) return { ok: false, status: "not_found" };
  const normalized = normalizeCandidate(candidate);
  const transaction = getCandidateTransaction(normalized, operationId);
  if (transaction.operations.length !== 1) return { ok: false, status: "invalid_transaction" };
  const materialized = materializeCandidateTransaction(read, transaction);
  const result = applyLayoutTransaction(project, read().placedUnits, materialized);
  if (!result.ok) return { ok: false, status: result.status };
  const revisionId = makeCandidateRevisionId(project, read);
  let accepted = setCandidateOperationStatus(normalized, operationId, "accepted", "valid");
  const committedOperation = materialized.operations[0];
  accepted = {
    ...accepted,
    operations: accepted.operations.map((item) => item.operation.id === operationId && committedOperation ? { ...item, operation: committedOperation } : item),
    baseRevisionId: revisionId,
    lastAppliedRevisionId: revisionId
  };
  const next = revalidateCandidate(project, result.placedUnits, accepted);
  const remaining = pendingItems(next);
  return {
    ok: true,
    candidate: finalizeCandidate(next, remaining.length > 0 ? "partially_accepted" : resolveCandidateLayoutStatus(next)),
    materialized,
    nextLayout: result.placedUnits,
    revisionId,
    sourceCandidateId: normalized.id,
    sourceCandidateUpdatedAt: normalized.updatedAt,
    sourceWorkingRevisionId: read().workingRevisionId
  };
}

function prepareAllCandidateCommit(project: Project, read: ReadState): PreparedCandidateCommit {
  const candidate = read().candidate;
  if (!candidate) return { ok: false, status: "not_found" };
  const normalized = normalizeCandidate(candidate);
  const validated = revalidateCandidate(project, read().placedUnits, normalized);
  const transaction = getCandidateTransaction(validated);
  if (transaction.operations.length === 0) return { ok: false, status: "invalid_transaction", candidate: finalizeCandidate(validated, resolveCandidateLayoutStatus(validated)) };
  const materialized = materializeCandidateTransaction(read, transaction);
  const result = applyLayoutTransaction(project, read().placedUnits, materialized);
  if (!result.ok) return { ok: false, status: result.status };
  const revisionId = makeCandidateRevisionId(project, read);
  let accepted = validated;
  const committedById = new Map(materialized.operations.map((operation) => [operation.id, operation]));
  accepted = {
    ...accepted,
    operations: accepted.operations.map((item) => committedById.get(item.operation.id) ? { ...item, operation: committedById.get(item.operation.id) as typeof item.operation } : item),
    baseRevisionId: revisionId,
    lastAppliedRevisionId: revisionId
  };
  for (const item of validated.operations) {
    if (candidateOperationStatus(accepted, item.operation.id) === "pending") accepted = setCandidateOperationStatus(accepted, item.operation.id, "accepted", "valid");
  }
  return {
    ok: true,
    candidate: finalizeCandidate(accepted, resolveCandidateLayoutStatus(accepted)),
    materialized,
    nextLayout: result.placedUnits,
    revisionId,
    sourceCandidateId: normalized.id,
    sourceCandidateUpdatedAt: normalized.updatedAt,
    sourceWorkingRevisionId: read().workingRevisionId
  };
}

function prepareCandidateOptionCommit(project: Project, optionId: string, read: ReadState): PreparedCandidateCommit {
  const candidate = read().candidate;
  if (!candidate) return { ok: false, status: "not_found" };
  const normalized = normalizeCandidate(candidate);
  const selectedOption = candidateOptions(normalized).find((option) => option.optionId === optionId);
  if (!selectedOption) return { ok: false, status: "not_found" };
  const transaction = getCandidateOptionTransaction(normalized, optionId);
  if (transaction.operations.length !== selectedOption.operationIds.length) return { ok: false, status: "invalid_transaction" };
  const materialized = materializeCandidateTransaction(read, transaction);
  const result = applyLayoutTransaction(project, read().placedUnits, materialized);
  if (!result.ok) return { ok: false, status: result.status };
  const revisionId = makeCandidateRevisionId(project, read);
  const selectedIds = new Set(selectedOption.operationIds);
  const alternativeOperationIds = new Set(candidateOptions(normalized)
    .filter((option) => selectedOption.alternativeGroupId && option.alternativeGroupId === selectedOption.alternativeGroupId && option.optionId !== selectedOption.optionId)
    .flatMap((option) => option.operationIds));
  const committedById = new Map(materialized.operations.map((operation) => [operation.id, operation]));
  let next: CandidateLayout = {
    ...normalized,
    baseRevisionId: revisionId,
    lastAppliedRevisionId: revisionId,
    operationStatusReasons: { ...normalized.operationStatusReasons },
    operations: normalized.operations.map((item) => committedById.has(item.operation.id)
      ? { ...item, operation: committedById.get(item.operation.id) as typeof item.operation, validationStatus: "valid" }
      : item)
  };
  for (const item of next.operations) {
    const status = candidateOperationStatus(next, item.operation.id);
    if (status !== "pending" && status !== "invalid") continue;
    if (selectedIds.has(item.operation.id)) {
      next = setCandidateOperationStatus(next, item.operation.id, "accepted", "valid");
    } else if (alternativeOperationIds.has(item.operation.id)) {
      next = setCandidateOperationStatus(next, item.operation.id, "rejected", item.validationStatus);
      next = { ...next, operationStatusReasons: { ...next.operationStatusReasons, [item.operation.id]: "alternative_not_selected" } };
    }
  }
  return {
    ok: true,
    candidate: finalizeCandidate(next, resolveCandidateLayoutStatus(next)),
    materialized,
    nextLayout: result.placedUnits,
    revisionId,
    sourceCandidateId: normalized.id,
    sourceCandidateUpdatedAt: normalized.updatedAt,
    sourceWorkingRevisionId: read().workingRevisionId
  };
}

function writeCommittedCandidate(prepared: PreparedCandidateCommit & { ok: true }, _read: ReadState, write: WriteState) {
  const active = isActiveCandidate(prepared.candidate);
  write({ candidate: prepared.candidate, candidatePreviewOpen: active, lastOperationStatus: "valid", ...(active ? {} : { canvasInteractionMode: "select", hoveredCandidateOperationId: undefined, focusedCandidateOptionId: undefined }) });
}

async function commitPreparedCandidateWithFingerprint(project: Project, prepared: PreparedCandidateCommit & { ok: true }, read: ReadState, write: WriteState): Promise<LayoutOperationStatus> {
  const state = read();
  const identity = { requestId: prepared.sourceCandidateId, turnId: prepared.sourceCandidateId };
  let bundle: Awaited<ReturnType<typeof buildDecisionContext>>;
  try {
    const baseline = prepared.candidate.decisionProposalSnapshot?.requestBaseline;
    bundle = await buildDecisionContext({ project, placedUnits: prepared.nextLayout, workingRevisionId: prepared.revisionId, designId: state.activeLayoutId, analysisState: analysisState(read), selectedPlacementId: baseline?.selectedPlacementId, selectedSpaceUnitId: baseline?.selectedSpaceUnitId });
  } catch (error) {
    throw runtimeError("context_build", "candidate_context_rebuild_failed", identity, { cause: error });
  }
  let layoutFingerprint: string;
  try {
    layoutFingerprint = await fingerprintLayout(bundle.context);
  } catch (error) {
    throw runtimeError("fingerprint", "candidate_fingerprint_failed", identity, { cause: error });
  }
  const current = read();
  if (mutationIsBlocked(read)) return "stale_operation";
  if (current.candidate?.id !== prepared.sourceCandidateId || current.candidate.updatedAt !== prepared.sourceCandidateUpdatedAt || current.workingRevisionId !== prepared.sourceWorkingRevisionId) return markStale(current.candidate ?? { ...prepared.candidate, updatedAt: prepared.sourceCandidateUpdatedAt }, write);
  const candidate = { ...prepared.candidate, baseLayoutFingerprint: layoutFingerprint, baseContextFingerprint: bundle.contextFingerprint, updatedAt: nextCandidateUpdatedAt(prepared.sourceCandidateUpdatedAt) };
  const status = read().executeTransaction(project, prepared.materialized, undefined, candidate, prepared.revisionId);
  if (status === "valid") writeCommittedCandidate({ ...prepared, candidate }, read, write);
  return status;
}
export function acceptCandidateOperationAction(project: Project, operationId: string, read: ReadState, write: WriteState): CandidateDomainStatus {
  if (mutationIsBlocked(read)) return "candidate_operation_locked";
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  const normalized = normalizeCandidate(candidate);
  if (normalized.status === "stale" || normalized.baseRevisionId !== read().workingRevisionId) return markStale(normalized, write);
  try {
    const prepared = prepareSingleCandidateCommit(project, operationId, read);
    if (!prepared.ok) return prepared.status;
    const status = read().executeTransaction(project, prepared.materialized, undefined, prepared.candidate, prepared.revisionId);
    if (status === "valid") writeCommittedCandidate(prepared, read, write);
    return status;
  } catch {
    write({ lastOperationStatus: "invalid_transaction" });
    return "invalid_transaction";
  }
}

export async function acceptCandidateOperationActionAsync(project: Project, operationId: string, read: ReadState, write: WriteState): Promise<CandidateCommandResult> {
  if (mutationIsBlocked(read)) return domainResult("candidate_operation_locked");
  const candidate = read().candidate;
  if (!candidate) return domainResult("not_found");
  const state = read();
  try {
    const validation = await validateCandidateContext({ project, candidate, placedUnits: state.placedUnits, workingRevisionId: state.workingRevisionId ?? `draft-${project.id}`, designId: state.activeLayoutId, analysisState: analysisState(read) });
    const currentCandidate = read().candidate;
    if (!validation.ok || currentCandidate?.id !== candidate.id || currentCandidate.updatedAt !== candidate.updatedAt) return domainResult(markStale(candidate, write));
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", operationId, "context_build", "candidate_context_failed", error, { candidateId: candidate.id, operationId });
  }
  try {
    const prepared = prepareSingleCandidateCommit(project, operationId, read);
    if (!prepared.ok) return domainResult(prepared.status);
    const status = await commitPreparedCandidateWithFingerprint(project, prepared, read, write);
    if (status === "invalid_transaction") return candidateRuntimeFailure("candidate_accept", operationId, "candidate_persistence", "candidate_commit_failed", new Error("Candidate commit failed"), { candidateId: candidate.id, operationId });
    clearCandidateRuntimeFailure("candidate_accept", operationId);
    return domainResult(status);
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", operationId, "candidate_materialization", "candidate_materialization_failed", error, { candidateId: candidate.id, operationId });
  }
}

export async function acceptAllCandidateOperationsActionAsync(project: Project, read: ReadState, write: WriteState): Promise<CandidateCommandResult> {
  if (mutationIsBlocked(read)) return domainResult("candidate_operation_locked");
  const candidate = read().candidate;
  if (!candidate) return domainResult("not_found");
  const state = read();
  try {
    const validation = await validateCandidateContext({ project, candidate, placedUnits: state.placedUnits, workingRevisionId: state.workingRevisionId ?? `draft-${project.id}`, designId: state.activeLayoutId, analysisState: analysisState(read) });
    const currentCandidate = read().candidate;
    if (!validation.ok || currentCandidate?.id !== candidate.id || currentCandidate.updatedAt !== candidate.updatedAt) return domainResult(markStale(candidate, write));
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", candidate.id, "context_build", "candidate_context_failed", error, { candidateId: candidate.id });
  }
  let prepared: PreparedCandidateCommit;
  try {
    prepared = prepareAllCandidateCommit(project, read);
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", candidate.id, "candidate_materialization", "candidate_materialization_failed", error, { candidateId: candidate.id });
  }
  if (!prepared.ok) {
    if (prepared.candidate) {
      const persisted = saveCandidateState(prepared.candidate, write, {}, prepared.status);
      if (persisted === "invalid_transaction") return candidateRuntimeFailure("candidate_accept", candidate.id, "candidate_persistence", "candidate_write_failed", new Error("Candidate write failed"), { candidateId: candidate.id });
    }
    return domainResult(prepared.status);
  }
  try {
    const status = await commitPreparedCandidateWithFingerprint(project, prepared, read, write);
    if (status === "invalid_transaction") return candidateRuntimeFailure("candidate_accept", candidate.id, "candidate_persistence", "candidate_commit_failed", new Error("Candidate commit failed"), { candidateId: candidate.id });
    clearCandidateRuntimeFailure("candidate_accept", candidate.id);
    return domainResult(status);
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", candidate.id, "candidate_materialization", "candidate_accept_failed", error, { candidateId: candidate.id });
  }
}

export async function refreshRemainingCandidateOptionsActionAsync(project: Project, read: ReadState, write: WriteState): Promise<CandidateCommandResult> {
  if (mutationIsBlocked(read)) return domainResult("candidate_operation_locked");
  const source = read().candidate;
  if (!source) return domainResult("not_found");
  const goalSet = source.decisionProposalSnapshot?.groundedGoalSet;
  if (!goalSet || !source.options?.length) {
    write({ candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
    return domainResult("valid");
  }
  if (source.baseRevisionId !== read().workingRevisionId) return domainResult(markStale(source, write));
  const refreshRequestId = `candidate-refresh-${++candidateRefreshSequence}`;
  write({ candidateRefreshStatus: "refreshing", candidateRefreshRequestId: refreshRequestId });
  const sourceBaseRevisionId = source.baseRevisionId;
  const sourceBaseFingerprint = source.baseContextFingerprint;
  const sourceUpdatedAt = source.updatedAt;
  const state = read();
  try {
    let next = revalidateCandidate(project, state.placedUnits, source);
    const refreshedOptions = new Map<string, CandidateOption>();
    const utilities = new Map<string, number>();
    for (const option of candidateOptions(next)) {
      if (!option.operationIds.every((operationId) => candidateOperationStatus(next, operationId) === "pending")) continue;
      if (isCandidateOptionEvaluationFresh(next, option)) {
        utilities.set(option.optionId, option.goalSatisfaction
          .filter((goal) => goal.priority === "primary" && goal.support === "drives-planning")
          .reduce((sum, goal) => sum + goal.normalizedDelta, 0));
        continue;
      }
      const current = read();
      if (current.candidate?.id !== source.id
        || current.candidate.updatedAt !== sourceUpdatedAt
        || current.candidate.baseRevisionId !== sourceBaseRevisionId
        || current.candidate.baseContextFingerprint !== sourceBaseFingerprint
        || current.candidateRefreshRequestId !== refreshRequestId
        || candidateMutationBlocked(current.candidatePlanningGate, current.candidate?.id)) {
        if (current.candidateRefreshRequestId === refreshRequestId) write({ candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
        return domainResult("stale_operation");
      }
      const result = await evaluateCandidateOptionAgainstCurrent({
        project,
        candidate: next,
        option,
        goalSet,
        placedUnits: state.placedUnits,
        workingRevisionId: sourceBaseRevisionId,
        designId: state.activeLayoutId,
        analysisState: analysisState(read)
      });
      const afterEvaluation = read();
      if (afterEvaluation.candidate?.id !== source.id
        || afterEvaluation.candidate.updatedAt !== sourceUpdatedAt
        || afterEvaluation.candidate.baseRevisionId !== sourceBaseRevisionId
        || afterEvaluation.candidate.baseContextFingerprint !== sourceBaseFingerprint
        || afterEvaluation.candidateRefreshRequestId !== refreshRequestId
        || candidateMutationBlocked(afterEvaluation.candidatePlanningGate, afterEvaluation.candidate?.id)) {
        if (afterEvaluation.candidateRefreshRequestId === refreshRequestId) write({ candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
        return domainResult("stale_operation");
      }
      if (!result.structurallyValid) {
        for (const operationId of option.operationIds) {
          if (candidateOperationStatus(next, operationId) === "pending") next = setCandidateOperationStatus(next, operationId, "invalid", result.status);
          next = { ...next, operationStatusReasons: { ...next.operationStatusReasons, [operationId]: "runtime_conflict" } };
        }
        continue;
      }
      if (result.current.contextFingerprint !== sourceBaseFingerprint) {
        const status = markStale(source, write);
        write({ candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
        return domainResult(status);
      }
      if (!result.policy.recommendationEligible) {
        for (const operationId of option.operationIds) {
          if (candidateOperationStatus(next, operationId) === "pending") next = setCandidateOperationStatus(next, operationId, "rejected", "valid");
          next = { ...next, operationStatusReasons: { ...next.operationStatusReasons, [operationId]: "no_longer_recommended" } };
        }
        continue;
      }
      const refreshed = {
        ...option,
        evaluationRevisionId: sourceBaseRevisionId,
        evaluationContextFingerprint: sourceBaseFingerprint,
        goalSatisfaction: result.goalSatisfaction,
        overallScoreDelta: result.overallScoreDelta,
        summary: result.policy.hasTradeoff ? "方案仍有正向综合收益，但存在目标权衡。" : "方案在最新布局上仍能改善主要目标。"
      };
      refreshedOptions.set(option.optionId, refreshed);
      utilities.set(option.optionId, result.policy.primaryUtility);
    }
    const rankedPending = candidateOptions(next)
      .filter((option) => option.operationIds.every((operationId) => candidateOperationStatus(next, operationId) === "pending"))
      .filter((option) => refreshedOptions.has(option.optionId) || isCandidateOptionEvaluationFresh(next, option))
      .sort((left, right) => (utilities.get(right.optionId) ?? Number.NEGATIVE_INFINITY) - (utilities.get(left.optionId) ?? Number.NEGATIVE_INFINITY) || left.optionId.localeCompare(right.optionId));
    const rankById = new Map(rankedPending.map((option, index) => [option.optionId, index + 1]));
    const recommendedId = rankedPending[0]?.optionId;
    next = {
      ...next,
      options: candidateOptions(next).map((option) => {
        const refreshed = refreshedOptions.get(option.optionId) ?? option;
        const rank = rankById.get(option.optionId);
        return { ...refreshed, ...(rank ? { rank } : {}), recommended: option.optionId === recommendedId };
      }),
      status: resolveCandidateLayoutStatus(next),
      updatedAt: nextCandidateUpdatedAt(sourceUpdatedAt)
    };
    const current = read();
    if (current.candidate?.id !== source.id
      || current.candidate.updatedAt !== sourceUpdatedAt
      || current.candidate.baseRevisionId !== sourceBaseRevisionId
      || current.candidate.baseContextFingerprint !== sourceBaseFingerprint
      || current.candidateRefreshRequestId !== refreshRequestId
      || candidateMutationBlocked(current.candidatePlanningGate, current.candidate?.id)) {
      if (current.candidateRefreshRequestId === refreshRequestId) write({ candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
      return domainResult("stale_operation");
    }
    new LocalStorageDesignRepository().compareAndSwapCandidate({
      candidateId: source.id,
      expectedUpdatedAt: sourceUpdatedAt,
      expectedBaseRevisionId: sourceBaseRevisionId,
      expectedBaseContextFingerprint: sourceBaseFingerprint,
      candidate: next
    });
    const active = isActiveCandidate(next);
    write({ candidate: next, candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined, candidatePreviewOpen: active, ...(active ? {} : { canvasInteractionMode: "select", hoveredCandidateOperationId: undefined, focusedCandidateOptionId: undefined }) });
    clearCandidateRuntimeFailure("candidate_refresh", source.id);
    return domainResult("valid");
  } catch (error) {
    const current = read();
    if (current.candidateRefreshRequestId !== refreshRequestId
      || current.candidate?.id !== source.id
      || candidateMutationBlocked(current.candidatePlanningGate, current.candidate?.id)) {
      return domainResult("stale_operation");
    }
    write({ candidateRefreshStatus: "failed", candidateRefreshRequestId: undefined });
    return candidateRuntimeFailure("candidate_refresh", source.id, "candidate_persistence", "candidate_refresh_failed", error, { candidateId: source.id });
  }
}

export async function acceptCandidateOptionActionAsync(project: Project, optionId: string, read: ReadState, write: WriteState): Promise<CandidateCommandResult> {
  if (mutationIsBlocked(read)) return domainResult("candidate_operation_locked");
  const candidate = read().candidate;
  if (!candidate) return domainResult("not_found");
  const selectedOption = candidateOptions(candidate).find((option) => option.optionId === optionId);
  if (!selectedOption) return domainResult("not_found");
  if (!isCandidateOptionEvaluationFresh(candidate, selectedOption)) return domainResult("stale_operation");
  const state = read();
  try {
    const validation = await validateCandidateContext({ project, candidate, placedUnits: state.placedUnits, workingRevisionId: state.workingRevisionId ?? `draft-${project.id}`, designId: state.activeLayoutId, analysisState: analysisState(read) });
    const currentCandidate = read().candidate;
    if (!validation.ok || currentCandidate?.id !== candidate.id || currentCandidate.updatedAt !== candidate.updatedAt) return domainResult(markStale(candidate, write));
    const prepared = prepareCandidateOptionCommit(project, optionId, read);
    if (!prepared.ok) return domainResult(prepared.status);
    const status = await commitPreparedCandidateWithFingerprint(project, prepared, read, write);
    if (status === "valid") void refreshRemainingCandidateOptionsActionAsync(project, read, write);
    if (status === "invalid_transaction") return candidateRuntimeFailure("candidate_accept", optionId, "candidate_persistence", "candidate_commit_failed", new Error("Candidate commit failed"), { candidateId: candidate.id, optionId });
    clearCandidateRuntimeFailure("candidate_accept", optionId);
    return domainResult(status);
  } catch (error) {
    return candidateRuntimeFailure("candidate_accept", optionId, "candidate_materialization", "candidate_option_failed", error, { candidateId: candidate.id, optionId });
  }
}

export function replaceDecisionCandidateActionDetailed(project: Project, proposal: DecisionProposal, read: ReadState, write: WriteState, expectedGate?: Extract<CandidatePlanningGate, { phase: "pending_replacement" }>, generatedAgainstGoalSetVersionId?: string): DecisionCandidateActionResult {
  const current = read().candidate;
  if (!current || !isActiveCandidate(current)) return createDecisionCandidateActionDetailed(project, proposal, read, write, generatedAgainstGoalSetVersionId);
  if (!expectedGate
    || expectedGate.candidateId !== current.id
    || expectedGate.expectedCandidateUpdatedAt !== current.updatedAt
    || expectedGate.workingRevisionId !== read().workingRevisionId
    || current.baseRevisionId !== expectedGate.expectedCandidateBaseRevisionId
    || current.baseContextFingerprint !== expectedGate.expectedCandidateContextFingerprint
    || proposal.baseRevisionId !== expectedGate.workingRevisionId
    || proposal.baseContextFingerprint !== expectedGate.contextFingerprint
    || proposal.requestBaseline.contextFingerprint !== expectedGate.contextFingerprint) {
    return { status: "stale_operation", command: domainResult("stale_operation") };
  }
  let prepared: ReturnType<typeof buildDecisionCandidate>;
  try {
    prepared = buildDecisionCandidate(project, proposal, read, write, generatedAgainstGoalSetVersionId);
  } catch (error) {
    const command = candidateRuntimeFailure("candidate_replace", current.id, "candidate_materialization", "candidate_replace_invalid", error, { candidateId: current.id, proposalId: proposal.proposalId });
    return { status: read().lastOperationStatus, command };
  }
  if (!prepared.ok) return { status: prepared.status, command: domainResult(prepared.status) };
  try {
    const replacement = new LocalStorageDesignRepository().replaceActiveCandidate({
      currentCandidateId: current.id,
      expectedUpdatedAt: expectedGate.expectedCandidateUpdatedAt,
      expectedBaseRevisionId: expectedGate.expectedCandidateBaseRevisionId,
      expectedBaseContextFingerprint: expectedGate.expectedCandidateContextFingerprint,
      nextCandidate: prepared.candidate
    });
    write({ candidate: replacement.current, candidatePreviewOpen: true, canvasInteractionMode: "candidate_review", hoveredCandidateOperationId: undefined, focusedCandidateOptionId: undefined, lastOperationStatus: "valid" });
    clearCandidateRuntimeFailure("candidate_replace", current.id);
    return { status: "valid", command: domainResult("valid") };
  } catch (error) {
    if (error instanceof DesignRevisionConflictError) {
      return { status: "stale_operation", command: domainResult("stale_operation") };
    }
    const command = candidateRuntimeFailure("candidate_replace", current.id, "candidate_persistence", "candidate_replace_write_failed", error, { candidateId: current.id, proposalId: proposal.proposalId });
    return { status: read().lastOperationStatus, command };
  }
}

export function replaceDecisionCandidateAction(project: Project, proposal: DecisionProposal, read: ReadState, write: WriteState, generatedAgainstGoalSetVersionId?: string): LayoutOperationStatus {
  return replaceDecisionCandidateActionDetailed(project, proposal, read, write, undefined, generatedAgainstGoalSetVersionId).status;
}
export function rejectCandidateOperationAction(project: Project, operationId: string, read: ReadState, write: WriteState): CandidateDomainStatus {
  if (mutationIsBlocked(read)) return "candidate_operation_locked";
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  const normalized = normalizeCandidate(candidate);
  if (normalized.status === "stale" || normalized.baseRevisionId !== read().workingRevisionId) return markStale(normalized, write);
  const rejected = setCandidateOperationStatus(normalized, operationId, "rejected");
  const next = revalidateCandidate(project, read().placedUnits, rejected);
  const remaining = pendingItems(next);
  const finalCandidate = finalizeCandidate(next, resolveCandidateLayoutStatus(next));
  return saveCandidateState(finalCandidate, write, { candidatePreviewOpen: remaining.length > 0, ...(remaining.length > 0 ? {} : { canvasInteractionMode: "select", hoveredCandidateOperationId: undefined }) });
}

export function acceptAllCandidateOperationsAction(project: Project, read: ReadState, write: WriteState): CandidateDomainStatus {
  if (mutationIsBlocked(read)) return "candidate_operation_locked";
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  const normalized = normalizeCandidate(candidate);
  if (normalized.status === "stale" || normalized.baseRevisionId !== read().workingRevisionId) return markStale(normalized, write);
  try {
    const prepared = prepareAllCandidateCommit(project, read);
    if (!prepared.ok) {
      if (prepared.candidate) {
        const persisted = saveCandidateState(prepared.candidate, write, {}, prepared.status);
        if (persisted === "invalid_transaction") return persisted;
      }
      return prepared.status;
    }
    const status = read().executeTransaction(project, prepared.materialized, undefined, prepared.candidate, prepared.revisionId);
    if (status === "valid") writeCommittedCandidate(prepared, read, write);
    return status;
  } catch {
    write({ lastOperationStatus: "invalid_transaction" });
    return "invalid_transaction";
  }
}

export function rejectCandidateAction(read: ReadState, write: WriteState): CandidateDomainStatus {
  if (mutationIsBlocked(read)) return "candidate_operation_locked";
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  let rejected = normalizeCandidate(candidate);
  for (const item of rejected.operations) {
    const status = candidateOperationStatus(rejected, item.operation.id);
    if (status === "pending" || status === "invalid") rejected = setCandidateOperationStatus(rejected, item.operation.id, "rejected");
  }
  const finalCandidate = finalizeCandidate(rejected, resolveCandidateLayoutStatus(rejected));
  return saveCandidateState(finalCandidate, write, { candidatePreviewOpen: false, canvasInteractionMode: "select", hoveredCandidateOperationId: undefined });
}

export function restoreDesignVersionAction(project: Project, version: DesignVersion, read: ReadState, write: WriteState): LayoutOperationStatus {
  const designId = read().activeLayoutId;
  if (!designId || version.designId !== designId) return "not_found";
  const operations: LayoutOperation[] = [];
  read().placedUnits.forEach((placement) => {
    let removable = placement;
    if (placement.locked) {
      removable = { ...placement, locked: false };
      operations.push({ id: makeLayoutOperationId("set-locked"), kind: "set-locked", before: placement, after: removable });
    }
    operations.push({ id: makeLayoutOperationId("remove"), kind: "remove", placement: removable });
  });
  version.placedUnits.forEach((placement) => operations.push({ id: makeLayoutOperationId("add"), kind: "add", placement: { ...placement } }));
  const status = operations.length === 0 ? "valid" : read().executeTransaction(project, createLayoutTransaction("Restore design version", operations, "restore"));
  if (status !== "valid") return status;
  new LocalStorageDesignRepository().restoreVersion(designId, version.id);
  const restoredAnalysisState = version.analysisState ?? {
    visibilityProbes: [],
    activeProbeId: undefined,
    spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } }
  };
  write({ visibilityProbes: restoredAnalysisState.visibilityProbes.map((probe) => ({ ...probe })), activeProbeId: restoredAnalysisState.activeProbeId, spatialAnalysisParameters: { sunlight: { ...restoredAnalysisState.spatialAnalysisParameters.sunlight }, wind: { ...restoredAnalysisState.spatialAnalysisParameters.wind }, visibility: { ...restoredAnalysisState.spatialAnalysisParameters.visibility } } });
  const revision = persistWorkingRevision(project, read, write);
  write({ activeLayoutId: designId, workingRevisionId: revision.id, candidate: undefined, candidatePreviewOpen: false });
  return "valid";
}
