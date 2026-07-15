import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSpaceUnitFromComposition } from "@/features/unit-builder/create-space-unit-from-composition";
import { LocalStorageUserSpaceUnitRepository, USER_SPACE_UNITS_STORAGE_KEY } from "@/repositories";
import { JsonProjectRepository } from "@/repositories";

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

describe("user SpaceUnit persistence", () => {
  let localStorage: Storage;

  beforeEach(() => {
    localStorage = createStorage();
    vi.stubGlobal("window", { localStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates a custom SpaceUnit from Unit Builder placements", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = createSpaceUnitFromComposition({
      project,
      placements: [
        { id: "a", baseUnitId: "base-arch-a", row: 1, col: 1, rotationDeg: 0 },
        { id: "b", baseUnitId: "base-arch-b", row: 2, col: 2, rotationDeg: 0 }
      ],
      name: "Custom unit",
      existingIds: new Set(project.spaceUnits.map((item) => item.id)),
      now: new Date("2026-07-15T00:00:00.000Z")
    });

    expect(unit.source).toBe("custom");
    expect(unit.id).toMatch(/^unit-builder-dtwin-student-community-/);
    expect(unit.footprint).toEqual({ w: 2, h: 2 });
    expect(unit.simulationGeometry.footprintCells).toEqual([{ row: 0, col: 0 }, { row: 1, col: 1 }]);
    expect(unit.composition).toHaveLength(2);
    expect(unit.metrics.siteAreaM2).toBe(project.grid.cellSizeM * project.grid.cellSizeM * 2);
  });

  it("saves, reads, replaces, deletes, and survives invalid JSON", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = createSpaceUnitFromComposition({
      project,
      placements: [{ id: "a", baseUnitId: "base-arch-a", row: 0, col: 0, rotationDeg: 0 }],
      name: "Custom unit",
      existingIds: new Set(project.spaceUnits.map((item) => item.id)),
      now: new Date("2026-07-15T00:00:00.000Z")
    });
    const repository = new LocalStorageUserSpaceUnitRepository();

    repository.saveUnit(project.id, unit);
    expect(repository.listUnits(project.id)).toHaveLength(1);

    repository.saveUnit(project.id, { ...unit, name: { zh: "Updated", en: "Updated" } });
    expect(repository.listUnits(project.id)).toHaveLength(1);
    expect(repository.listUnits(project.id)[0].name.en).toBe("Updated");

    repository.deleteUnit(project.id, unit.id);
    expect(repository.listUnits(project.id)).toEqual([]);

    localStorage.setItem(USER_SPACE_UNITS_STORAGE_KEY, "not json");
    expect(repository.listUnits(project.id)).toEqual([]);
    expect(localStorage.getItem(USER_SPACE_UNITS_STORAGE_KEY)).toBeNull();
  });
});
