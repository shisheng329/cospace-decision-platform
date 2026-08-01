import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { useStudioStore } from "@/features/studio/studio-store";

function createStorage() {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, clear: () => values.clear(), getItem: (key: string) => values.get(key) ?? null, key: (index: number) => Array.from(values.keys())[index] ?? null, removeItem: (key: string) => values.delete(key), setItem: (key: string, value: string) => values.set(key, value) } satisfies Storage;
}

describe("canvas interaction mode", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    vi.stubGlobal("window", { localStorage: createStorage() });
    useStudioStore.getState().setInitialLayout(project, []);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps placement, visibility, candidate review, and view switches mutually exclusive", () => {
    useStudioStore.getState().selectSpaceUnit(project.spaceUnits[0].id);
    expect(useStudioStore.getState().canvasInteractionMode).toBe("place_unit");

    useStudioStore.getState().setActiveAnalysisLayer(project, "visibility");
    expect(useStudioStore.getState()).toMatchObject({ canvasInteractionMode: "visibility_probe_create", selectedSpaceUnitId: undefined });

    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    expect(useStudioStore.getState().canvasInteractionMode).toBe("candidate_review");

    useStudioStore.getState().setViewMode("axonometric");
    expect(useStudioStore.getState()).toMatchObject({ canvasInteractionMode: "select", selectedSpaceUnitId: undefined, visibilityProbeMode: "idle" });
  });
});