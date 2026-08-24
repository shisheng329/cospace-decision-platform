import { z } from "zod";
import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import { NEGATION_MARKERS, resolveExplicitSpatialAnchor, resolveNegatedSpatialAnchorRegionIds } from "./spatial-direction";

const boundedText = (max: number) => z.string().trim().min(1).max(max);
const displayCodeSchema = z.string().regex(/^[A-Z]+[1-9][0-9]*$/);
const projectCodeSchema = z.string().regex(/^[A-Z]+$/);
const decisionModeSchema = z.enum(["analyze", "optimize", "add", "move", "rotate", "remove"]);
const operationModeSchema = z.enum(["add", "move", "rotate", "remove"]);
const assumptionSchema = z.object({
  description: boundedText(500),
  requiresConfirmation: z.boolean()
}).strict();
const intentSchema = z.object({
  mode: decisionModeSchema,
  goals: z.array(z.object({
    metricId: boundedText(100),
    direction: z.enum(["increase", "decrease", "preserve", "assess"]),
    priority: z.enum(["primary", "secondary"]),
    regionId: boundedText(100).optional()
  }).strict()).max(8),
  regionIds: z.array(boundedText(100)).max(8),
  referencedDisplayCodes: z.array(displayCodeSchema).max(20),
  protectedDisplayCodes: z.array(displayCodeSchema),
  forbiddenOperations: z.array(operationModeSchema).max(4),
  preferredOperations: z.array(operationModeSchema).max(4),
  maxOverallScoreDecrease: z.number().finite().min(0).max(100).optional(),
  spaceUnitReferences: z.array(z.object({
    projectCode: projectCodeSchema.optional(),
    name: boundedText(200).optional()
  }).strict().refine((value) => value.projectCode || value.name, "SpaceUnit reference requires a code or name")).max(12)
}).strict();
const evidenceSchema = z.object({
  evidenceId: boundedText(120),
  kind: z.enum(["score", "dimension", "indicator", "analysis", "selection", "constraint", "definition"]),
  label: boundedText(200),
  value: z.union([z.string().max(300), z.number().finite(), z.null()]).optional(),
  unit: z.string().max(40).optional(),
  status: z.string().max(100).optional()
}).strict();
const capabilitySchema = z.object({
  capabilityId: boundedText(100),
  label: boundedText(200),
  description: boundedText(500),
  supported: z.boolean(),
  modes: z.array(decisionModeSchema).max(6)
}).strict();
const semanticContextSchema = z.object({
  locale: z.enum(["zh", "en"]),
  projectName: boundedText(200),
  designName: z.string().max(200).optional(),
  placementCapacity: z.number().int().positive().max(10_000),
  selection: z.object({ displayCode: displayCodeSchema, name: boundedText(200), category: boundedText(100) }).strict().optional(),
  references: z.array(z.object({ displayCode: displayCodeSchema, name: boundedText(200), category: boundedText(100) }).strict()),
  regions: z.array(z.object({ regionId: boundedText(100), label: boundedText(200), aliases: z.array(boundedText(100)).max(20) }).strict()).max(30),
  spatialDirectionReference: z.object({
    northAngleDeg: z.number().finite(),
    viewportTopCardinal: z.enum(["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"])
  }).strict(),
  evaluation: z.object({
    overall: z.object({ label: boundedText(200), value: z.number().finite(), unit: z.string().max(40).optional(), evidenceId: boundedText(120) }).strict().optional(),
    dimensions: z.array(z.object({ metricId: boundedText(100), label: boundedText(200), value: z.number().finite(), unit: z.string().max(40).optional(), evidenceId: boundedText(120) }).strict()).max(20),
    indicators: z.array(z.object({ metricId: boundedText(100), label: boundedText(200), value: z.number().finite(), unit: z.string().max(40).optional(), evidenceId: boundedText(120) }).strict()).max(50)
  }).strict(),
  analysis: z.array(z.object({ metricId: boundedText(100), label: boundedText(200), value: z.number().finite().nullable(), unit: z.string().max(40), status: z.string().max(100), evidenceId: boundedText(120) }).strict()).max(20),
  evidenceCatalog: z.array(evidenceSchema).max(100),
  capabilityCatalog: z.array(capabilitySchema).max(30),
  metricCatalog: z.array(z.object({
    metricId: boundedText(100),
    label: boundedText(200),
    aliases: z.array(boundedText(100)).max(20),
    valueBasis: z.enum(["raw", "score", "analysis", "geometry"]),
    objectiveKind: z.enum(["maximize", "minimize", "toward-target", "within-range", "score-optimize"]),
    planningSupport: z.enum(["actionable", "composite", "analyze-only"]),
    verifiedDefinition: boundedText(1000),
    verifiedCalculationBasis: boundedText(1000),
    formulaId: z.string().max(120).optional(),
    formulaVersion: z.string().max(120).optional(),
    precisionBoundary: boundedText(1000),
    definitionEvidenceId: boundedText(120)
  }).strict()).max(50),
  availableSpaceUnits: z.array(z.object({ projectCode: projectCodeSchema.optional(), name: boundedText(200), category: boundedText(100) }).strict()).max(100)
}).strict();

