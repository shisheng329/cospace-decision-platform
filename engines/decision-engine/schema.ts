import { z } from "zod";
import type { DecisionContext, DecisionProposal, DecisionProposalSnapshot, GroundedGoalSet } from "@/domain/decision";

const finiteNumber = z.number().finite();
const localizedTextSchema = z.object({ zh: z.string(), en: z.string() });
const gridCellSchema = z.object({ row: z.number().int(), col: z.number().int() });
const placementSchema = z.object({
  id: z.string().min(1),
  spaceUnitId: z.string().min(1),
  row: z.number().int(),
  col: z.number().int(),
  rotationDeg: finiteNumber,
  locked: z.boolean().optional(),
  instanceNumber: z.number().int().positive().optional()
});
const evidenceSchema = z.object({
  kind: z.enum(["computed", "heuristic", "constraint"]),
  label: z.string().min(1),
  value: z.union([z.string(), finiteNumber, z.null()]).optional(),
  unit: z.string().optional(),
  before: finiteNumber.nullable().optional(),
  after: finiteNumber.nullable().optional(),
  note: z.string().optional()
});
const operationSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(1), kind: z.literal("add"), placement: placementSchema }),
  z.object({ id: z.string().min(1), kind: z.literal("remove"), placement: placementSchema }),
  z.object({ id: z.string().min(1), kind: z.literal("move"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string().min(1), kind: z.literal("rotate"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string().min(1), kind: z.literal("set-locked"), before: placementSchema, after: placementSchema })
]);
const aggregateSchema = z.object({
  value: finiteNumber.nullable(),
  unit: z.string(),
  cellCount: z.number().int().nonnegative()
});
const targetAggregateSchema = z.object({
  targetType: z.enum(["central", "direction", "entrance", "selected-placement", "space-unit"]),
  label: z.string().min(1),
  cells: z.array(gridCellSchema),
  layers: z.record(z.string(), aggregateSchema),
  global: z.record(z.string(), aggregateSchema),
  evidence: z.array(evidenceSchema)
});
const targetRegionSchema = z.object({
  targetType: z.enum(["central", "direction", "entrance", "selected-placement", "space-unit"]),
  label: z.string().min(1),
  source: z.enum(["project", "template", "geometry"]),
  cells: z.array(gridCellSchema)
});
const analysisSummarySchema = z.object({
  layerId: z.string().min(1),
  analysisId: z.string().optional(),
  status: z.string().min(1),
  formulaVersion: z.string().min(1),
  inputFingerprint: z.string().min(1),
  summary: z.record(z.string(), z.union([finiteNumber, z.string(), z.null()])),
  aggregate: aggregateSchema.optional(),
  cells: z.array(z.object({ row: z.number().int(), col: z.number().int(), value: finiteNumber })).optional(),
  intentTargetAggregate: targetAggregateSchema.optional()
});
const requestBaselineSchema = z.object({
  contextFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  layoutFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  analysisSummary: z.array(analysisSummarySchema),
  targetRegion: targetRegionSchema.optional(),
  selectedPlacementId: z.string().optional(),
  selectedSpaceUnitId: z.string().optional()
});
const groundedGoalSchema = z.object({
  goalId: z.string().min(1),
  metricId: z.string().min(1),
  valueBasis: z.enum(["raw", "score", "analysis", "geometry"]),
  objectiveKind: z.enum(["maximize", "minimize", "toward-target", "within-range", "score-optimize"]),
  scope: z.enum(["global", "region"]),
  regionId: z.string().min(1).optional(),
  direction: z.enum(["increase", "decrease", "preserve", "assess"]),
  priority: z.enum(["primary", "secondary"]),
  target: finiteNumber.optional(),
  tolerance: finiteNumber.nonnegative().optional(),
  sourceMeaning: z.string().min(1)
}).strict();
const groundedGoalSetSchema = z.object({
  goalSetId: z.string().min(1),
  primaryGoals: z.array(groundedGoalSchema),
  secondaryGoals: z.array(groundedGoalSchema),
  hardConstraints: z.array(z.string()),
  softConstraints: z.array(z.string()),
  maxOverallScoreDecrease: finiteNumber.nonnegative().max(100).optional(),
  protectedDisplayCodes: z.array(z.string().min(1)),
  allowedOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  preferredOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  forbiddenOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  assumptions: z.array(z.string()),
  planningCoverage: z.array(z.object({
    goalId: z.string().min(1),
    sourceMeaning: z.string().min(1),
    metricId: z.string().min(1),
    label: z.string().min(1),
    priority: z.enum(["primary", "secondary"]),
    scope: z.enum(["global", "region"]),
    regionId: z.string().min(1).optional(),
    support: z.enum(["drives-planning", "evaluation-only", "unsupported", "infeasible"]),
    reason: z.string().min(1).optional()
  }).strict()).default([]),
  coverageCompleteness: z.enum(["complete", "legacy-limited"]),
  sourceRequirement: z.string().min(1),
  metricCatalogRevision: z.string().regex(/^[0-9a-f]{64}$/)
}).strict();
const goalSatisfactionSchema = z.object({
  goalId: z.string().min(1),
  metricId: z.string().min(1),
  label: z.string().min(1),
  valueBasis: z.enum(["raw", "score", "analysis", "geometry"]),
  scope: z.enum(["global", "region"]),
  priority: z.enum(["primary", "secondary"]),
  support: z.enum(["drives-planning", "evaluation-only", "unsupported", "infeasible"]),
  unit: z.string(),
  before: finiteNumber.nullable(),
  after: finiteNumber.nullable(),
  delta: finiteNumber.nullable(),
  normalizedDelta: finiteNumber,
  satisfied: z.boolean(),
  tradeoff: z.boolean()
}).strict();
const candidateOptionSchema = z.object({
  optionId: z.string().min(1),
  alternativeGroupId: z.string().min(1).optional(),
  title: z.string().min(1),
  operationIds: z.array(z.string().min(1)).min(1),
  rank: z.number().int().positive(),
  recommended: z.boolean(),
  evaluationRevisionId: z.string().min(1).optional(),
  evaluationContextFingerprint: z.string().min(1).optional(),
  goalSatisfaction: z.array(goalSatisfactionSchema),
  overallScoreDelta: finiteNumber.nullable(),
  summary: z.string().min(1)
}).strict();
const legacyRequestBaselineSchema = z.object({
  contextFingerprint: z.string().min(1),
  layoutFingerprint: z.string().min(1),
  analysisSummary: z.array(analysisSummarySchema),
  targetRegion: targetRegionSchema.optional(),
  selectedPlacementId: z.string().optional(),
  selectedSpaceUnitId: z.string().optional()
});
const visibilityProbeSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  row: z.number().int(),
  col: z.number().int(),
  eyeHeightM: finiteNumber,
  headingDeg: finiteNumber,
  horizontalFovDeg: finiteNumber,
  maxDistanceM: finiteNumber,
  status: z.enum(["valid", "invalid_occupied", "invalid_restricted", "invalid_outside"]).optional()
});

