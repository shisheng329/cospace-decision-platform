import { z } from "zod";
import type {
  CandidateLayout,
  Design,
  DesignMigrationDiagnostics,
  DesignStorageEnvelopeV1,
  DesignVersion,
  DesignVersionSource,
  WorkingLayoutRevision
} from "@/domain/design";
import type { DesignLayout, EvaluationResult, PlacedSpaceUnit } from "@/domain/types";

export const LEGACY_DESIGN_STORAGE_KEY = "cospace.design-layouts.v0";
export const DESIGN_STORAGE_KEY = "cospace.designs.v1";
const DESIGN_SCHEMA_VERSION = "1.0.0";

const placementSchema = z.object({
  id: z.string().min(1),
  spaceUnitId: z.string().min(1),
  row: z.number().int(),
  col: z.number().int(),
  rotationDeg: z.number(),
  locked: z.boolean().optional()
});

const legacyDesignSchema = z.object({
  designId: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  nickname: z.string(),
  role: z.enum(["student", "designer", "manager", "public", "other"]).optional(),
  placedUnits: z.array(placementSchema),
  evaluationResult: z.unknown().optional(),
  environmentLayers: z.unknown().optional(),
  scoreResult: z.unknown().optional(),
  simulationResult: z.unknown().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  schemaVersion: z.string(),
  projectVersion: z.string(),
  ruleSetVersion: z.string(),
  simulationVersion: z.string()
}).passthrough();

const designSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  nickname: z.string(),
  role: z.enum(["student", "designer", "manager", "public", "other"]).optional(),
  currentVersionId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string()
});

const versionSchema = z.object({
  id: z.string().min(1),
  designId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  parentVersionId: z.string().optional(),
  source: z.enum(["save", "migration", "restore", "candidate"]),
  restoredFromVersionId: z.string().optional(),
  placedUnits: z.array(placementSchema),
  evaluationResult: z.unknown().optional(),
  environmentLayers: z.unknown().optional(),
  createdAt: z.string(),
  schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
  projectVersion: z.string(),
  ruleSetVersion: z.string(),
  simulationVersion: z.string()
});

const revisionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().optional(),
  baseVersionId: z.string().optional(),
  revisionNumber: z.number().int().positive(),
  placedUnits: z.array(placementSchema),
  createdAt: z.string()
});

const operationSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("add"), placement: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("remove"), placement: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("move"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("rotate"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("set-locked"), before: placementSchema, after: placementSchema })
]);

const candidateSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().optional(),
  title: z.string(),
  source: z.enum(["local-demo", "ai", "collaboration"]),
  baseRevisionId: z.string().min(1),
  operations: z.array(z.object({
    operation: operationSchema,
    state: z.enum(["pending", "accepted", "rejected", "invalid"]),
    validationStatus: z.enum([
      "valid", "out_of_boundary", "blocked", "collision", "invalid_by_rule",
      "locked", "not_found", "already_exists", "stale_operation", "invalid_transaction"
    ]).optional()
  })),
  status: z.enum(["pending", "partially_accepted", "accepted", "rejected", "stale"]),
  createdAt: z.string(),
  updatedAt: z.string()
});

const envelopeSchema = z.object({
  schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
  designs: z.array(designSchema),
  versions: z.array(versionSchema),
  workingRevisions: z.array(revisionSchema),
  candidates: z.array(candidateSchema),
  migration: z.object({
    attempted: z.boolean(),
    migratedCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    issues: z.array(z.string())
  })
});

function emptyEnvelope(): DesignStorageEnvelopeV1 {
  return {
    schemaVersion: DESIGN_SCHEMA_VERSION,
    designs: [],
    versions: [],
    workingRevisions: [],
    candidates: [],
    migration: { attempted: false, migratedCount: 0, skippedCount: 0, issues: [] }
  };
}

function clonePlacements(placedUnits: PlacedSpaceUnit[]) {
  return placedUnits.map((placement) => ({ ...placement }));
}

