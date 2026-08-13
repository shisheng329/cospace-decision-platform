import type { DecisionContext } from "@/domain/decision";

export type DecisionCryptoReadiness = {
  isSecureContext: boolean | undefined;
  hasCrypto: boolean;
  hasSubtle: boolean;
};

function canonicalize(value: unknown, path = "$", ancestors = new WeakSet<object>()): string | undefined {
  if (value === null) return "null";
  if (value === undefined) return undefined;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`DECISION_FINGERPRINT_NON_FINITE_NUMBER:${path}`);
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new Error("DECISION_FINGERPRINT_CIRCULAR_VALUE:" + path);
    ancestors.add(value);
    try {
      const serializedItems: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!(index in value)) throw new Error("DECISION_FINGERPRINT_UNDEFINED_ARRAY_VALUE:" + path + "[" + index + "]");
        const serialized = canonicalize(value[index], path + "[" + index + "]", ancestors);
        if (serialized === undefined) throw new Error("DECISION_FINGERPRINT_UNDEFINED_ARRAY_VALUE:" + path + "[" + index + "]");
        serializedItems.push(serialized);
      }
      return "[" + serializedItems.join(",") + "]";
    } finally {
      ancestors.delete(value);
    }
  }
  if (typeof value === "object") {
    if (ancestors.has(value)) throw new Error("DECISION_FINGERPRINT_CIRCULAR_VALUE:" + path);
    const record = value as Record<string, unknown>;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Error("DECISION_FINGERPRINT_UNSUPPORTED_VALUE:" + path);
    ancestors.add(value);
    try {
      const entries = Object.keys(record).sort().flatMap((key) => {
        const serialized = canonicalize(record[key], path + "." + key, ancestors);
        return serialized === undefined ? [] : [[JSON.stringify(key), serialized] as const];
      });
      return "{" + entries.map(([key, serialized]) => key + ":" + serialized).join(",") + "}";
    } finally {
      ancestors.delete(value);
    }
  }
  if (typeof value === "bigint") throw new Error(`DECISION_FINGERPRINT_UNSUPPORTED_VALUE:${path}`);
  throw new Error(`DECISION_FINGERPRINT_UNSUPPORTED_VALUE:${path}`);
}

export function canonicalSerialize(value: unknown): string {
  const serialized = canonicalize(value);
  if (serialized === undefined) throw new Error("DECISION_FINGERPRINT_UNDEFINED_ROOT");
  return serialized;
}

export function getDecisionCryptoReadiness(): DecisionCryptoReadiness {
  const cryptoApi = globalThis.crypto;
  return {
    isSecureContext: typeof window === "undefined" ? undefined : window.isSecureContext,
    hasCrypto: Boolean(cryptoApi),
    hasSubtle: Boolean(cryptoApi?.subtle)
  };
}

export async function sha256Fingerprint(value: unknown): Promise<string> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    const readiness = getDecisionCryptoReadiness();
    throw new Error(`DECISION_FINGERPRINT_UNAVAILABLE:${JSON.stringify(readiness)}`);
  }
  const bytes = new TextEncoder().encode(canonicalSerialize(value));
  const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeContextForFingerprint(context: DecisionContext): DecisionContext {
  const sortCells = <T extends { row: number; col: number }>(cells: T[]) => [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
  return {
    ...context,
    placements: [...context.placements]
      .map((placement) => ({ ...placement, footprint: [...placement.footprint].sort((a, b) => a.row - b.row || a.col - b.col) }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    availableSpaceUnits: [...context.availableSpaceUnits]
      .map((unit) => ({ ...unit, supportedSimulationLayers: [...unit.supportedSimulationLayers].sort(), metrics: { ...unit.metrics } }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    allowedOperations: [...context.allowedOperations].sort(),
    constraints: { ...context.constraints, lockedPlacementIds: [...context.constraints.lockedPlacementIds].sort() },
    grid: { ...context.grid, surfaces: [...context.grid.surfaces].sort((a, b) => a.row - b.row || a.col - b.col) },
    targetRegions: context.targetRegions
      ? [...context.targetRegions]
        .map((region) => ({ ...region, aliases: [...region.aliases].sort(), cells: sortCells(region.cells) }))
        .sort((a, b) => a.id.localeCompare(b.id))
      : undefined,
    metricCatalog: [...context.metricCatalog]
      .map((metric) => ({ ...metric, aliases: [...metric.aliases].sort() }))
      .sort((a, b) => a.metricId.localeCompare(b.metricId)),
    evaluation: context.evaluation ? {
      ...context.evaluation,
      dimensions: [...context.evaluation.dimensions]
        .map((dimension) => ({ ...dimension, indicators: [...dimension.indicators].sort((a, b) => a.indicatorId.localeCompare(b.indicatorId)) }))
        .sort((a, b) => a.dimensionId.localeCompare(b.dimensionId))
    } : undefined,
    analysisResults: [...context.analysisResults]
      .map((result) => ({
        ...result,
        cells: result.cells ? sortCells(result.cells) : undefined,
        intentTargetAggregate: result.intentTargetAggregate ? {
          ...result.intentTargetAggregate,
          cells: sortCells(result.intentTargetAggregate.cells)
        } : undefined
      }))
      .sort((a, b) => a.layerId.localeCompare(b.layerId)),
    intentTargetAggregate: context.intentTargetAggregate ? {
      ...context.intentTargetAggregate,
      cells: sortCells(context.intentTargetAggregate.cells)
    } : undefined
  };
}

export async function fingerprintDecisionContext(context: DecisionContext): Promise<string> {
  return sha256Fingerprint(normalizeContextForFingerprint(context));
}

export async function fingerprintLayout(context: DecisionContext): Promise<string> {
  return sha256Fingerprint({
    projectId: context.projectId,
    designId: context.designId,
    workingRevisionId: context.workingRevisionId,
    placements: context.placements,
    lockedPlacementIds: context.constraints.lockedPlacementIds
  });
}
