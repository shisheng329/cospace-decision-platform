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

  it("uses a generated preview when provided and falls back when omitted", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const placement = [{ id: "a", baseUnitId: "base-arch-a", row: 0, col: 0, rotationDeg: 0 }];
    const generatedPreview = "data:image/webp;base64,UklGRg==";
    const generated = createSpaceUnitFromComposition({
      project,
      placements: placement,
      name: "Generated preview",
      existingIds: new Set(project.spaceUnits.map((item) => item.id)),
      now: new Date("2026-07-15T00:00:00.000Z"),
      previewImage: generatedPreview
    });
    const fallback = createSpaceUnitFromComposition({
      project,
      placements: placement,
      name: "Fallback preview",
      existingIds: new Set([...project.spaceUnits.map((item) => item.id), generated.id]),
      now: new Date("2026-07-15T00:00:01.000Z")
    });

    expect(generated.previewImage).toBe(generatedPreview);
    expect(fallback.previewImage).toBe(project.baseUnits.find((unit) => unit.id === "base-arch-a")?.previewImage);
  });

  it("persists generated WebP data URLs without changing them", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const generatedPreview = "data:image/webp;base64,UklGRg==";
    const unit = createSpaceUnitFromComposition({
      project,
      placements: [{ id: "a", baseUnitId: "base-arch-a", row: 0, col: 0, rotationDeg: 0 }],
      name: "Persistent preview",
      existingIds: new Set(project.spaceUnits.map((item) => item.id)),
      now: new Date("2026-07-15T00:00:00.000Z"),
      previewImage: generatedPreview
    });
    const repository = new LocalStorageUserSpaceUnitRepository();

    repository.saveUnit(project.id, unit);

    expect(repository.listUnits(project.id)[0].previewImage).toBe(generatedPreview);
    expect(localStorage.getItem(USER_SPACE_UNITS_STORAGE_KEY)).toContain(generatedPreview);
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

  it("repairs legacy corrupted Unit Builder descriptions without dropping custom units", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = createSpaceUnitFromComposition({
      project,
      placements: [
        { id: "a", baseUnitId: "base-arch-a", row: 0, col: 0, rotationDeg: 0 },
        { id: "b", baseUnitId: "base-arch-b", row: 0, col: 1, rotationDeg: 0 },
        { id: "c", baseUnitId: "base-arch-c", row: 1, col: 0, rotationDeg: 0 }
      ],
      name: "011",
      existingIds: new Set(project.spaceUnits.map((item) => item.id)),
      now: new Date("2026-07-15T00:00:00.000Z")
    });
    localStorage.setItem(USER_SPACE_UNITS_STORAGE_KEY, JSON.stringify({
      schemaVersion: "1.0.0",
      records: [{
        schemaVersion: "1.0.0",
        projectId: project.id,
        unit: {
          ...unit,
          description: { zh: "? Unit Builder ????? 3 ? Base Unit?", en: "? Unit Builder ????? 3 ? Base Unit?" },
          tags: [{ zh: "????", en: "Unit Builder" }]
        },
        createdAt: "2026-07-15T00:00:00.000Z",
        updatedAt: "2026-07-15T00:00:00.000Z"
      }]
    }));

    const [repaired] = new LocalStorageUserSpaceUnitRepository().listUnits(project.id);
    expect(repaired).toBeDefined();
    expect(repaired.name.zh).toBe("011");
    expect(repaired.description.zh).toBe("\u7531 Unit Builder \u521b\u5efa\u7684\u81ea\u5b9a\u4e49\u7ec4\u5408\uff0c\u5305\u542b 3 \u4e2a Base Unit\u3002");
    expect(repaired.description.en).toBe("Custom Unit Builder composition with 3 BaseUnits.");
    expect(repaired.composition).toHaveLength(3);
    expect(localStorage.getItem(USER_SPACE_UNITS_STORAGE_KEY)).not.toContain("???");
  });
});
