import { describe, expect, it } from "vitest";
import type { LayoutOperation, LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { getRotatedFootprintCells } from "@/engines/geometry-engine";
import { rotatePlacementAroundCenter } from "@/engines/grid-edit-engine";
import {
  applyLayoutOperation,
  applyLayoutTransaction,
  applyLayoutTransactionUnchecked,
  invertLayoutOperation,
  invertLayoutTransaction
} from "@/engines/layout-operation-engine";
import { JsonProjectRepository } from "@/repositories";

function transaction(operations: LayoutOperation[]): LayoutTransaction {
  return {
    id: "transaction-test",
    label: "Test transaction",
    source: "user",
    operations,
    createdAt: "2026-07-31T00:00:00.000Z"
  };
}

describe("layout-operation-engine", () => {
  it("applies and inverts add, move, rotate, and remove", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = project.spaceUnits[0];
    const added: PlacedSpaceUnit = { id: "placed-a", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0 };
    const moved = { ...added, row: 6, col: 6 };
    const rotated = rotatePlacementAroundCenter(getRotatedFootprintCells(unit, 0), unit.footprint, moved);
    const operations: LayoutOperation[] = [
      { id: "add", kind: "add", placement: added },
      { id: "move", kind: "move", before: added, after: moved },
      { id: "rotate", kind: "rotate", before: moved, after: rotated },
      { id: "remove", kind: "remove", placement: rotated }
    ];

    let layout: PlacedSpaceUnit[] = [];
    for (const operation of operations) {
      const before = layout;
      layout = applyLayoutOperation(layout, operation);
      layout = applyLayoutOperation(layout, invertLayoutOperation(operation));
      expect(layout).toEqual(before);
      layout = applyLayoutOperation(layout, operation);
    }

    expect(layout).toEqual([]);
    expect(applyLayoutTransactionUnchecked(layout, invertLayoutTransaction(transaction(operations)))).toEqual([]);
  });

  it("allows move and rotate at maxPlacedUnits but rejects an add", async () => {
    const baseProject = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const project = { ...baseProject, projectLimits: { ...baseProject.projectLimits, maxPlacedUnits: 1 } };
    const unit = project.spaceUnits.find((candidate) => candidate.rotatable) ?? project.spaceUnits[0];
    const before: PlacedSpaceUnit = { id: "placed-limit", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0 };
    const moved = { ...before, row: 6, col: 6 };
    const rotated = rotatePlacementAroundCenter(getRotatedFootprintCells(unit, 0), unit.footprint, before);

    expect(applyLayoutTransaction(project, [before], transaction([
      { id: "move", kind: "move", before, after: moved }
    ])).ok).toBe(true);
    expect(applyLayoutTransaction(project, [before], transaction([
      { id: "rotate", kind: "rotate", before, after: rotated }
    ])).ok).toBe(true);
    expect(applyLayoutTransaction(project, [before], transaction([
      { id: "add", kind: "add", placement: { ...before, id: "placed-extra", row: 9, col: 9 } }
    ]))).toMatchObject({ ok: false, status: "invalid_by_rule" });
  });

  it("rejects moving, rotating, or removing a locked placement", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = project.spaceUnits.find((candidate) => candidate.rotatable) ?? project.spaceUnits[0];
    const locked: PlacedSpaceUnit = { id: "placed-locked", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0, locked: true };
    const rotated = rotatePlacementAroundCenter(getRotatedFootprintCells(unit, 0), unit.footprint, locked);
    const operations: LayoutOperation[] = [
      { id: "move", kind: "move", before: locked, after: { ...locked, row: 6 } },
      { id: "rotate", kind: "rotate", before: locked, after: rotated },
      { id: "remove", kind: "remove", placement: locked }
    ];

    operations.forEach((operation) => {
      expect(applyLayoutTransaction(project, [locked], transaction([operation]))).toMatchObject({
        ok: false,
        status: "locked",
        placedUnits: [locked]
      });
    });
  });

  it("keeps a transaction atomic when a later operation fails", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = project.spaceUnits[0];
    const existing: PlacedSpaceUnit = { id: "existing", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0 };
    const valid: PlacedSpaceUnit = { id: "valid-add", spaceUnitId: unit.id, row: 10, col: 10, rotationDeg: 0 };
    const invalid: PlacedSpaceUnit = { id: "invalid-add", spaceUnitId: unit.id, row: -10, col: -10, rotationDeg: 0 };

    const result = applyLayoutTransaction(project, [existing], transaction([
      { id: "first", kind: "add", placement: valid },
      { id: "second", kind: "add", placement: invalid }
    ]));

    expect(result).toMatchObject({ ok: false, status: "out_of_boundary", placedUnits: [existing] });
  });
});