export const DecisionAssistantRequestEnvelopeSchema = z.object({
  projectId: boundedText(200),
  designId: z.string().max(200).optional(),
  workingRevisionId: boundedText(200),
  contextFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  turnId: boundedText(200),
  requestId: boundedText(200),
  recoveryOfRequestId: boundedText(200).optional(),
  message: boundedText(2000),
  recentConversation: z.array(z.object({
    turnId: boundedText(200),
    role: z.enum(["user", "assistant"]),
    content: boundedText(1000),
    source: z.enum(["provider", "local_deterministic", "planner_outcome"]).optional()
  }).strict()).max(12),
  semanticContext: semanticContextSchema
}).strict().superRefine((value, context) => {
  const totalHistoryLength = value.recentConversation.reduce((total, message) => total + message.content.length, 0);
  if (totalHistoryLength > 6000) context.addIssue({ code: "custom", path: ["recentConversation"], message: "Conversation exceeds the 6000 character limit" });
});

const claimSchema = z.object({
  evidenceId: boundedText(120),
  claimType: z.enum(["supports", "weakness", "strength", "constraint", "selection"])
}).strict();

export const AssistantDecisionResponseSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("answer"),
    message: boundedText(2000),
    evidenceRefs: z.array(boundedText(120)).max(30),
    claims: z.array(claimSchema).max(30)
  }).strict(),
  z.object({
    type: z.literal("clarification"),
    message: boundedText(2000),
    missingFields: z.array(boundedText(100)).max(20),
    assumptions: z.array(assumptionSchema).max(20),
    intentDraft: intentSchema.optional()
  }).strict(),
  z.object({
    type: z.literal("intent"),
    message: boundedText(2000),
    executableRequested: z.boolean(),
    evidenceRefs: z.array(boundedText(120)).max(30),
    claims: z.array(claimSchema).max(30),
    assumptions: z.array(assumptionSchema).max(20),
    intent: intentSchema
  }).strict()
]);

export type DecisionAssistantValidationDiagnostic = {
  category: "missing_required_field" | "unknown_field" | "wrong_type" | "invalid_enum" | "constraint";
  path: string;
  expectedType?: string;
  receivedType?: "undefined" | "null" | "array" | "object" | "string" | "number" | "boolean";
};

export class DecisionAssistantValidationError extends Error {
  readonly code = "DECISION_ASSISTANT_INVALID" as const;
  constructor(
    message: string,
    readonly issues: string[],
    readonly diagnostics: DecisionAssistantValidationDiagnostic[] = []
  ) {
    super(message);
    this.name = "DecisionAssistantValidationError";
  }
}

export class DecisionAssistantSemanticValidationError extends DecisionAssistantValidationError {
  constructor(message: string, issues: string[]) {
    super(message, issues);
    this.name = "DecisionAssistantSemanticValidationError";
  }
}

const sensitiveDiagnosticField = /password|secret|token|key|prompt|context|message|content|authorization/i;

function sanitizeDiagnosticSegment(segment: PropertyKey) {
  const raw = String(segment).slice(0, 80);
  if (sensitiveDiagnosticField.test(raw)) return "redacted";
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]/g, "_");
  return sanitized || "field";
}

function diagnosticPath(path: PropertyKey[], extra?: PropertyKey) {
  const segments = [...path, ...(extra === undefined ? [] : [extra])].map(sanitizeDiagnosticSegment);
  return (segments.join(".") || "response").slice(0, 160);
}

