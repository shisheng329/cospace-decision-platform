import type { LayoutOperation, LayoutOperationSource, LayoutTransaction, LayoutTransactionResult } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { validatePlacement } from "@/engines/geometry-engine";

export function placementEquals(left: PlacedSpaceUnit, right: PlacedSpaceUnit) {
  return left.id === right.id
    && left.spaceUnitId === right.spaceUnitId
    && left.row === right.row
    && left.col === right.col
    && left.rotationDeg === right.rotationDeg
    && Boolean(left.locked) === Boolean(right.locked);
}

function findPlacement(placedUnits: PlacedSpaceUnit[], placedId: string) {
  return placedUnits.find((placement) => placement.id === placedId);
}

export function applyLayoutOperation(placedUnits: PlacedSpaceUnit[], operation: LayoutOperation): PlacedSpaceUnit[] {
  if (operation.kind === "add") {
    return [...placedUnits, operation.placement];
  }
  if (operation.kind === "remove") {
    return placedUnits.filter((placement) => placement.id !== operation.placement.id);
  }
  return placedUnits.map((placement) => placement.id === operation.before.id ? operation.after : placement);
}

export function invertLayoutOperation(operation: LayoutOperation): LayoutOperation {
  if (operation.kind === "add") {
    return { id: `${operation.id}:inverse`, kind: "remove", placement: operation.placement };
  }
  if (operation.kind === "remove") {
    return { id: `${operation.id}:inverse`, kind: "add", placement: operation.placement };
  }
  return {
    id: `${operation.id}:inverse`,
    kind: operation.kind,
    before: operation.after,
    after: operation.before
  };
}

export function invertLayoutTransaction(transaction: LayoutTransaction): LayoutTransaction {
  return {
    id: `${transaction.id}:inverse`,
    label: `Undo ${transaction.label}`,
    source: "system",
    operations: [...transaction.operations].reverse().map(invertLayoutOperation),
    createdAt: transaction.createdAt
  };
}

export function applyLayoutTransactionUnchecked(placedUnits: PlacedSpaceUnit[], transaction: LayoutTransaction) {
  return transaction.operations.reduce(applyLayoutOperation, placedUnits);
}

function validateLayoutOperation(project: Project, placedUnits: PlacedSpaceUnit[], operation: LayoutOperation): LayoutTransactionResult {
  if (operation.kind === "add") {
    if (findPlacement(placedUnits, operation.placement.id)) {
      return { ok: false, status: "already_exists", operationId: operation.id, placedUnits };
    }
    const unit = project.spaceUnits.find((candidate) => candidate.id === operation.placement.spaceUnitId);
    if (!unit) {
      return { ok: false, status: "not_found", operationId: operation.id, placedUnits };
    }
    const status = validatePlacement(project, placedUnits, unit, operation.placement);
    return status === "valid"
      ? { ok: true, status, placedUnits: applyLayoutOperation(placedUnits, operation) }
      : { ok: false, status, operationId: operation.id, placedUnits };
  }

  const expected = operation.kind === "remove" ? operation.placement : operation.before;
  const current = findPlacement(placedUnits, expected.id);
  if (!current) {
    return { ok: false, status: "not_found", operationId: operation.id, placedUnits };
  }
  if (!placementEquals(current, expected)) {
    return { ok: false, status: "stale_operation", operationId: operation.id, placedUnits };
  }

  if (operation.kind === "set-locked") {
    return { ok: true, status: "valid", placedUnits: applyLayoutOperation(placedUnits, operation) };
  }
  if (current.locked) {
    return { ok: false, status: "locked", operationId: operation.id, placedUnits };
  }
  if (operation.kind === "remove") {
    return { ok: true, status: "valid", placedUnits: applyLayoutOperation(placedUnits, operation) };
  }

  const unit = project.spaceUnits.find((candidate) => candidate.id === operation.after.spaceUnitId);
  if (!unit) {
    return { ok: false, status: "not_found", operationId: operation.id, placedUnits };
  }
  if (operation.kind === "rotate" && !unit.rotatable) {
    return { ok: false, status: "invalid_by_rule", operationId: operation.id, placedUnits };
  }
  const status = validatePlacement(project, placedUnits, unit, operation.after);
  return status === "valid"
    ? { ok: true, status, placedUnits: applyLayoutOperation(placedUnits, operation) }
    : { ok: false, status, operationId: operation.id, placedUnits };
}

export function applyLayoutTransaction(project: Project, placedUnits: PlacedSpaceUnit[], transaction: LayoutTransaction): LayoutTransactionResult {
  if (transaction.operations.length === 0) {
    return { ok: false, status: "invalid_transaction", placedUnits };
  }
  let next = placedUnits;
  for (const operation of transaction.operations) {
    const result = validateLayoutOperation(project, next, operation);
    if (!result.ok) {
      return { ...result, placedUnits };
    }
    next = result.placedUnits;
  }
  return { ok: true, status: "valid", placedUnits: next };
}

let operationSequence = 0;

export function makeLayoutOperationId(kind: LayoutOperation["kind"]) {
  operationSequence += 1;
  return `${kind}-${Date.now()}-${operationSequence}`;
}

export function createLayoutTransaction(
  label: string,
  operations: LayoutOperation[],
  source: LayoutOperationSource = "user"
): LayoutTransaction {
  operationSequence += 1;
  return {
    id: `transaction-${Date.now()}-${operationSequence}`,
    label,
    source,
    operations,
    createdAt: new Date().toISOString()
  };
}
