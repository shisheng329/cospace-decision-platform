import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseUnitCompositionDraft } from "@/domain/types";
import { LocalStorageUnitCompositionRepository } from "@/repositories";

const storageKey = "cospace.unit-compositions.v1";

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

function createDraft(id: string, projectId: string): BaseUnitCompositionDraft {
  return {
    id,
    projectId,
    name: id,
    placedUnits: [],
    createdAt: "2026-07-18T00:00:00.000Z",
    updatedAt: "2026-07-18T00:00:00.000Z"
  };
}

describe("Unit Builder legacy draft cleanup", () => {
  let localStorage: Storage;

  beforeEach(() => {
    localStorage = createStorage();
    vi.stubGlobal("window", { localStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears only drafts belonging to the current project", () => {
    const repository = new LocalStorageUnitCompositionRepository();
    repository.saveDraft(createDraft("current-1", "current-project"));
    repository.saveDraft(createDraft("current-2", "current-project"));
    repository.saveDraft(createDraft("other-1", "other-project"));

    repository.clearDrafts("current-project");

    expect(repository.listDrafts("current-project")).toEqual([]);
    expect(repository.listDrafts("other-project")).toEqual([createDraft("other-1", "other-project")]);
  });

  it("removes the storage key when no drafts remain", () => {
    const repository = new LocalStorageUnitCompositionRepository();
    repository.saveDraft(createDraft("current-1", "current-project"));

    repository.clearDrafts("current-project");

    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it("safely clears invalid legacy JSON", () => {
    localStorage.setItem(storageKey, "invalid json");

    new LocalStorageUnitCompositionRepository().clearDrafts("current-project");

    expect(localStorage.getItem(storageKey)).toBeNull();
  });
});
