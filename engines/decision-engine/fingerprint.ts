import type { DecisionContext } from "@/domain/decision";

function canonicalize(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("DECISION_FINGERPRINT_NON_FINITE_NUMBER");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "bigint") return JSON.stringify(`${value}n`);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
  }
  throw new Error("DECISION_FINGERPRINT_UNSUPPORTED_VALUE");
}

export function canonicalSerialize(value: unknown): string {
  return canonicalize(value);
}

export async function sha256Fingerprint(value: unknown): Promise<string> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error("DECISION_FINGERPRINT_UNAVAILABLE");
  const bytes = new TextEncoder().encode(canonicalSerialize(value));
  const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeContextForFingerprint(context: DecisionContext): DecisionContext {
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
    analysisResults: [...context.analysisResults].sort((a, b) => a.layerId.localeCompare(b.layerId))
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