function isPlatformV2Evaluation(value: unknown): value is EvaluationResult {
  return Boolean(value
    && typeof value === "object"
    && "formulaVersion" in value
    && value.formulaVersion === "platform_v2"
    && "dimensions" in value
    && Array.isArray(value.dimensions));
}
function resolveStorage(explicit?: Storage) {
  if (explicit) return explicit;
  return typeof window === "undefined" ? undefined : window.localStorage;
}

export class LocalStorageDesignRepository {
  private cachedEnvelope?: DesignStorageEnvelopeV1;

  constructor(private readonly explicitStorage?: Storage) {}

  private readEnvelope(): DesignStorageEnvelopeV1 {
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return emptyEnvelope();
    const rawV1 = storage.getItem(DESIGN_STORAGE_KEY);
    let invalidV1 = false;
    if (rawV1) {
      try {
        const parsed = envelopeSchema.safeParse(JSON.parse(rawV1));
        if (parsed.success) return parsed.data as DesignStorageEnvelopeV1;
        invalidV1 = true;
      } catch {
        // Preserve invalid v1 data and attempt recovery from the untouched v0 key.
        invalidV1 = true;
      }
    }
    if (this.cachedEnvelope) return this.cachedEnvelope;
    const migrated = this.migrateLegacy(storage);
    this.cachedEnvelope = migrated;
    try {
      if (!invalidV1) {
        storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(migrated));
      }
    } catch {
      // Keep v0 untouched; the same repository instance can still expose migrated data.
    }
    return migrated;
  }

  private writeEnvelope(envelope: DesignStorageEnvelopeV1) {
    const validated = envelopeSchema.parse(envelope) as DesignStorageEnvelopeV1;
    this.cachedEnvelope = validated;
    const storage = resolveStorage(this.explicitStorage);
    if (storage) storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(validated));
  }

  private migrateLegacy(storage: Storage): DesignStorageEnvelopeV1 {
    const raw = storage.getItem(LEGACY_DESIGN_STORAGE_KEY);
    if (!raw) return emptyEnvelope();
    const diagnostics: DesignMigrationDiagnostics = {
      attempted: true,
      migratedCount: 0,
      skippedCount: 0,
      issues: []
    };
    let records: unknown[];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        diagnostics.skippedCount = 1;
        diagnostics.issues.push("Legacy root is not an array.");
        return { ...emptyEnvelope(), migration: diagnostics };
      }
      records = parsed;
    } catch {
      diagnostics.skippedCount = 1;
      diagnostics.issues.push("Legacy JSON is invalid.");
      return { ...emptyEnvelope(), migration: diagnostics };
    }

    const envelope = { ...emptyEnvelope(), migration: diagnostics };
    const seen = new Set<string>();
    records.forEach((record, index) => {
      const parsed = legacyDesignSchema.safeParse(record);
      if (!parsed.success || seen.has(parsed.success ? parsed.data.designId : "")) {
        diagnostics.skippedCount += 1;
        diagnostics.issues.push(`Skipped legacy record ${index}.`);
        return;
      }
      const legacy = parsed.data as DesignLayout;
      seen.add(legacy.designId);
      const versionId = `version-${legacy.designId}-1`;
      envelope.designs.push({
        id: legacy.designId,
        projectId: legacy.projectId,
        title: legacy.title,
        nickname: legacy.nickname,
        role: legacy.role,
        currentVersionId: versionId,
        createdAt: legacy.createdAt,
        updatedAt: legacy.updatedAt
      });
      envelope.versions.push({
        id: versionId,
        designId: legacy.designId,
        versionNumber: 1,
        source: "migration",
        placedUnits: clonePlacements(legacy.placedUnits),
        evaluationResult: isPlatformV2Evaluation(legacy.evaluationResult) ? legacy.evaluationResult : undefined,
        environmentLayers: isPlatformV2Evaluation(legacy.evaluationResult) ? legacy.environmentLayers : undefined,
        createdAt: legacy.updatedAt,
        schemaVersion: DESIGN_SCHEMA_VERSION,
        projectVersion: legacy.projectVersion,
        ruleSetVersion: legacy.ruleSetVersion,
        simulationVersion: legacy.simulationVersion
      });
      diagnostics.migratedCount += 1;
    });
    return envelope;
  }

  getMigrationDiagnostics() {
    return this.readEnvelope().migration;
  }

  listDesignRecords(projectId?: string): Design[] {
    const records = this.readEnvelope().designs;
    return (projectId ? records.filter((design) => design.projectId === projectId) : records)
      .map((design) => ({ ...design }));
  }

  getDesignRecord(designId: string) {
    return this.listDesignRecords().find((design) => design.id === designId);
  }

  listVersions(designId: string): DesignVersion[] {
    return this.readEnvelope().versions
      .filter((version) => version.designId === designId)
      .sort((left, right) => right.versionNumber - left.versionNumber)
      .map((version) => ({ ...version, placedUnits: clonePlacements(version.placedUnits) }));
  }

  getVersion(versionId: string) {
    const version = this.readEnvelope().versions.find((candidate) => candidate.id === versionId);
    return version ? { ...version, placedUnits: clonePlacements(version.placedUnits) } : undefined;
  }

  listDesigns(projectId?: string): DesignLayout[] {
    return this.listDesignRecords(projectId)
      .map((design) => this.toLegacyLayout(design))
      .filter((design): design is DesignLayout => Boolean(design));
  }

  getDesign(designId: string) {
    const design = this.getDesignRecord(designId);
    return design ? this.toLegacyLayout(design) : undefined;
  }

  private toLegacyLayout(design: Design): DesignLayout | undefined {
    const version = this.getVersion(design.currentVersionId);
    if (!version) return undefined;
    return {
      designId: design.id,
      projectId: design.projectId,
      title: design.title,
      nickname: design.nickname,
      role: design.role,
      placedUnits: clonePlacements(version.placedUnits),
      evaluationResult: version.evaluationResult,
      environmentLayers: version.environmentLayers,
      createdAt: design.createdAt,
      updatedAt: design.updatedAt,
      schemaVersion: version.schemaVersion,
      projectVersion: version.projectVersion,
      ruleSetVersion: version.ruleSetVersion,
      simulationVersion: version.simulationVersion
    };
  }

  getSpaceUnitReferenceSummary(projectId: string, spaceUnitId: string) {
    const references = this.listDesigns(projectId)
      .map((design) => design.placedUnits.filter((unit) => unit.spaceUnitId === spaceUnitId).length)
      .filter((count) => count > 0);
    return {
      designCount: references.length,
      instanceCount: references.reduce((total, count) => total + count, 0)
    };
  }

  saveDesign(design: DesignLayout, source: DesignVersionSource = "save", restoredFromVersionId?: string): DesignVersion {
    const envelope = this.readEnvelope();
    const existing = envelope.designs.find((item) => item.id === design.designId);
    const versions = envelope.versions.filter((version) => version.designId === design.designId);
    const versionNumber = versions.reduce((max, version) => Math.max(max, version.versionNumber), 0) + 1;
    const versionId = `version-${design.designId}-${versionNumber}-${Date.now()}`;
    const version: DesignVersion = {
      id: versionId,
      designId: design.designId,
      versionNumber,
      parentVersionId: existing?.currentVersionId,
      source,
      restoredFromVersionId,
      placedUnits: clonePlacements(design.placedUnits),
      evaluationResult: design.evaluationResult,
      environmentLayers: design.environmentLayers,
      createdAt: design.updatedAt,
      schemaVersion: DESIGN_SCHEMA_VERSION,
      projectVersion: design.projectVersion,
      ruleSetVersion: design.ruleSetVersion,
      simulationVersion: design.simulationVersion
    };
    const record: Design = {
      id: design.designId,
      projectId: design.projectId,
      title: design.title,
      nickname: design.nickname,
      role: design.role,
      currentVersionId: versionId,
      createdAt: existing?.createdAt ?? design.createdAt,
      updatedAt: design.updatedAt
    };
    this.writeEnvelope({
      ...envelope,
      designs: existing
        ? envelope.designs.map((item) => item.id === record.id ? record : item)
        : [record, ...envelope.designs],
      versions: [...envelope.versions, version]
    });
    return version;
  }

  restoreVersion(designId: string, versionId: string, updatedAt = new Date().toISOString()) {
    const design = this.getDesignRecord(designId);
    const source = this.getVersion(versionId);
    if (!design || !source || source.designId !== designId) throw new Error("Design version not found.");
    return this.saveDesign({
      designId: design.id,
      projectId: design.projectId,
      title: design.title,
      nickname: design.nickname,
      role: design.role,
      placedUnits: source.placedUnits,
      evaluationResult: source.evaluationResult,
      environmentLayers: source.environmentLayers,
      createdAt: design.createdAt,
      updatedAt,
      schemaVersion: DESIGN_SCHEMA_VERSION,
      projectVersion: source.projectVersion,
      ruleSetVersion: source.ruleSetVersion,
      simulationVersion: source.simulationVersion
    }, "restore", source.id);
  }

  deleteDesign(designId: string) {
    const envelope = this.readEnvelope();
    this.writeEnvelope({
      ...envelope,
      designs: envelope.designs.filter((design) => design.id !== designId),
      versions: envelope.versions.filter((version) => version.designId !== designId),
      workingRevisions: envelope.workingRevisions.filter((revision) => revision.designId !== designId),
      candidates: envelope.candidates.filter((candidate) => candidate.designId !== designId)
    });
  }

  saveWorkingRevision(input: Omit<WorkingLayoutRevision, "id" | "revisionNumber" | "createdAt"> & { createdAt?: string }) {
    const envelope = this.readEnvelope();
    const matching = envelope.workingRevisions.filter((revision) =>
      revision.projectId === input.projectId && revision.designId === input.designId
    );
    const revisionNumber = matching.reduce((max, revision) => Math.max(max, revision.revisionNumber), 0) + 1;
    const revision: WorkingLayoutRevision = {
      ...input,
      id: `revision-${input.projectId}-${input.designId ?? "draft"}-${revisionNumber}-${Date.now()}`,
      revisionNumber,
      placedUnits: clonePlacements(input.placedUnits),
      createdAt: input.createdAt ?? new Date().toISOString()
    };
    this.writeEnvelope({ ...envelope, workingRevisions: [...envelope.workingRevisions, revision] });
    return revision;
  }

  getLatestWorkingRevision(projectId: string, designId?: string) {
    const revisions = this.readEnvelope().workingRevisions;
    const revision = designId === undefined
      ? [...revisions].reverse().find((item) => item.projectId === projectId)
      : revisions
        .filter((item) => item.projectId === projectId && item.designId === designId)
        .sort((left, right) => right.revisionNumber - left.revisionNumber)[0];
    return revision ? { ...revision, placedUnits: clonePlacements(revision.placedUnits) } : undefined;
  }

  saveCandidate(candidate: CandidateLayout) {
    const envelope = this.readEnvelope();
    const exists = envelope.candidates.some((item) => item.id === candidate.id);
    this.writeEnvelope({
      ...envelope,
      candidates: exists
        ? envelope.candidates.map((item) => item.id === candidate.id ? candidate : item)
        : [...envelope.candidates, candidate]
    });
    return candidate;
  }

  getActiveCandidate(projectId: string, designId?: string) {
    return [...this.readEnvelope().candidates].reverse().find((candidate) =>
      candidate.projectId === projectId
      && candidate.designId === designId
      && ["pending", "partially_accepted", "stale"].includes(candidate.status)
    );
  }
}
