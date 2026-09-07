import type { CandidateLayout, CandidateLayoutOperation, CandidateOperationState } from "@/domain/design";
import type { CandidateOption } from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";

export function nextCandidateUpdatedAt(previous?: string, now = Date.now()) {
  const previousTime = previous ? Date.parse(previous) : Number.NaN;
  const nextTime = Number.isFinite(previousTime) ? Math.max(now, previousTime + 1) : now;
  return new Date(nextTime).toISOString();
}

export type CandidatePreviewPlacement = {
  operationId: string;
  placement: PlacedSpaceUnit;
  kind: LayoutOperation["kind"];
  phase: "before" | "after";
  valid: boolean;
};

export function candidateOperationStatus(candidate: CandidateLayout, operationId: string): CandidateOperationState {
  return candidate.operationStatuses?.[operationId] ?? "invalid";
}

export function isActiveCandidate(candidate: CandidateLayout | undefined): candidate is CandidateLayout {
  if (!candidate || (candidate.status !== "pending" && candidate.status !== "partially_accepted")) return false;
  return candidate.operations.some((item) => candidateOperationStatus(candidate, item.operation.id) === "pending");
}

export function resolveCandidateLayoutStatus(candidate: CandidateLayout): CandidateLayout["status"] {
  const normalized = normalizeCandidate(candidate);
  const statuses = normalized.operations.map((item) => candidateOperationStatus(normalized, item.operation.id));
  if (statuses.includes("pending")) return statuses.some((status) => status !== "pending") ? "partially_accepted" : "pending";
  if (statuses.length > 0 && statuses.every((status) => status === "accepted")) return "accepted";
  if (statuses.length > 0 && statuses.every((status) => status === "rejected")) return "rejected";
  return "completed";
}

export function normalizeCandidate(candidate: CandidateLayout): CandidateLayout {
  const operationStatuses = Object.fromEntries(candidate.operations.map((item) => [item.operation.id, candidate.operationStatuses?.[item.operation.id] ?? item.state ?? "invalid"]));
  const operationIds = new Set(candidate.operations.map((item) => item.operation.id));
  const options = candidate.options?.map((option) => ({ ...option, operationIds: option.operationIds.filter((id) => operationIds.has(id)) })).filter((option) => option.operationIds.length > 0);
  return {
    ...candidate,
    operationStatuses,
    ...(options ? { options } : {}),
    operations: candidate.operations.map((item) => ({ ...item }))
  };
}

export function candidateOptions(candidate: CandidateLayout): CandidateOption[] {
  const normalized = normalizeCandidate(candidate);
  if (normalized.options?.length) return normalized.options;
  return normalized.operations.length === 0 ? [] : [{
    optionId: "legacy-option",
    title: normalized.title,
    operationIds: normalized.operations.map((item) => item.operation.id),
    rank: 1,
    recommended: true,
    goalSatisfaction: [],
    overallScoreDelta: null,
    summary: normalized.title
  }];
}

export function candidateOptionStatus(candidate: CandidateLayout, optionId: string) {
  const option = candidateOptions(candidate).find((item) => item.optionId === optionId);
  if (!option) return "invalid" as const;
  const statuses = option.operationIds.map((operationId) => candidateOperationStatus(candidate, operationId));
  if (statuses.some((status) => status === "pending")) return statuses.some((status) => status !== "pending") ? "partially_accepted" as const : "pending" as const;
  if (statuses.every((status) => status === "accepted")) return "accepted" as const;
  if (statuses.every((status) => status === "rejected")) return "rejected" as const;
  return "completed" as const;
}

export function isCandidateOptionEvaluationFresh(candidate: CandidateLayout, option: CandidateOption) {
  if (!candidate.options?.length) return true;
  return option.evaluationRevisionId === candidate.baseRevisionId
    && option.evaluationContextFingerprint === candidate.baseContextFingerprint;
}

