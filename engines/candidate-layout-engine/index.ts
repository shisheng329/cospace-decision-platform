import type { CandidateLayout, CandidateLayoutOperation } from "@/domain/design";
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

export function createCandidateLayout(input: {
  projectId: string;
  designId?: string;
  baseRevisionId: string;
  title: string;
  operations: LayoutOperation[];
  source?: CandidateLayout["source"];
}): CandidateLayout {
  const now = new Date().toISOString();
  return {
    id: `candidate-${input.projectId}-${Date.now()}`,
    projectId: input.projectId,
    designId: input.designId,
    title: input.title,
    source: input.source ?? "local-demo",
    baseRevisionId: input.baseRevisionId,
    operations: input.operations.map((operation) => ({ operation, state: "pending" })),
    status: "pending",
    createdAt: now,
    updatedAt: now
  };
}

export function revalidateCandidate(
  project: Project,
  placedUnits: PlacedSpaceUnit[],
  candidate: CandidateLayout
): CandidateLayout {
  let nextLayout = placedUnits;
  const operations = candidate.operations.map((item): CandidateLayoutOperation => {
    if (item.state !== "pending" && item.state !== "invalid") return item;
    const result = applyLayoutTransaction(
      project,
      nextLayout,
      createLayoutTransaction("Validate candidate operation", [item.operation], "candidate")
    );
    if (!result.ok) {
      return { ...item, state: "invalid", validationStatus: result.status };
    }
    nextLayout = result.placedUnits;
    return { ...item, state: "pending", validationStatus: "valid" };
  });
  return { ...candidate, operations, updatedAt: new Date().toISOString() };
}

export function getCandidateTransaction(candidate: CandidateLayout, operationId?: string) {
  const operations = candidate.operations
    .filter((item) => item.state === "pending" && (!operationId || item.operation.id === operationId))
    .map((item) => item.operation);
  return createLayoutTransaction(
    operationId ? "Accept candidate operation" : "Accept candidate layout",
    operations,
    "candidate"
  );
}

export function getCandidatePreview(candidate: CandidateLayout): CandidatePreviewPlacement[] {
  return candidate.operations.flatMap<CandidatePreviewPlacement>((item) => {
    if (item.state !== "pending" && item.state !== "invalid") return [];
    const valid = item.state === "pending" && item.validationStatus === "valid";
    if (item.operation.kind === "add") {
      return [{ operationId: item.operation.id, placement: item.operation.placement, kind: "add" as const, phase: "after" as const, valid }];
    }
    if (item.operation.kind === "remove") {
      return [{ operationId: item.operation.id, placement: item.operation.placement, kind: "remove" as const, phase: "before" as const, valid }];
    }
    if (item.operation.kind === "set-locked") return [];
    return [
      { operationId: item.operation.id, placement: item.operation.before, kind: item.operation.kind, phase: "before" as const, valid },
      { operationId: item.operation.id, placement: item.operation.after, kind: item.operation.kind, phase: "after" as const, valid }
    ];
  });
}

export function candidateOperationLabel(kind: LayoutOperation["kind"]) {
  const labels: Record<LayoutOperation["kind"], string> = {
    add: "Add",
    remove: "Remove",
    move: "Move",
    rotate: "Rotate",
    "set-locked": "Lock"
  };
  return labels[kind];
}
