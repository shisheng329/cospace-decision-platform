import { describe, expect, it } from "vitest";
import type { LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { useStudioStore } from "@/features/studio/studio-store";

describe("Studio transaction store", () => {
  it("commits a batch as one undo entry", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = project.spaceUnits[0];
    const first: PlacedSpaceUnit = { id: "batch-a", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0 };
    const second: PlacedSpaceUnit = { id: "batch-b", spaceUnitId: unit.id, row: 10, col: 10, rotationDeg: 0 };
    const batch: LayoutTransaction = {
      id: "batch",
      label: "Batch add",
      source: "candidate",
      operations: [
        { id: "add-a", kind: "add", placement: first },
        { id: "add-b", kind: "add", placement: second }
      ],
      createdAt: "2026-07-31T00:00:00.000Z"
    };

    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().historyDepth).toBe(0);
    expect(useStudioStore.getState().executeTransaction(project, batch)).toBe("valid");
    expect(useStudioStore.getState().placedUnits).toHaveLength(2);
    expect(useStudioStore.getState().historyDepth).toBe(1);

    useStudioStore.getState().undo(project);
    expect(useStudioStore.getState().placedUnits).toEqual([]);
    expect(useStudioStore.getState().canRedo).toBe(true);
  });
});
