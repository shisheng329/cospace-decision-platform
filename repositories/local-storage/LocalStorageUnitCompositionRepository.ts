import type { BaseUnitCompositionDraft } from "@/domain/types";

const STORAGE_KEY = "cospace.unit-compositions.v1";

function readDrafts(): BaseUnitCompositionDraft[] {
  if (typeof window === "undefined") return [];
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is BaseUnitCompositionDraft => Boolean(item && typeof item === "object" && "id" in item && "projectId" in item && "placedUnits" in item));
  } catch {
    return [];
  }
}

export class LocalStorageUnitCompositionRepository {
  listDrafts(projectId: string): BaseUnitCompositionDraft[] {
    return readDrafts().filter((draft) => draft.projectId === projectId);
  }

  saveDraft(draft: BaseUnitCompositionDraft): void {
    if (typeof window === "undefined") return;
    const drafts = readDrafts();
    const index = drafts.findIndex((item) => item.id === draft.id);
    if (index >= 0) drafts[index] = draft;
    else drafts.unshift(draft);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  }

  clearDrafts(projectId: string): void {
    if (typeof window === "undefined") return;
    const remaining = readDrafts().filter((draft) => draft.projectId !== projectId);
    if (remaining.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  }
}