function valueAtPath(value: unknown, path: PropertyKey[]) {
  let current = value;
  for (const segment of path) {
    if (current === null || typeof current !== "object") return undefined;
    if (typeof segment !== "string" && typeof segment !== "number") return undefined;
    current = Reflect.get(current, segment);
  }
  return current;
}

function receivedType(value: unknown): DecisionAssistantValidationDiagnostic["receivedType"] {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return undefined;
}

function structuredZodDiagnostics(error: z.ZodError, value: unknown) {
  return error.issues.flatMap<DecisionAssistantValidationDiagnostic>((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({
        category: "unknown_field",
        path: diagnosticPath(issue.path, key),
        receivedType: receivedType(valueAtPath(value, [...issue.path, key]))
      }));
    }
    const actual = valueAtPath(value, issue.path);
    if (issue.code === "invalid_type") {
      return [{
        category: actual === undefined ? "missing_required_field" : "wrong_type",
        path: diagnosticPath(issue.path),
        expectedType: String(issue.expected).replace(/[^a-zA-Z0-9_|-]/g, "_").slice(0, 80),
        receivedType: receivedType(actual)
      }];
    }
    if (issue.code === "invalid_value") {
      return [{ category: "invalid_enum", path: diagnosticPath(issue.path), expectedType: "enum", receivedType: receivedType(actual) }];
    }
    return [{ category: "constraint", path: diagnosticPath(issue.path), receivedType: receivedType(actual) }];
  }).slice(0, 12);
}

function countUnit(origin: "array" | "string" | (string & {})) {
  return origin === "array" ? "items" : origin === "string" ? "characters" : "entries";
}

// Repair feedback for the provider. Every message must stay actionable without
// embedding model-provided values: invalid_value intentionally reports the
// allowed options instead of the received value.
function compactZodIssues(error: z.ZodError) {
  return error.issues.slice(0, 12).map((issue) => {
    const field = diagnosticPath(issue.path);
    if (issue.code === "unrecognized_keys") return `unknown field at ${field}: ${issue.keys.map(sanitizeDiagnosticSegment).join(", ")} is not a valid field`;
    if (issue.code === "invalid_type") return `invalid type at ${field}: expected ${issue.expected}`;
    if (issue.code === "invalid_value") return `invalid enum at ${field}: expected one of ${issue.values.map((value) => String(value)).join(", ")}`;
    if (issue.code === "invalid_format") return `invalid field at ${field}: value must match ${issue.pattern ?? issue.format}`;
    if (issue.code === "too_big") return `invalid field at ${field}: expected at most ${issue.maximum} ${countUnit(issue.origin)}`;
    if (issue.code === "too_small") return `invalid field at ${field}: expected at least ${issue.minimum} ${countUnit(issue.origin)}`;
    if (issue.code === "custom") return `invalid field at ${field}: ${String(issue.message).replace(/[^\x20-\x7E]/g, "").slice(0, 120)}`;
    return `invalid field at ${field}`;
  });
}

export function parseDecisionAssistantRequest(value: unknown): DecisionAssistantRequestEnvelope {
  const result = DecisionAssistantRequestEnvelopeSchema.safeParse(value);
  if (!result.success) throw new DecisionAssistantValidationError("Invalid decision assistant request", compactZodIssues(result.error), structuredZodDiagnostics(result.error, value));
  return result.data;
}

/**
 * Well-known claimType synonyms the provider emits despite the enum contract.
 * Mapping them at the boundary avoids a full repair round-trip while unknown
 * values still fail validation instead of being guessed.
 */
const CLAIM_TYPE_SYNONYMS: Record<string, string> = {
  support: "supports",
  positive: "strength",
  improve: "strength",
  improvement: "strength",
  improved: "strength",
  negative: "weakness",
  weak: "weakness",
  decline: "weakness",
  decreased: "weakness",
  constrains: "constraint",
  selected: "selection"
};

function normalizeClaimTypes(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const claims = Reflect.get(value, "claims");
  if (!Array.isArray(claims)) return value;
  const normalized = claims.map((claim) => {
    if (claim === null || typeof claim !== "object" || Array.isArray(claim)) return claim;
    const claimType = Reflect.get(claim, "claimType");
    if (typeof claimType !== "string") return claim;
    const mapped = CLAIM_TYPE_SYNONYMS[claimType.trim().toLowerCase()];
    return mapped ? { ...claim, claimType: mapped } : claim;
  });
  return { ...value, claims: normalized };
}

