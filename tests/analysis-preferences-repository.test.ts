import { describe, expect, it } from "vitest";
import {
  ANALYSIS_STORAGE_PREFIX,
  defaultAnalysisPreferences,
  LocalStorageAnalysisRepository
} from "@/repositories";

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

describe("LocalStorageAnalysisRepository", () => {
  it("persists one versioned project-scoped preference envelope", () => {
    const storage = new MemoryStorage();
    const repository = new LocalStorageAnalysisRepository(storage);
    const preferences = {
      ...defaultAnalysisPreferences("project-a"),
      activeLayer: "visibility" as const,
      opacity: 0.65,
      visibilityProbes: [{
        id: "probe-a",
        row: 2,
        col: 3,
        eyeHeightM: 1.6,
        headingDeg: 90,
        horizontalFovDeg: 90,
        maxDistanceM: 60
      }],
      activeProbeId: "probe-a"
    };

    expect(repository.save(preferences)).toBe(true);
    expect(repository.load("project-a")).toEqual(preferences);
    expect(storage.getItem(`${ANALYSIS_STORAGE_PREFIX}.project-a.v1`)).not.toBeNull();
    expect(repository.load("project-b")).toEqual(defaultAnalysisPreferences("project-b"));
  });

  it("falls back safely for corrupt, wrong-project, and quota-failed storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(`${ANALYSIS_STORAGE_PREFIX}.project-a.v1`, "{broken");
    expect(new LocalStorageAnalysisRepository(storage).load("project-a")).toEqual(defaultAnalysisPreferences("project-a"));

    storage.setItem(`${ANALYSIS_STORAGE_PREFIX}.project-a.v1`, JSON.stringify(defaultAnalysisPreferences("other")));
    expect(new LocalStorageAnalysisRepository(storage).load("project-a")).toEqual(defaultAnalysisPreferences("project-a"));

    const quotaStorage = new MemoryStorage();
    quotaStorage.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
    expect(new LocalStorageAnalysisRepository(quotaStorage).save(defaultAnalysisPreferences("project-a"))).toBe(false);
  });
});
