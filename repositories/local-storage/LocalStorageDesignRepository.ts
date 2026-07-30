import type { DesignLayout } from "@/domain/types";

const STORAGE_KEY = "cospace.design-layouts.v0";

function readStoredDesigns(): DesignLayout[] {
  if (typeof window === "undefined") {
    return [];
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      window.localStorage.removeItem(STORAGE_KEY);
      return [];
    }
    return parsed as DesignLayout[];
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
    return [];
  }
}

export class LocalStorageDesignRepository {
  listDesigns(projectId?: string): DesignLayout[] {
    const designs = readStoredDesigns();
    return projectId ? designs.filter((design) => design.projectId === projectId) : designs;
  }

  getDesign(designId: string): DesignLayout | undefined {
    return this.listDesigns().find((design) => design.designId === designId);
  }

  getSpaceUnitReferenceSummary(projectId: string, spaceUnitId: string): { designCount: number; instanceCount: number } {
    const references = this.listDesigns(projectId)
      .map((design) => design.placedUnits.filter((unit) => unit.spaceUnitId === spaceUnitId).length)
      .filter((count) => count > 0);

    return {
      designCount: references.length,
      instanceCount: references.reduce((total, count) => total + count, 0)
    };
  }

  saveDesign(design: DesignLayout): void {
    if (typeof window === "undefined") {
      return;
    }

    const designs = this.listDesigns();
    const existingIndex = designs.findIndex((item) => item.designId === design.designId);
    if (existingIndex >= 0) {
      designs[existingIndex] = design;
    } else {
      designs.unshift(design);
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(designs));
  }

  deleteDesign(designId: string): void {
    if (typeof window === "undefined") {
      return;
    }
    const designs = this.listDesigns().filter((design) => design.designId !== designId);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(designs));
  }
}
