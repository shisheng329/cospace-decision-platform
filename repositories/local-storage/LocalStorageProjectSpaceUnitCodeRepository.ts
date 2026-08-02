import { z } from "zod";
import type { ProjectSpaceUnitCodeRegistry } from "@/domain/types";
import { allocateProjectSpaceUnitCodes } from "@/engines/placement-code-engine";

export const PROJECT_SPACE_UNIT_CODES_STORAGE_KEY = "cospace.project-space-unit-codes.v1";
const SCHEMA_VERSION = "1.0.0";

export const PROJECT_SPACE_UNIT_CODE_REGISTRY_PERSIST_FAILED = "PROJECT_SPACE_UNIT_CODE_REGISTRY_PERSIST_FAILED" as const;

export class ProjectSpaceUnitCodeRegistryError extends Error {
  readonly code = PROJECT_SPACE_UNIT_CODE_REGISTRY_PERSIST_FAILED;
  readonly recoverable = true;
  constructor(readonly projectId: string, cause?: unknown) {
    super(`${PROJECT_SPACE_UNIT_CODE_REGISTRY_PERSIST_FAILED}:${projectId}`);
    this.name = "ProjectSpaceUnitCodeRegistryError";
    if (cause) this.cause = cause;
  }
}

const registrySchema = z.object({
  projectId: z.string().min(1),
  codeBySpaceUnitId: z.record(z.string(), z.string().regex(/^[A-Z]+$/)),
  reservedCodes: z.array(z.string().regex(/^[A-Z]+$/))
});
const envelopeSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  registries: z.array(registrySchema)
});

function resolveStorage(explicit?: Storage) {
  if (explicit) return explicit;
  return typeof window === "undefined" ? undefined : window.localStorage;
}

function sameRegistry(left: ProjectSpaceUnitCodeRegistry, right: ProjectSpaceUnitCodeRegistry) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export class LocalStorageProjectSpaceUnitCodeRepository {
  constructor(private readonly explicitStorage?: Storage) {}

  private read() {
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return { schemaVersion: SCHEMA_VERSION, registries: [] };
    try {
      const raw = storage.getItem(PROJECT_SPACE_UNIT_CODES_STORAGE_KEY);
      if (!raw) return { schemaVersion: SCHEMA_VERSION, registries: [] };
      const parsed = envelopeSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : { schemaVersion: SCHEMA_VERSION, registries: [] };
    } catch {
      return { schemaVersion: SCHEMA_VERSION, registries: [] };
    }
  }

  resolve(
    initial: ProjectSpaceUnitCodeRegistry,
    customUnits: Array<{ id: string; createdAt?: string }>,
    referencedUnits: Array<{ id: string; createdAt?: string }> = []
  ): ProjectSpaceUnitCodeRegistry {
    const envelope = this.read();
    const stored = envelope.registries.find((item) => item.projectId === initial.projectId);
    const mergedBase: ProjectSpaceUnitCodeRegistry = {
      projectId: initial.projectId,
      codeBySpaceUnitId: {
        ...(stored?.codeBySpaceUnitId ?? {}),
        ...initial.codeBySpaceUnitId
      },
      reservedCodes: [...new Set([
        ...initial.reservedCodes,
        ...(stored?.reservedCodes ?? []),
        ...Object.values(initial.codeBySpaceUnitId),
        ...Object.values(stored?.codeBySpaceUnitId ?? {})
      ])]
    };
    const resolved = allocateProjectSpaceUnitCodes(mergedBase, [...customUnits, ...referencedUnits]);
    if (stored && sameRegistry(stored, resolved)) return resolved;
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return resolved;
    const nextEnvelope = {
      schemaVersion: SCHEMA_VERSION,
      registries: [
        ...envelope.registries.filter((item) => item.projectId !== resolved.projectId),
        resolved
      ]
    };
    const validated = envelopeSchema.parse(nextEnvelope);
    try {
      storage.setItem(PROJECT_SPACE_UNIT_CODES_STORAGE_KEY, JSON.stringify(validated));
    } catch (error) {
      throw new ProjectSpaceUnitCodeRegistryError(initial.projectId, error);
    }
    return resolved;
  }
}
