import type { CandidateLayout, CandidateLayoutOperation, CandidateOperationState } from "@/domain/design";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";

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
  return {
    ...candidate,
    operationStatuses,
    operations: candidate.operations.map((item) => ({ ...item }))
  };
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
}): CandidateLayout {
  const now = new Date().toISOString();
  const operationStatuses = Object.fromEntries(input.operations.map((operation) => [operation.id, "pending" as const]));
  return {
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
    operations: input.operations.map((operation) => ({ operation })),
    status: "pending",
    createdAt: now,
    updatedAt: now
  };
}

export function revalidateCandidate(project: Project, placedUnits: PlacedSpaceUnit[], candidate: CandidateLayout): CandidateLayout {
  const normalized = normalizeCandidate(candidate);
  let nextLayout = placedUnits;
  let next = normalized;
  let changed = false;
  for (const item of normalized.operations) {
    const status = candidateOperationStatus(next, item.operation.id);
    if (status !== "pending" && status !== "invalid") continue;
    const result = applyLayoutTransaction(project, nextLayout, createLayoutTransaction("Validate candidate operation", [item.operation], "candidate"));
    if (!result.ok) {
      const current = next.operations.find((entry) => entry.operation.id === item.operation.id);
      changed ||= status !== "invalid" || current?.validationStatus !== result.status;
      next = setCandidateOperationStatus(next, item.operation.id, "invalid", result.status);
      continue;
    }
    nextLayout = result.placedUnits;
    const current = next.operations.find((entry) => entry.operation.id === item.operation.id);
    changed ||= status !== "pending" || current?.validationStatus !== "valid";
    next = setCandidateOperationStatus(next, item.operation.id, "pending", "valid");
  }
  return { ...next, updatedAt: changed ? new Date().toISOString() : candidate.updatedAt };
}

export function getCandidateTransaction(candidate: CandidateLayout, operationId?: string) {
  const normalized = normalizeCandidate(candidate);
  const operations = normalized.operations
    .filter((item) => candidateOperationStatus(normalized, item.operation.id) === "pending" && (!operationId || item.operation.id === operationId))
    .map((item) => item.operation);
  return createLayoutTransaction(operationId ? "Accept candidate operation" : "Accept candidate layout", operations, "candidate");
}

export function projectCandidateLayout(project: Project, placedUnits: PlacedSpaceUnit[], candidate: CandidateLayout): PlacedSpaceUnit[] {
  const normalized = normalizeCandidate(candidate);
  let projected = placedUnits;
  for (const item of normalized.operations) {
    if (candidateOperationStatus(normalized, item.operation.id) !== "pending") continue;
    const result = applyLayoutTransaction(project, projected, createLayoutTransaction("Project candidate operation", [item.operation], "candidate"));
    if (result.ok) projected = result.placedUnits;
  }
  return projected;
}

export function getCandidatePreview(candidate: CandidateLayout): CandidatePreviewPlacement[] {
  const normalized = normalizeCandidate(candidate);
  return normalized.operations.flatMap<CandidatePreviewPlacement>((item) => {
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