export const DecisionContextSchema = z.object({
  projectId: z.string().min(1),
  designId: z.string().optional(),
  workingRevisionId: z.string().min(1),
  projectVersion: z.string().min(1),
  placements: z.array(z.object({
    id: z.string().min(1),
    spaceUnitId: z.string().min(1),
    row: z.number().int(),
    col: z.number().int(),
    rotationDeg: finiteNumber,
    locked: z.boolean(),
    instanceNumber: z.number().int().positive().optional(),
    displayCode: z.string().regex(/^[A-Z]+(?:[1-9][0-9]*)?$/).optional(),
    footprint: z.array(gridCellSchema)
  })),
  availableSpaceUnits: z.array(z.object({
    id: z.string().min(1),
    displayCode: z.string().regex(/^[A-Z]+$/).optional(),
    name: localizedTextSchema,
    category: z.string().min(1),
    footprint: z.object({ w: z.number().int().positive(), h: z.number().int().positive() }),
    heightM: finiteNumber,
    rotatable: z.boolean(),
    metrics: z.record(z.string(), finiteNumber),
    supportedSimulationLayers: z.array(z.string())
  })),
  selectedPlacementId: z.string().optional(),
  selectedSpaceUnitId: z.string().optional(),
  grid: z.object({
    rows: z.number().int().positive(),
    cols: z.number().int().positive(),
    cellSizeM: finiteNumber.positive(),
    northAngleDeg: finiteNumber.optional(),
    surfaceRevision: z.string().min(1),
    surfaces: z.array(z.object({
      row: z.number().int(),
      col: z.number().int(),
      surface: z.string(),
      analysisEnabled: z.boolean(),
      probeAllowed: z.boolean(),
      visibilityTraversable: z.boolean()
    }))
  }),
  targetRegions: z.array(z.object({
    id: z.string().min(1),
    name: localizedTextSchema,
    aliases: z.array(z.string()),
    source: z.enum(["project", "template"]),
    cells: z.array(gridCellSchema)
  })).optional(),
  spatialAnalysisParameters: z.object({
    sunlight: z.object({ azimuthDeg: finiteNumber, elevationDeg: finiteNumber }),
    wind: z.object({ directionDeg: finiteNumber, referenceSpeed: finiteNumber }),
    visibility: z.object({ defaultEyeHeightM: finiteNumber })
  }),
  activeVisibilityProbe: visibilityProbeSchema.optional(),
  allowedOperations: z.array(z.enum(["add", "move", "rotate", "remove", "set-locked"])),
  constraints: z.object({
    maxPlacedUnits: z.number().int().nonnegative(),
    allowedCellCount: z.number().int().nonnegative(),
    lockedPlacementIds: z.array(z.string().min(1))
  }),
  scoringRuleVersion: z.string().min(1),
  simulationRuleVersion: z.string().min(1),
  metricCatalogRevision: z.string().regex(/^[0-9a-f]{64}$/),
  metricCatalog: z.array(z.object({
    metricId: z.string().min(1),
    businessName: localizedTextSchema,
    aliases: z.array(z.string().min(1)),
    metricKind: z.enum(["overall", "dimension", "indicator", "analysis", "geometry"]),
    valueBasis: z.enum(["raw", "score", "analysis", "geometry"]),
    objectiveKind: z.enum(["maximize", "minimize", "toward-target", "within-range", "score-optimize"]),
    unit: z.string(),
    domain: z.tuple([finiteNumber, finiteNumber]).optional(),
    target: finiteNumber.optional(),
    dependencies: z.array(z.string().min(1)),
    evidenceId: z.string().min(1).optional(),
    planningSupport: z.enum(["actionable", "composite", "analyze-only"]),
    operationSensitivity: z.object({
      add: z.enum(["direct", "region-dependent", "none"]).optional(),
      move: z.enum(["direct", "region-dependent", "none"]).optional(),
      rotate: z.enum(["direct", "region-dependent", "none"]).optional(),
      remove: z.enum(["direct", "region-dependent", "none"]).optional()
    }).strict(),
    current: z.object({
      score: finiteNumber.nullable().optional(),
      rawValue: finiteNumber.nullable().optional(),
      analysisValue: finiteNumber.nullable().optional()
    }).strict()
  }).strict()),
  evaluation: z.object({
    overallScore: finiteNumber.nullable(),
    dimensions: z.array(z.object({
      dimensionId: z.string().min(1),
      score: finiteNumber.nullable(),
      indicators: z.array(z.object({
        indicatorId: z.string().min(1),
        score: finiteNumber.nullable(),
        rawValue: finiteNumber.nullable(),
        rawUnit: z.string(),
        status: z.string().min(1)
      }))
    }))
  }).optional(),
  analysisResults: z.array(analysisSummarySchema),
  intentTargetAggregate: targetAggregateSchema.optional()
});

