import { describe, expect, it } from "vitest";
import type { DesignLayout } from "@/domain/types";
import { DESIGN_STORAGE_KEY, LocalStorageDesignRepository } from "@/repositories/local-storage/LocalStorageDesignRepository";
import { LocalStorageDesignActorRepository } from "@/repositories/local-storage/LocalStorageDesignActorRepository";

function storageFixture() {
  const values = new Map<string, string>();
  let failCoreWrites = false;
  let failAuxCleanup = false;
  const storage = {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      if (failAuxCleanup && key.startsWith("cospace.design-")) throw new Error("cleanup failed");
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      if (failCoreWrites && key === DESIGN_STORAGE_KEY) throw new DOMException("Quota exceeded", "QuotaExceededError");
      values.set(key, value);
    }
  } satisfies Storage;
  return {
    storage,
    failCoreWrites: () => { failCoreWrites = true; },
    failAuxCleanup: () => { failAuxCleanup = true; }
  };
}

function layout(id: string): DesignLayout {
  return {
    designId: id,
    projectId: "project",
    title: "??",
    nickname: "owner",
    placedUnits: [{ id: `placement-${id}`, spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0 }],
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    schemaVersion: "1.0.0",
    projectVersion: "1",
    ruleSetVersion: "1",
    simulationVersion: "1"
  };
}

describe("recoverable local design deletion", () => {
  it("rejects a non-owner at the repository boundary", () => {
    const fixture = storageFixture();
    const repository = new LocalStorageDesignRepository(fixture.storage);
    repository.saveDesign(layout("one"));
    const result = repository.deleteDesign("one", { id: "other", kind: "local-browser" });
    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(repository.getDesign("one")).toBeDefined();
  });

  it("deletes the complete aggregate without affecting another Design", () => {
    const fixture = storageFixture();
    const repository = new LocalStorageDesignRepository(fixture.storage);
    repository.saveDesign(layout("one"));
    repository.saveWorkingRevision({ projectId: "project", designId: "one", placedUnits: layout("one").placedUnits });
    repository.saveDesign(layout("two"));
    const actor = new LocalStorageDesignActorRepository(fixture.storage).getCurrentActor();
    expect(repository.deleteDesign("one", actor).ok).toBe(true);
    expect(repository.getDesign("one")).toBeUndefined();
    expect(repository.listVersions("one")).toEqual([]);
    expect(repository.getLatestWorkingRevision("project", "one")).toBeUndefined();
    expect(repository.getDesign("two")).toBeDefined();
  });

  it("does not advance cache when the core envelope write fails", () => {
    const fixture = storageFixture();
    const repository = new LocalStorageDesignRepository(fixture.storage);
    repository.saveDesign(layout("one"));
    const actor = new LocalStorageDesignActorRepository(fixture.storage).getCurrentActor();
    fixture.failCoreWrites();
    expect(() => repository.deleteDesign("one", actor)).toThrow();
    expect(repository.getDesign("one")).toBeDefined();
  });

  it("keeps a deleted Design absent when auxiliary cleanup must retry", () => {
    const fixture = storageFixture();
    const repository = new LocalStorageDesignRepository(fixture.storage);
    repository.saveDesign(layout("one"));
    const actor = new LocalStorageDesignActorRepository(fixture.storage).getCurrentActor();
    fixture.failAuxCleanup();
    expect(repository.deleteDesign("one", actor)).toEqual({ ok: true, cleanupPending: true });
    expect(new LocalStorageDesignRepository(fixture.storage).getDesign("one")).toBeUndefined();
  });
});
