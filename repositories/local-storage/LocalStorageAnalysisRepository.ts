import { z } from "zod";
import type { VisibilityProbe } from "@/domain/types";

export const ANALYSIS_STORAGE_PREFIX = "cospace.studio-analysis";
export const ANALYSIS_SCHEMA_VERSION = "1.0.0";

export type PrimaryAnalysisLayer = "green-ratio" | "sunlight" | "wind" | "visibility";
export type AnalysisAuxiliaryVisibility = { grid: boolean; unitOutlines: boolean; unitNames: boolean };
export type StudioAnalysisPreferences = {
  schemaVersion: "1.0.0";
  projectId: string;
  activeLayer?: PrimaryAnalysisLayer;
  opacity: number;
  auxiliary: AnalysisAuxiliaryVisibility;
  probe?: VisibilityProbe;
};

const probeSchema = z.object({
  id: z.string().min(1),
  row: z.number().int(),
  col: z.number().int(),
  eyeHeightM: z.number().finite(),
  headingDeg: z.number().finite(),
  horizontalFovDeg: z.number().finite(),
  maxDistanceM: z.number().finite()
});
const preferencesSchema: z.ZodType<StudioAnalysisPreferences> = z.object({
  schemaVersion: z.literal(ANALYSIS_SCHEMA_VERSION),
  projectId: z.string().min(1),
  activeLayer: z.enum(["green-ratio", "sunlight", "wind", "visibility"]).optional(),
  opacity: z.number().min(0.1).max(0.9),
  auxiliary: z.object({ grid: z.boolean(), unitOutlines: z.boolean(), unitNames: z.boolean() }),
  probe: probeSchema.optional()
});

export function defaultAnalysisPreferences(projectId: string): StudioAnalysisPreferences {
  return {
    schemaVersion: ANALYSIS_SCHEMA_VERSION,
    projectId,
    opacity: 0.55,
    auxiliary: { grid: true, unitOutlines: true, unitNames: true }
  };
}

function resolveStorage(explicit?: Storage) {
  if (explicit) return explicit;
  return typeof window === "undefined" ? undefined : window.localStorage;
}
const storageKey = (projectId: string) => `${ANALYSIS_STORAGE_PREFIX}.${projectId}.v1`;

export class LocalStorageAnalysisRepository {
  constructor(private readonly explicitStorage?: Storage) {}

  load(projectId: string): StudioAnalysisPreferences {
    const fallback = defaultAnalysisPreferences(projectId);
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return fallback;
    try {
      const raw = storage.getItem(storageKey(projectId));
      if (!raw) return fallback;
      const parsed = preferencesSchema.safeParse(JSON.parse(raw));
      return parsed.success && parsed.data.projectId === projectId ? parsed.data : fallback;
    } catch {
      return fallback;
    }
  }

  save(preferences: StudioAnalysisPreferences): boolean {
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return false;
    const validated = preferencesSchema.safeParse(preferences);
    if (!validated.success) return false;
    try {
      storage.setItem(storageKey(preferences.projectId), JSON.stringify(validated.data));
      return true;
    } catch {
      return false;
    }
  }
}