export const DecisionProposalSnapshotSchema = z.object({
  proposalId: z.string().min(1).optional(),
  userRequirement: z.string().min(1),
  summary: z.string(),
  rationale: z.string(),
  expectedImpacts: z.array(z.string()),
  warnings: z.array(z.string()),
  assumptions: z.array(z.string()),
  unresolvedConstraints: z.array(z.string()),
  issues: z.array(z.object({
    issueId: z.string().min(1),
    kind: z.enum(["clarification", "constraint", "infeasible", "region_unavailable"]),
    message: z.string().min(1),
    attemptedOperation: z.object({
      operation: operationSchema,
      reason: z.string(),
      expectedImpact: z.string(),
      risk: z.string(),
      evidence: z.array(evidenceSchema),
      assumptions: z.array(z.string())
    }).optional()
  })).default([]),
  operations: z.array(z.object({
    operation: operationSchema,
    reason: z.string(),
    expectedImpact: z.string(),
    risk: z.string(),
    evidence: z.array(evidenceSchema),
    assumptions: z.array(z.string())
  })),
  groundedGoalSet: groundedGoalSetSchema.optional(),
  candidateOptions: z.array(candidateOptionSchema).optional(),
  intentTargetAggregate: targetAggregateSchema.optional(),
  schemaVersion: z.enum(["1.0.0", "1.1.0", "1.2.0", "1.3.0"]).optional(),
  requestBaseline: requestBaselineSchema
});

const LegacyDecisionProposalSnapshotSchema = DecisionProposalSnapshotSchema.extend({
  requestBaseline: legacyRequestBaselineSchema,
  groundedGoalSet: z.unknown().optional(),
  candidateOptions: z.unknown().optional(),
  schemaVersion: z.enum(["1.0.0", "1.1.0", "1.2.0"]).optional()
});