export function candidateOptionEvaluationState(candidate: CandidateLayout, optionId: string) {
  const option = candidateOptions(candidate).find((item) => item.optionId === optionId);
  if (!option) return "unavailable" as const;
  const status = candidateOptionStatus(candidate, optionId);
  if (status !== "pending" && status !== "partially_accepted") return "terminal" as const;
  return isCandidateOptionEvaluationFresh(candidate, option) ? "fresh" as const : "refresh_required" as const;
}

export function setCandidateOperationStatus(candidate: CandidateLayout, operationId: string, status: CandidateOperationState, validationStatus?: CandidateLayoutOperation["validationStatus"]): CandidateLayout {
  const normalized = normalizeCandidate(candidate);
  const operationStatuses = { ...normalized.operationStatuses, [operationId]: status };
  return {
    ...normalized,
    operationStatuses,
    operations: normalized.operations.map((item) => item.operation.id === operationId ? { ...item, validationStatus } : item)
  };
}

export function createCandidateLayout(input: {
  projectId: string;
  designId?: string;
  baseRevisionId: string;
  title: string;
  operations: LayoutOperation[];
  source?: CandidateLayout["source"];
  baseLayoutFingerprint?: string;
  baseContextFingerprint?: string;
  decisionProposalSnapshot?: CandidateLayout["decisionProposalSnapshot"];
  options?: CandidateOption[];
  generatedAgainstGoalSetVersionId?: string;
}): CandidateLayout {
  const now = nextCandidateUpdatedAt();
  const operationStatuses = Object.fromEntries(input.operations.map((operation) => [operation.id, "pending" as const]));
  return {
    schemaVersion: "1.3.0",
    coverageCompleteness: input.source === "ai" || input.decisionProposalSnapshot
      ? input.decisionProposalSnapshot?.schemaVersion === "1.3.0" ? "complete" : "legacy-limited"
      : undefined,
    id: `candidate-${input.projectId}-${Date.now()}`,
    projectId: input.projectId,
    designId: input.designId,
    title: input.title,
    source: input.source ?? "local-demo",
    baseRevisionId: input.baseRevisionId,
    baseLayoutFingerprint: input.baseLayoutFingerprint,
    baseContextFingerprint: input.baseContextFingerprint,
    operationStatuses,
    decisionProposalSnapshot: input.decisionProposalSnapshot,
    options: input.options,
    operations: input.operations.map((operation) => ({ operation })),
    status: "pending",
    createdAt: now,
    updatedAt: now,
    generatedAgainstGoalSetVersionId: input.generatedAgainstGoalSetVersionId
  };
}

export function revalidateCandidate(project: Project, placedUnits: PlacedSpaceUnit[], candidate: CandidateLayout): CandidateLayout {
  const normalized = normalizeCandidate(candidate);
  let next = normalized;
  let changed = false;
  for (const option of candidateOptions(normalized)) {
    let optionLayout = placedUnits;
    for (const operationId of option.operationIds) {
      const item = normalized.operations.find((entry) => entry.operation.id === operationId);
      if (!item) continue;
      const status = candidateOperationStatus(next, operationId);
      if (status !== "pending" && status !== "invalid") continue;
      const result = applyLayoutTransaction(project, optionLayout, createLayoutTransaction("Validate candidate option operation", [item.operation], "candidate"));
      if (!result.ok) {
        const current = next.operations.find((entry) => entry.operation.id === operationId);
        changed ||= status !== "invalid" || current?.validationStatus !== result.status;
        next = setCandidateOperationStatus(next, operationId, "invalid", result.status);
        continue;
      }
      optionLayout = result.placedUnits;
      const current = next.operations.find((entry) => entry.operation.id === operationId);
      changed ||= status !== "pending" || current?.validationStatus !== "valid";
      next = setCandidateOperationStatus(next, operationId, "pending", "valid");
    }
  }
  return { ...next, updatedAt: changed ? nextCandidateUpdatedAt(candidate.updatedAt) : candidate.updatedAt };
}

