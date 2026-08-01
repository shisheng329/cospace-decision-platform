import { z } from "zod";
import type { SpatialAnalysisParameters, VisibilityProbe } from "@/domain/types";

export const ANALYSIS_STORAGE_PREFIX = "cospace.studio-analysis";
export const ANALYSIS_SCHEMA_VERSION = "1.1.0";
export type PrimaryAnalysisLayer = "green-ratio" | "sunlight" | "wind" | "visibility";
export type AnalysisAuxiliaryVisibility = { grid: boolean; unitOutlines: boolean; unitNames: boolean };
export type StudioAnalysisPreferences = {
  schemaVersion: "1.1.0";
  projectId: string;
  activeLayer?: PrimaryAnalysisLayer;
  opacity: number;
  auxiliary: AnalysisAuxiliaryVisibility;
  visibilityProbes: VisibilityProbe[];
  activeProbeId?: string;
  spatialAnalysisParameters: SpatialAnalysisParameters;
};
const probeSchema = z.object({ id: z.string().min(1), name: z.string().min(1).optional(), row: z.number().int(), col: z.number().int(), eyeHeightM: z.number().finite(), headingDeg: z.number().finite(), horizontalFovDeg: z.number().finite(), maxDistanceM: z.number().finite(), status: z.enum(["valid", "invalid_occupied", "invalid_restricted", "invalid_outside"]).optional() });
const parametersSchema = z.object({ sunlight: z.object({ azimuthDeg: z.number().finite(), elevationDeg: z.number().finite() }), wind: z.object({ directionDeg: z.number().finite(), referenceSpeed: z.number().positive() }), visibility: z.object({ defaultEyeHeightM: z.number().positive() }) });
const schema = z.object({ schemaVersion: z.literal(ANALYSIS_SCHEMA_VERSION), projectId: z.string().min(1), activeLayer: z.enum(["green-ratio", "sunlight", "wind", "visibility"]).optional(), opacity: z.number().min(0.1).max(0.9), auxiliary: z.object({ grid: z.boolean(), unitOutlines: z.boolean(), unitNames: z.boolean() }), visibilityProbes: z.array(probeSchema).max(10), activeProbeId: z.string().min(1).optional(), spatialAnalysisParameters: parametersSchema });
const legacySchema = z.object({ schemaVersion: z.literal("1.0.0"), projectId: z.string().min(1), activeLayer: z.enum(["green-ratio", "sunlight", "wind", "visibility"]).optional(), opacity: z.number().min(0.1).max(0.9), auxiliary: z.object({ grid: z.boolean(), unitOutlines: z.boolean(), unitNames: z.boolean() }), probe: probeSchema.optional() });
export function defaultSpatialAnalysisParameters(): SpatialAnalysisParameters { return { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } }; }
export function defaultAnalysisPreferences(projectId: string): StudioAnalysisPreferences { return { schemaVersion: ANALYSIS_SCHEMA_VERSION, projectId, opacity: 0.55, auxiliary: { grid: true, unitOutlines: true, unitNames: true }, visibilityProbes: [], spatialAnalysisParameters: defaultSpatialAnalysisParameters() }; }
function resolveStorage(explicit?: Storage) { return explicit ?? (typeof window === "undefined" ? undefined : window.localStorage); }
const storageKey = (projectId: string) => `${ANALYSIS_STORAGE_PREFIX}.${projectId}.v1`;
export class LocalStorageAnalysisRepository {
  constructor(private readonly explicitStorage?: Storage) {}
  load(projectId: string): StudioAnalysisPreferences { const fallback = defaultAnalysisPreferences(projectId); const storage = resolveStorage(this.explicitStorage); if (!storage) return fallback; try { const raw = storage.getItem(storageKey(projectId)); if (!raw) return fallback; const parsed: unknown = JSON.parse(raw); const current = schema.safeParse(parsed); if (current.success && current.data.projectId === projectId) return current.data; const legacy = legacySchema.safeParse(parsed); if (!legacy.success || legacy.data.projectId !== projectId) return fallback; const probe = legacy.data.probe ? { ...legacy.data.probe, name: legacy.data.probe.name ?? "\u89c6\u70b91" } : undefined; const migrated = { ...fallback, activeLayer: legacy.data.activeLayer, opacity: legacy.data.opacity, auxiliary: legacy.data.auxiliary, visibilityProbes: probe ? [probe] : [], activeProbeId: probe?.id }; this.save(migrated); return migrated; } catch { return fallback; } }
  save(preferences: StudioAnalysisPreferences): boolean { const storage = resolveStorage(this.explicitStorage); const validated = schema.safeParse(preferences); if (!storage || !validated.success) return false; try { storage.setItem(storageKey(preferences.projectId), JSON.stringify(validated.data)); return true; } catch { return false; } }
}