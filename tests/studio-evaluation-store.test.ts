import { afterEach, describe, expect, it, vi } from "vitest";
import { useStudioStore } from "../features/studio/studio-store";
import { JsonProjectRepository } from "../repositories";

afterEach(() => {
  vi.useRealTimers();
});

describe("Studio platform_v2 evaluation scheduling", () => {
  it("keeps only the newest debounced evaluation result", async () => {
    vi.useFakeTimers();
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const startRevision = useStudioStore.getState().evaluationRevision;

    useStudioStore.getState().setInitialLayout(project, []);
    useStudioStore.getState().setInitialLayout(project, [
      { id: "latest", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0 }
    ]);

    expect(useStudioStore.getState().evaluationStatus).toBe("calculating");
    expect(useStudioStore.getState().evaluationRevision).toBe(startRevision + 2);
    vi.advanceTimersByTime(150);

    const state = useStudioStore.getState();
    expect(state.placedUnits).toHaveLength(1);
    expect(state.evaluationResult?.layoutRevision).toBe(startRevision + 2);
    expect(state.evaluationResult?.formulaVersion).toBe("platform_v2");
    expect(state.environmentLayers).toHaveLength(4);
  });
});