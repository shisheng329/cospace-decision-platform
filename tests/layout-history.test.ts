import { describe, expect, it } from "vitest";
import type { LayoutOperation, LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { LegacySnapshotHistory, OperationHistory } from "@/engines/layout-history";
import { applyLayoutTransactionUnchecked } from "@/engines/layout-operation-engine";

function makeTransaction(id: string, operations: LayoutOperation[]): LayoutTransaction {
  return {
    id,
    label: id,
    source: "user",
    operations,
    createdAt: "2026-07-31T00:00:00.000Z"
  };
}

describe("layout history adapters", () => {
  it("keeps operation and legacy snapshot results in parity", () => {
    const operationHistory = new OperationHistory();
    const legacyHistory = new LegacySnapshotHistory();
    const first: PlacedSpaceUnit = { id: "a", spaceUnitId: "unit-a", row: 1, col: 1, rotationDeg: 0 };
    const moved = { ...first, row: 3, col: 4 };
    const transactions = [
      makeTransaction("add", [{ id: "add-a", kind: "add", placement: first }]),
      makeTransaction("move", [{ id: "move-a", kind: "move", before: first, after: moved }])
    ];
    let current: PlacedSpaceUnit[] = [];

    transactions.forEach((item) => {
      const next = applyLayoutTransactionUnchecked(current, item);
      operationHistory.record(current, next, item);
      legacyHistory.record(current, next, item);
      current = next;
    });

    const operationUndo = operationHistory.undo(current);
    const legacyUndo = legacyHistory.undo(current);
    expect(operationUndo?.placedUnits).toEqual(legacyUndo?.placedUnits);
    const operationRedo = operationHistory.redo(operationUndo?.placedUnits ?? []);
    const legacyRedo = legacyHistory.redo(legacyUndo?.placedUnits ?? []);
    expect(operationRedo?.placedUnits).toEqual(legacyRedo?.placedUnits);
  });

  it("clears redo after a new transaction and initialization does not create history", () => {
    const history = new OperationHistory();
    history.clear();
    expect(history.depth).toBe(0);
    expect(history.canUndo).toBe(false);

    const first: PlacedSpaceUnit = { id: "a", spaceUnitId: "unit-a", row: 1, col: 1, rotationDeg: 0 };
    const add = makeTransaction("add", [{ id: "add-a", kind: "add", placement: first }]);
    history.record([], [first], add);
    const undone = history.undo([first]);
    expect(undone?.placedUnits).toEqual([]);
    expect(history.canRedo).toBe(true);

    const second: PlacedSpaceUnit = { ...first, id: "b" };
    history.record([], [second], makeTransaction("add-b", [{ id: "add-b", kind: "add", placement: second }]));
    expect(history.canRedo).toBe(false);
  });
});
