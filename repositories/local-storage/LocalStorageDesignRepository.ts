import type { DesignLayout } from "@/domain/types";

const STORAGE_KEY = "cospace.design-layouts.v0";

export class LocalStorageDesignRepository {
  listDesigns(projectId?: string): DesignLayout[] {
    if (typeof window === "undefined") {
      return [];
    }

    const raw = window.localStorage.getItem(STORAGE_KEY);
    const designs = raw ? (JSON.parse(raw) as DesignLayout[]) : [];
    return projectId ? designs.filter((design) => design.projectId === projectId) : designs;
  }

  getDesign(designId: string): DesignLayout | undefined {
    return this.listDesigns().find((design) => design.designId === designId);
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
