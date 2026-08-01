import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignLayout } from "../domain/types";
import { JsonProjectRepository, LocalStorageDesignRepository } from "../repositories";

const storageKey = "cospace.design-layouts.v0";

function createStorage() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value)
  } satisfies Storage;
}

function createDesign(overrides: Partial<DesignLayout> = {}): DesignLayout {
  return {
    designId: "design-1",
    projectId: "dtwin-student-community",
    title: "Test design",
    nickname: "Tester",
    placedUnits: [],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    schemaVersion: "0.1.0",
    projectVersion: "0.1.0-mock",
    ruleSetVersion: "0.1.0-mock",
    simulationVersion: "0.1.0-mock",
    ...overrides
  };
}

describe("repositories", () => {
  let localStorage: Storage;

  beforeEach(() => {
    localStorage = createStorage();
    vi.stubGlobal("window", { localStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads the built-in mixed real-data project", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");

    expect(project.mock).toBe(false);
    expect(project.dataStatus).toBe("mixed");
    expect(project.source).toBe("research-data");
    expect(project.simulationStatus).toBe("rule-based");
    expect(project.spaceUnits.length).toBeGreaterThan(0);
  });

  it("saves, reads, filters, and deletes local designs", () => {
    const repository = new LocalStorageDesignRepository();
    const firstDesign = createDesign();
    const secondDesign = createDesign({ designId: "design-2", projectId: "other-project" });

    repository.saveDesign(firstDesign);
    repository.saveDesign(secondDesign);

    expect(repository.listDesigns()).toHaveLength(2);
    expect(repository.listDesigns("dtwin-student-community")[0]).toMatchObject({ ...firstDesign, schemaVersion: "1.1.0" });
    expect(repository.getDesign("design-1")).toMatchObject({ ...firstDesign, schemaVersion: "1.1.0" });

    repository.deleteDesign("design-1");
    expect(repository.getDesign("design-1")).toBeUndefined();
    expect(repository.listDesigns()).toHaveLength(1);
  });

  it("counts saved-design references to a SpaceUnit", () => {
    const repository = new LocalStorageDesignRepository();
    repository.saveDesign(createDesign({
      placedUnits: [
        { id: "placed-1", spaceUnitId: "custom-unit", row: 0, col: 0, rotationDeg: 0 },
        { id: "placed-2", spaceUnitId: "custom-unit", row: 1, col: 1, rotationDeg: 0 }
      ]
    }));
    repository.saveDesign(createDesign({
      designId: "design-2",
      placedUnits: [
        { id: "placed-3", spaceUnitId: "custom-unit", row: 2, col: 2, rotationDeg: 0 },
        { id: "placed-4", spaceUnitId: "other-unit", row: 3, col: 3, rotationDeg: 0 }
      ]
    }));
    repository.saveDesign(createDesign({
      designId: "other-project-design",
      projectId: "other-project",
      placedUnits: [
        { id: "placed-5", spaceUnitId: "custom-unit", row: 0, col: 0, rotationDeg: 0 }
      ]
    }));

    expect(repository.getSpaceUnitReferenceSummary("dtwin-student-community", "custom-unit")).toEqual({
      designCount: 2,
      instanceCount: 3
    });
    expect(repository.getSpaceUnitReferenceSummary("dtwin-student-community", "unused-unit")).toEqual({
      designCount: 0,
      instanceCount: 0
    });
  });

  it("does not crash on invalid localStorage JSON", () => {
    localStorage.setItem(storageKey, "not valid json");
    const repository = new LocalStorageDesignRepository();

    expect(repository.listDesigns()).toEqual([]);
    expect(localStorage.getItem(storageKey)).toBe("not valid json");
  });
});