export function parseAssistantDecisionResponse(value: unknown): AssistantDecisionResponse {
  const result = AssistantDecisionResponseSchema.safeParse(normalizeClaimTypes(value));
  if (!result.success) throw new DecisionAssistantValidationError("Invalid decision assistant response", compactZodIssues(result.error), structuredZodDiagnostics(result.error, value));
  return result.data;
}

export function validateAssistantDecisionSemantics(response: AssistantDecisionResponse, request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse {
  const evidenceIds = new Set(request.semanticContext.evidenceCatalog.map((item) => item.evidenceId));
  const displayCodes = new Set(request.semanticContext.references.map((item) => item.displayCode));
  if (request.semanticContext.selection) displayCodes.add(request.semanticContext.selection.displayCode);
  const metricIds = new Set(request.semanticContext.metricCatalog.map((item) => item.metricId));
  const regionIds = new Set(request.semanticContext.regions.map((item) => item.regionId));
  const spaceUnitCodes = new Set(request.semanticContext.availableSpaceUnits.flatMap((item) => item.projectCode ? [item.projectCode] : []));
  const spaceUnitNames = new Set(request.semanticContext.availableSpaceUnits.map((item) => item.name));
  const issues: string[] = [];
  const checkEvidence = (ids: string[]) => ids.forEach((id) => { if (!evidenceIds.has(id)) issues.push(`unknown evidenceId: ${id}`); });
  if (response.type !== "clarification") {
    checkEvidence(response.evidenceRefs);
    checkEvidence(response.claims.map((claim) => claim.evidenceId));
  }
  if (response.type === "answer") {
    const normalizedAnswer = response.message.toLocaleLowerCase().replace(/\s+/g, "");
    const mentionsMetric = request.semanticContext.metricCatalog.some((metric) => [metric.label, ...metric.aliases]
      .some((anchor) => anchor.length >= 2 && normalizedAnswer.includes(anchor.toLocaleLowerCase().replace(/\s+/g, ""))));
    if (mentionsMetric && response.evidenceRefs.length === 0) issues.push("metric answer missing evidence reference");
  }
  const intent = response.type === "intent" ? response.intent : response.type === "clarification" ? response.intentDraft : undefined;
  if (intent) {
    if (intent.protectedDisplayCodes.length > request.semanticContext.placementCapacity) issues.push("protected placements exceed canvas capacity");
    const supportedModes = new Set(request.semanticContext.capabilityCatalog.filter((item) => item.supported).flatMap((item) => item.modes));
    if (!supportedModes.has(intent.mode)) issues.push(`unsupported intent mode: ${intent.mode}`);
    const forbidden = new Set(intent.forbiddenOperations);
    intent.preferredOperations.forEach((operation) => { if (forbidden.has(operation)) issues.push(`operation is both preferred and forbidden: ${operation}`); });
    if ((intent.mode === "add" || intent.mode === "move" || intent.mode === "rotate" || intent.mode === "remove") && forbidden.has(intent.mode)) issues.push(`intent mode is forbidden: ${intent.mode}`);
    intent.goals.forEach((goal) => {
      if (!metricIds.has(goal.metricId)) issues.push(`unknown metricId: ${goal.metricId}`);
      if (goal.regionId && !regionIds.has(goal.regionId)) issues.push(`unknown regionId: ${goal.regionId}`);
    });
    intent.regionIds.forEach((id) => { if (!regionIds.has(id)) issues.push(`unknown regionId: ${id}`); });
    [...intent.referencedDisplayCodes, ...intent.protectedDisplayCodes].forEach((code) => { if (!displayCodes.has(code)) issues.push(`unknown displayCode: ${code}`); });
    intent.spaceUnitReferences.forEach((reference) => {
      if (reference.projectCode && !spaceUnitCodes.has(reference.projectCode)) issues.push(`unknown SpaceUnit projectCode: ${reference.projectCode}`);
      if (reference.name && !spaceUnitNames.has(reference.name)) issues.push(`unknown SpaceUnit name: ${reference.name}`);
    });
  }
  const normalizedMessage = request.message.toLocaleLowerCase().replace(/\s+/g, "");
  // Explicit metric anchors: same negation vocabulary as spatial directions,
  // and the same longest-matched-alias disambiguation used by the planner so
  // overlapping aliases ("开敞程度" vs "开敞") do not force two goals.
  const metricAnchorMatches = request.semanticContext.metricCatalog.flatMap((metric) => {
    const anchors = [metric.label, ...metric.aliases];
    return anchors.flatMap((alias) => {
      const normalizedAlias = alias.toLocaleLowerCase().replace(/\s+/g, "");
      const position = normalizedMessage.indexOf(normalizedAlias);
      if (normalizedAlias.length < 2 || position < 0) return [];
      const prefix = normalizedMessage.slice(Math.max(0, position - 8), position);
      if (NEGATION_MARKERS.some((marker) => prefix.endsWith(marker))) return [];
      return [{ metricId: metric.metricId, alias: normalizedAlias, composite: metric.planningSupport === "composite" }];
    });
  });
  const explicitMetricIds = [...new Map(metricAnchorMatches
    .sort((left, right) => right.alias.length - left.alias.length)
    .filter((match, index, all) => !all.some((other, otherIndex) => otherIndex < index
      && other.alias.includes(match.alias) && other.metricId !== match.metricId && !match.composite))
    .map((match) => [match.metricId, match.metricId])).values()];
  if (intent && explicitMetricIds.length > 0) {
    const responseMetrics = new Set(intent.goals.map((goal) => goal.metricId));
    explicitMetricIds.forEach((metricId) => { if (!responseMetrics.has(metricId)) issues.push(`explicit metric anchor omitted: ${metricId}`); });
  }
  const explicitUnitNameAnchors = request.semanticContext.availableSpaceUnits.filter((unit) => {
    const anchors = [unit.name, ...(unit.projectCode ? [unit.projectCode] : [])];
    return anchors.some((anchor) => {
      const normalizedAnchor = anchor.toLocaleLowerCase().replace(/\s+/g, "");
      return normalizedAnchor.length >= 2 && normalizedMessage.includes(normalizedAnchor);
    });
  });
  if (intent && explicitUnitNameAnchors.length > 0 && intent.referencedDisplayCodes.length === 0 && intent.spaceUnitReferences.length === 0) {
    const hasRegion = intent.regionIds.length > 0 || intent.goals.some((goal) => goal.regionId);
    if (hasRegion) {
      issues.push(`unit-type anchor collapsed into a generic region: ${explicitUnitNameAnchors.map((unit) => unit.name).slice(0, 4).join("/")}`);
    }
  }
  const explicitDisplayCodes = request.semanticContext.references.flatMap((reference) => {
    const normalizedCode = reference.displayCode.toLocaleLowerCase().replace(/\s+/g, "");
    return normalizedCode.length >= 2 && normalizedMessage.includes(normalizedCode) ? [reference.displayCode] : [];
  });
  if (intent && explicitDisplayCodes.length > 0) {
    const represented = new Set([
      ...intent.referencedDisplayCodes,
      ...intent.protectedDisplayCodes,
      ...intent.spaceUnitReferences.flatMap((reference) => reference.projectCode ? [reference.projectCode] : [])
    ]);
    explicitDisplayCodes.forEach((code) => { if (!represented.has(code)) issues.push(`explicit display code anchor omitted: ${code}`); });
  }
  const explicitSpatialAnchor = resolveExplicitSpatialAnchor(
    request.message,
    request.semanticContext.spatialDirectionReference.northAngleDeg
  );
  if (intent && explicitSpatialAnchor) {
    const responseRegions = new Set([
      ...intent.regionIds,
      ...intent.goals.flatMap((goal) => goal.regionId ? [goal.regionId] : [])
    ]);
    if (!responseRegions.has(explicitSpatialAnchor.regionId)) {
      issues.push(`explicit spatial anchor conflicts with model region: ${explicitSpatialAnchor.regionId}`);
    }
  }
  const negatedRegions = resolveNegatedSpatialAnchorRegionIds(request.message);
  if (intent && negatedRegions.length > 0) {
    const responseRegions = new Set([
      ...intent.regionIds,
      ...intent.goals.flatMap((goal) => goal.regionId ? [goal.regionId] : [])
    ]);
    negatedRegions.forEach((regionId) => {
      if (responseRegions.has(regionId)) issues.push(`explicitly negated region used: ${regionId}`);
    });
  }
  if (issues.length > 0) throw new DecisionAssistantSemanticValidationError("Decision assistant response references unknown catalog data", [...new Set(issues)].slice(0, 12));
  return response;
}
