import type { CandidateLayout, DesignVersion } from "@/domain/design";
import type { LayoutOperation, LayoutOperationStatus, LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import {
  createCandidateLayout,
  getCandidateTransaction,
  revalidateCandidate
} from "@/engines/candidate-layout-engine";
import { applyLayoutTransaction, createLayoutTransaction, makeLayoutOperationId } from "@/engines/layout-operation-engine";
import { LocalStorageDesignRepository } from "@/repositories";

type P0BEditorState = {
  placedUnits: PlacedSpaceUnit[];
  activeLayoutId?: string;
  workingRevisionId?: string;
  candidate?: CandidateLayout;
  candidatePreviewOpen: boolean;
  lastOperationStatus: LayoutOperationStatus;
  executeTransaction: (project: Project, transaction: LayoutTransaction, selectedPlacedId?: string) => LayoutOperationStatus;
};

type ReadState = () => P0BEditorState;
type WriteState = (patch: Partial<P0BEditorState>) => void;

function makePlacedId(prefix: string, unitId: string) {
  return `${prefix}-${unitId}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function persistWorkingRevision(project: Project, read: ReadState, write: WriteState) {
  const state = read();
  const repository = new LocalStorageDesignRepository();
  const design = state.activeLayoutId ? repository.getDesignRecord(state.activeLayoutId) : undefined;
  const revision = repository.saveWorkingRevision({
    projectId: project.id,
    designId: state.activeLayoutId,
    baseVersionId: design?.currentVersionId,
    placedUnits: state.placedUnits
  });
  write({ workingRevisionId: revision.id });
  return revision;
}

function buildDemoOperations(project: Project, placedUnits: PlacedSpaceUnit[]) {
  const operations: LayoutOperation[] = [];
  let nextLayout = placedUnits;
  const cells = project.grid.allowedCells.length > 0
    ? project.grid.allowedCells
    : Array.from({ length: project.grid.rows * project.grid.cols }, (_, index) => ({
      row: Math.floor(index / project.grid.cols),
      col: index % project.grid.cols
    }));

  for (const unit of project.spaceUnits.slice(0, 3)) {
    for (const cell of cells) {
      const operation: LayoutOperation = {
        id: makeLayoutOperationId("add"),
        kind: "add",
        placement: {
          id: makePlacedId("candidate", unit.id),
          spaceUnitId: unit.id,
          row: cell.row,
          col: cell.col,
          rotationDeg: 0
        }
      };
      const result = applyLayoutTransaction(
        project,
        nextLayout,
        createLayoutTransaction("Validate demo candidate", [operation], "candidate")
      );
      if (!result.ok) continue;
      operations.push(operation);
      nextLayout = result.placedUnits;
      break;
    }
    if (operations.length >= 2) break;
  }
  return operations;
}

function markStale(candidate: CandidateLayout, write: WriteState) {
  const stale = { ...candidate, status: "stale" as const, updatedAt: new Date().toISOString() };
  new LocalStorageDesignRepository().saveCandidate(stale);
  write({ candidate: stale, lastOperationStatus: "stale_operation" });
  return "stale_operation" as const;
}

export function createDemoCandidateAction(project: Project, read: ReadState, write: WriteState): LayoutOperationStatus {
  const operations = buildDemoOperations(project, read().placedUnits);
  if (operations.length === 0) return "invalid_by_rule";
  const baseRevision = read().workingRevisionId
    ? { id: read().workingRevisionId as string }
    : persistWorkingRevision(project, read, write);
  const candidate = revalidateCandidate(project, read().placedUnits, createCandidateLayout({
    projectId: project.id,
    designId: read().activeLayoutId,
    baseRevisionId: baseRevision.id,
    title: "Layout adjustment proposal",
    operations
  }));
  new LocalStorageDesignRepository().saveCandidate(candidate);
  write({ candidate, candidatePreviewOpen: true, lastOperationStatus: "valid" });
  return "valid";
}

export function acceptCandidateOperationAction(
  project: Project,
  operationId: string,
  read: ReadState,
  write: WriteState
): LayoutOperationStatus {
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  if (candidate.status === "stale" || candidate.baseRevisionId !== read().workingRevisionId) {
    return markStale(candidate, write);
  }
  const transaction = getCandidateTransaction(candidate, operationId);
  if (transaction.operations.length !== 1) return "invalid_transaction";
  const status = read().executeTransaction(project, transaction);
  if (status !== "valid") return status;
  const revision = persistWorkingRevision(project, read, write);
  const accepted: CandidateLayout = {
    ...candidate,
    baseRevisionId: revision.id,
    operations: candidate.operations.map((item) => item.operation.id === operationId
      ? { ...item, state: "accepted", validationStatus: "valid" }
      : item),
    status: "partially_accepted",
    updatedAt: new Date().toISOString()
  };
  const next = revalidateCandidate(project, read().placedUnits, accepted);
  const hasPending = next.operations.some((item) => item.state === "pending" || item.state === "invalid");
  const finalCandidate = { ...next, status: hasPending ? "partially_accepted" as const : "accepted" as const };
  new LocalStorageDesignRepository().saveCandidate(finalCandidate);
  write({ candidate: finalCandidate, candidatePreviewOpen: hasPending });
  return "valid";
}

export function rejectCandidateOperationAction(
  project: Project,
  operationId: string,
  read: ReadState,
  write: WriteState
): LayoutOperationStatus {
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  if (candidate.status === "stale" || candidate.baseRevisionId !== read().workingRevisionId) return markStale(candidate, write);
  const rejected: CandidateLayout = {
    ...candidate,
    operations: candidate.operations.map((item) => item.operation.id === operationId && (item.state === "pending" || item.state === "invalid")
      ? { ...item, state: "rejected", validationStatus: undefined }
      : item),
    status: "partially_accepted",
    updatedAt: new Date().toISOString()
  };
  const next = revalidateCandidate(project, read().placedUnits, rejected);
  const hasPending = next.operations.some((item) => item.state === "pending" || item.state === "invalid");
  const finalCandidate = { ...next, status: hasPending ? "partially_accepted" as const : "rejected" as const };
  new LocalStorageDesignRepository().saveCandidate(finalCandidate);
  write({ candidate: finalCandidate, candidatePreviewOpen: hasPending, lastOperationStatus: "valid" });
  return "valid";
}
export function acceptAllCandidateOperationsAction(project: Project, read: ReadState, write: WriteState): LayoutOperationStatus {
  const candidate = read().candidate;
  if (!candidate) return "not_found";
  if (candidate.status === "stale" || candidate.baseRevisionId !== read().workingRevisionId) {
    return markStale(candidate, write);
  }
  const validated = revalidateCandidate(project, read().placedUnits, candidate);
  if (validated.operations.some((item) => item.state === "invalid")) {
    new LocalStorageDesignRepository().saveCandidate(validated);
    write({ candidate: validated, lastOperationStatus: "invalid_transaction" });
    return "invalid_transaction";
  }
  const transaction = getCandidateTransaction(validated);
  if (transaction.operations.length === 0) return "invalid_transaction";
  const status = read().executeTransaction(project, transaction);
  if (status !== "valid") return status;
  const revision = persistWorkingRevision(project, read, write);
  const accepted: CandidateLayout = {
    ...validated,
    baseRevisionId: revision.id,
    operations: validated.operations.map((item) => item.state === "pending"
      ? { ...item, state: "accepted", validationStatus: "valid" }
      : item),
    status: "accepted",
    updatedAt: new Date().toISOString()
  };
  new LocalStorageDesignRepository().saveCandidate(accepted);
  write({ candidate: accepted, candidatePreviewOpen: false });
  return "valid";
}

export function rejectCandidateAction(read: ReadState, write: WriteState) {
  const candidate = read().candidate;
  if (!candidate) return;
  const rejected: CandidateLayout = {
    ...candidate,
    operations: candidate.operations.map((item) => item.state === "pending" || item.state === "invalid"
      ? { ...item, state: "rejected" }
      : item),
    status: "rejected",
    updatedAt: new Date().toISOString()
  };
  new LocalStorageDesignRepository().saveCandidate(rejected);
  write({ candidate: rejected, candidatePreviewOpen: false });
}

export function restoreDesignVersionAction(
  project: Project,
  version: DesignVersion,
  read: ReadState,
  write: WriteState
): LayoutOperationStatus {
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
  version.placedUnits.forEach((placement) => {
    operations.push({ id: makeLayoutOperationId("add"), kind: "add", placement: { ...placement } });
  });
  const status = operations.length === 0
    ? "valid"
    : read().executeTransaction(
      project,
      createLayoutTransaction("Restore design version", operations, "restore")
    );
  if (status !== "valid") return status;
  new LocalStorageDesignRepository().restoreVersion(designId, version.id);
  const revision = persistWorkingRevision(project, read, write);
  write({
    activeLayoutId: designId,
    workingRevisionId: revision.id,
    candidate: undefined,
    candidatePreviewOpen: false
  });
  return "valid";
}