const legacyGroundedGoalSetSchema = z.object({
  goalSetId: z.string().min(1),
  primaryGoals: z.array(groundedGoalSchema),
  secondaryGoals: z.array(groundedGoalSchema),
  hardConstraints: z.array(z.string()),
  softConstraints: z.array(z.string()),
  maxOverallScoreDecrease: finiteNumber.nonnegative().max(100).optional(),
  protectedDisplayCodes: z.array(z.string().min(1)),
  allowedOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  preferredOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  forbiddenOperations: z.array(z.enum(["add", "move", "rotate", "remove"])),
  assumptions: z.array(z.string()),
  planningCoverage: z.array(z.object({ metricId: z.string().min(1), priority: z.enum(["primary", "secondary"]), support: z.enum(["actionable", "analyze-only", "unsupported"]), reason: z.string().optional() })).default([]),
  sourceRequirement: z.string().min(1),
  metricCatalogRevision: z.string().regex(/^[0-9a-f]{64}$/)
});

function normalizeLegacyGoalSet(value: unknown): GroundedGoalSet | undefined {
  const parsed = legacyGroundedGoalSetSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const allGoals = [...parsed.data.primaryGoals, ...parsed.data.secondaryGoals];
  const legacyId = (goalId: string) => goalId.startsWith("legacy-goal-") ? goalId : `legacy-goal-${goalId}`;
  const primaryGoals = parsed.data.primaryGoals.map((goal) => ({ ...goal, goalId: legacyId(goal.goalId) }));
  const secondaryGoals = parsed.data.secondaryGoals.map((goal) => ({ ...goal, goalId: legacyId(goal.goalId) }));
  const planningCoverage = parsed.data.planningCoverage.flatMap((coverage) => {
    const goal = allGoals.find((candidate) => candidate.metricId === coverage.metricId && candidate.priority === coverage.priority);
    if (!goal) return [];
    return [{
      goalId: legacyId(goal.goalId), sourceMeaning: goal.sourceMeaning, metricId: goal.metricId, label: goal.metricId,
      priority: goal.priority, scope: goal.scope, regionId: goal.regionId,
      support: coverage.support === "actionable" ? "drives-planning" as const : coverage.support === "analyze-only" ? "evaluation-only" as const : "unsupported" as const,
      reason: coverage.reason
    }];
  });
  return { ...parsed.data, primaryGoals, secondaryGoals, planningCoverage, coverageCompleteness: "legacy-limited" };
}

export const DecisionProposalSchema = DecisionProposalSnapshotSchema.extend({
  schemaVersion: z.literal("1.3.0"),
  proposalId: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().optional(),
  baseRevisionId: z.string().min(1),
  baseLayoutFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  baseContextFingerprint: z.string().regex(/^[0-9a-f]{64}$/)
});

export class DecisionSchemaValidationError extends Error {
  readonly code = "DECISION_SCHEMA_INVALID" as const;
  constructor(message: string) {
    super(message);
    this.name = "DecisionSchemaValidationError";
  }
}

function validationMessage(result: { error: z.ZodError }) {
  return result.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message).join("; ");
}

export function parseDecisionContext(value: unknown): DecisionContext {
  const result = DecisionContextSchema.safeParse(value);
  if (!result.success) throw new DecisionSchemaValidationError(validationMessage(result));
  return result.data;
}
export function parseDecisionProposal(value: unknown): DecisionProposal {
  const result = DecisionProposalSchema.safeParse(value);
  if (!result.success) throw new DecisionSchemaValidationError(validationMessage(result));
  const formalAdd = result.data.operations.find((item) => item.operation.kind === "add" && item.operation.placement.instanceNumber !== undefined);
  if (formalAdd) throw new DecisionSchemaValidationError("operations.add.placement.instanceNumber: provider proposals cannot allocate formal instance numbers");
  return result.data;
}

export function normalizeDecisionProposalSnapshot(value: unknown): DecisionProposalSnapshot {
  const result = DecisionProposalSnapshotSchema.safeParse(value);
  if (result.success) return { ...result.data, schemaVersion: result.data.schemaVersion ?? "1.1.0" };
  const legacy = LegacyDecisionProposalSnapshotSchema.safeParse(value);
  if (legacy.success) {
    const { groundedGoalSet: legacyGoals, candidateOptions: _legacyOptions, ...safeLegacy } = legacy.data;
    return { ...safeLegacy, groundedGoalSet: normalizeLegacyGoalSet(legacyGoals), issues: [], schemaVersion: legacy.data.schemaVersion ?? "1.1.0" };
  }
  throw new DecisionSchemaValidationError(validationMessage(result));
}
