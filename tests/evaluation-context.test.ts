import { describe, expect, it } from "vitest";
import { buildEvaluationContext, shortestPath } from "@/engines/evaluation-context";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();
const placement = (id: string, row: number, col: number, rotationDeg = 0) => ({
  id, spaceUnitId: "arch-study-knowledge", row, col, rotationDeg
});

describe("platform_v2 evaluation context", () => {
  it("returns a valid empty context with effective developable area", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [] });
    expect(context.instances).toHaveLength(0);
    expect(context.cells.allowed).toHaveLength(168);
    expect(context.areas.occupiedAreaM2).toBe(0);
    expect(context.site.effectiveDevelopableAreaM2).toBe(168 * 12 * 12);
  });

  it("expands each Space Unit composition exactly once", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [placement("one", 3, 3)] });
    expect(context.instances).toHaveLength(2);
    expect(new Set(context.instances.map((instance) => instance.instanceId)).size).toBe(2);
    expect(context.cells.occupied).toHaveLength(2);
    expect(context.areas.occupiedAreaM2).toBe(288);
    expect(context.areas.floorAreaM2).toBe(864);
  });

  it("rotates composition offsets, entrances, and ports with the parent", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const north = buildEvaluationContext(project, { placedUnits: [placement("north", 4, 4, 0)] });
    const east = buildEvaluationContext(project, { placedUnits: [placement("east", 4, 4, 90)] });
    expect(north.instances.map((instance) => instance.rotationDeg)).not.toEqual(east.instances.map((instance) => instance.rotationDeg));
    expect(north.instances.map((instance) => instance.entranceCell)).not.toEqual(east.instances.map((instance) => instance.entranceCell));
    expect(east.instances.every((instance) => instance.circulationPortCells.length > 0)).toBe(true);
  });

  it("keeps repeated Base Unit instances and unique occupied cells", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [placement("a", 3, 3), placement("b", 7, 7)] });
    expect(context.instances).toHaveLength(4);
    expect(new Set(context.instances.map((instance) => instance.instanceId)).size).toBe(4);
    expect(context.cells.occupied).toHaveLength(4);
  });

  it("builds one reusable orthogonal walking graph", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [] });
    const route = shortestPath(context.circulation.graph, { row: 0, col: 5 }, { row: 0, col: 10 });
    expect(route?.distanceM).toBe(60);
    expect(route?.cells).toHaveLength(6);
  });
});