export function getCandidateTransaction(candidate: CandidateLayout, operationId?: string) {
  const normalized = normalizeCandidate(candidate);
  const operations = normalized.operations
    .filter((item) => candidateOperationStatus(normalized, item.operation.id) === "pending" && (!operationId || item.operation.id === operationId))
    .map((item) => item.operation);
  return createLayoutTransaction(operationId ? "Accept candidate operation" : "Accept candidate layout", operations, "candidate");
}

export function getCandidateOptionTransaction(candidate: CandidateLayout, optionId: string) {
  const normalized = normalizeCandidate(candidate);
  const option = candidateOptions(normalized).find((item) => item.optionId === optionId);
  const operationIds = new Set(option?.operationIds ?? []);
  return createLayoutTransaction("Accept candidate option", normalized.operations
    .filter((item) => operationIds.has(item.operation.id) && candidateOperationStatus(normalized, item.operation.id) === "pending")
    .map((item) => item.operation), "candidate");
}

export function projectCandidateLayout(project: Project, placedUnits: PlacedSpaceUnit[], candidate: CandidateLayout, optionId?: string): PlacedSpaceUnit[] {
  const normalized = normalizeCandidate(candidate);
  const selectedOption = candidateOptions(normalized).find((option) => option.optionId === optionId)
    ?? candidateOptions(normalized).find((option) => option.recommended)
    ?? candidateOptions(normalized)[0];
  if (normalized.options?.length && selectedOption && !isCandidateOptionEvaluationFresh(normalized, selectedOption)) return placedUnits;
  const visibleOperationIds = normalized.options?.length ? new Set(selectedOption?.operationIds ?? []) : undefined;
  let projected = placedUnits;
  for (const item of normalized.operations) {
    if (visibleOperationIds && !visibleOperationIds.has(item.operation.id)) continue;
    if (candidateOperationStatus(normalized, item.operation.id) !== "pending") continue;
    const result = applyLayoutTransaction(project, projected, createLayoutTransaction("Project candidate operation", [item.operation], "candidate"));
    if (result.ok) projected = result.placedUnits;
  }
  return projected;
}

export function getCandidatePreview(candidate: CandidateLayout, optionId?: string): CandidatePreviewPlacement[] {
  const normalized = normalizeCandidate(candidate);
  const selectedOption = candidateOptions(normalized).find((option) => option.optionId === optionId)
    ?? candidateOptions(normalized).find((option) => option.recommended)
    ?? candidateOptions(normalized)[0];
  if (normalized.options?.length && selectedOption && !isCandidateOptionEvaluationFresh(normalized, selectedOption)) return [];
  const visibleOperationIds = normalized.options?.length ? new Set(selectedOption?.operationIds ?? []) : undefined;
  return normalized.operations.flatMap<CandidatePreviewPlacement>((item) => {
    if (visibleOperationIds && !visibleOperationIds.has(item.operation.id)) return [];
    const status = candidateOperationStatus(normalized, item.operation.id);
    if (status !== "pending" && status !== "invalid") return [];
    const valid = status === "pending" && item.validationStatus === "valid";
    if (item.operation.kind === "add") return [{ operationId: item.operation.id, placement: item.operation.placement, kind: "add" as const, phase: "after" as const, valid }];
    if (item.operation.kind === "remove") return [{ operationId: item.operation.id, placement: item.operation.placement, kind: "remove" as const, phase: "before" as const, valid }];
    if (item.operation.kind === "set-locked") return [];
    return [
      { operationId: item.operation.id, placement: item.operation.before, kind: item.operation.kind, phase: "before" as const, valid },
      { operationId: item.operation.id, placement: item.operation.after, kind: item.operation.kind, phase: "after" as const, valid }
    ];
  });
}

export function candidateOperationLabel(kind: LayoutOperation["kind"]) {
  const labels: Record<LayoutOperation["kind"], string> = { add: "Add", remove: "Remove", move: "Move", rotate: "Rotate", "set-locked": "Lock" };
  return labels[kind];
}
