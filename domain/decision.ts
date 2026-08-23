import type { LayoutOperation } from "./layout";
import type { SpatialAnalysisParameters, VisibilityProbe } from "./types";

export type DecisionEvidenceKind = "computed" | "heuristic" | "constraint";
export type DecisionInsightSeverity = "info" | "attention" | "warning";

export type DecisionEvidence = {
  kind: DecisionEvidenceKind;
  label: string;
  value?: string | number | null;
  unit?: string;
  before?: number | null;
  after?: number | null;
  note?: string;
};

export type DecisionPlacementContext = {
  id: string;
  spaceUnitId: string;
  row: number;
  col: number;
  rotationDeg: number;
  locked: boolean;
  instanceNumber?: number;
  displayCode?: string;
  footprint: Array<{ row: number; col: number }>;
};

export type DecisionSpaceUnitContext = {
  id: string;
  displayCode?: string;
  name: { zh: string; en: string };
  category: string;
  footprint: { w: number; h: number };
  heightM: number;
  rotatable: boolean;
  metrics: Record<string, number>;
  supportedSimulationLayers: string[];
};

export type DecisionAnalysisAggregate = {
  value: number | null;
  unit: string;
  cellCount: number;
};

export type DecisionAnalysisSummary = {
  layerId: string;
  analysisId?: string;
  status: string;
  formulaVersion: string;
  inputFingerprint: string;
  summary: Record<string, number | string | null>;
  aggregate?: DecisionAnalysisAggregate;
  intentTargetAggregate?: IntentTargetAggregate;
  cells?: Array<{ row: number; col: number; value: number }>;
};

export type DecisionMetricObjectiveKind = "maximize" | "minimize" | "toward-target" | "within-range" | "score-optimize";
export type DecisionMetricValueBasis = "raw" | "score" | "analysis" | "geometry";
export type DecisionMetricPlanningSupport = "actionable" | "composite" | "analyze-only";
export type DecisionOperationSensitivity = "direct" | "region-dependent" | "none";

export type DecisionMetricCatalogEntry = {
  metricId: string;
  businessName: { zh: string; en: string };
  aliases: string[];
  metricKind: "overall" | "dimension" | "indicator" | "analysis" | "geometry";
  valueBasis: DecisionMetricValueBasis;
  objectiveKind: DecisionMetricObjectiveKind;
  unit: string;
  domain?: readonly [number, number];
  target?: number;
  dependencies: string[];
  evidenceId?: string;
  planningSupport: DecisionMetricPlanningSupport;
  operationSensitivity: Partial<Record<"add" | "move" | "rotate" | "remove", DecisionOperationSensitivity>>;
  current: {
    score?: number | null;
    rawValue?: number | null;
    analysisValue?: number | null;
  };
};

export type GroundedDecisionGoal = {
  goalId: string;
  metricId: string;
  valueBasis: DecisionMetricValueBasis;
  objectiveKind: DecisionMetricObjectiveKind;
  scope: "global" | "region";
  regionId?: string;
  direction: "increase" | "decrease" | "preserve" | "assess";
  priority: "primary" | "secondary";
  target?: number;
  tolerance?: number;
  sourceMeaning: string;
};

export type DecisionPlanningCoverage = {
  goalId: string;
  sourceMeaning: string;
  metricId: string;
  label: string;
  priority: "primary" | "secondary";
  scope: "global" | "region";
  regionId?: string;
  support: "drives-planning" | "evaluation-only" | "unsupported" | "infeasible";
  reason?: string;
};

export type GroundedGoalSet = {
  goalSetId: string;
  primaryGoals: GroundedDecisionGoal[];
  secondaryGoals: GroundedDecisionGoal[];
  hardConstraints: string[];
  softConstraints: string[];
  maxOverallScoreDecrease?: number;
  protectedDisplayCodes: string[];
  allowedOperations: Array<"add" | "move" | "rotate" | "remove">;
  preferredOperations: Array<"add" | "move" | "rotate" | "remove">;
  forbiddenOperations: Array<"add" | "move" | "rotate" | "remove">;
  assumptions: string[];
  planningCoverage: DecisionPlanningCoverage[];
  coverageCompleteness: "complete" | "legacy-limited";
  sourceRequirement: string;
  metricCatalogRevision: string;
};

export type GoalSatisfaction = {
  goalId: string;
  metricId: string;
  label: string;
  valueBasis: DecisionMetricValueBasis;
  scope: "global" | "region";
  priority: "primary" | "secondary";
  support: DecisionPlanningCoverage["support"];
  unit: string;
  before: number | null;
  after: number | null;
  delta: number | null;
  normalizedDelta: number;
  satisfied: boolean;
  tradeoff: boolean;
  reason?: string;
};

export type CandidateOption = {
  optionId: string;
  alternativeGroupId?: string;
  title: string;
  operationIds: string[];
  rank: number;
  recommended: boolean;
  evaluationRevisionId?: string;
  evaluationContextFingerprint?: string;
  goalSatisfaction: GoalSatisfaction[];
  overallScoreDelta: number | null;
  summary: string;
};

export type IntentTargetAggregate = {
  targetType: "central" | "direction" | "entrance" | "selected-placement" | "space-unit";
  label: string;
  cells: Array<{ row: number; col: number }>;
  layers: Record<string, DecisionAnalysisAggregate>;
  global: Record<string, DecisionAnalysisAggregate>;
  evidence: DecisionEvidence[];
};

export type TargetRegionSnapshot = {
  targetType: IntentTargetAggregate["targetType"];
  label: string;
  source: "project" | "template" | "geometry";
  cells: Array<{ row: number; col: number }>;
};

export type DecisionProposalIssue = {
  issueId: string;
  kind: "clarification" | "constraint" | "infeasible" | "region_unavailable";
  message: string;
  attemptedOperation?: ProposedOperation;
};

export type DecisionContext = {
  projectId: string;
  designId?: string;
  workingRevisionId: string;
  projectVersion: string;
  placements: DecisionPlacementContext[];
  availableSpaceUnits: DecisionSpaceUnitContext[];
  selectedPlacementId?: string;
  selectedSpaceUnitId?: string;
  grid: {
    rows: number;
    cols: number;
    cellSizeM: number;
    northAngleDeg?: number;
    surfaceRevision: string;
    surfaces: Array<{
      row: number;
      col: number;
      surface: string;
      analysisEnabled: boolean;
      probeAllowed: boolean;
      visibilityTraversable: boolean;
    }>;
  };
  targetRegions?: Array<{
    id: string;
    name: { zh: string; en: string };
    aliases: string[];
    source: "project" | "template";
    cells: Array<{ row: number; col: number }>;
  }>;
  spatialAnalysisParameters: SpatialAnalysisParameters;
  activeVisibilityProbe?: VisibilityProbe;
  allowedOperations: Array<LayoutOperation["kind"]>;
  constraints: {
    maxPlacedUnits: number;
    allowedCellCount: number;
    lockedPlacementIds: string[];
  };
  scoringRuleVersion: string;
  simulationRuleVersion: string;
  metricCatalogRevision: string;
  metricCatalog: DecisionMetricCatalogEntry[];
  evaluation?: {
    overallScore: number | null;
    dimensions: Array<{
      dimensionId: string;
      score: number | null;
      indicators: Array<{
        indicatorId: string;
        score: number | null;
        rawValue: number | null;
        rawUnit: string;
        status: string;
      }>;
    }>;
  };
  analysisResults: DecisionAnalysisSummary[];
  intentTargetAggregate?: IntentTargetAggregate;
};

export type DecisionContextBundle = {
  context: DecisionContext;
  contextFingerprint: string;
};

export type DecisionGenerationInput = {
  context: DecisionContext;
  normalizedRequirement: string;
};

export type DecisionRequestEnvelope = {
  requestId: string;
  requestedAt: string;
  signal: AbortSignal;
  input: DecisionGenerationInput;
  evaluateCandidate?: (operation: LayoutOperation, targetRegion?: TargetRegionSnapshot) => Promise<{
    valid: boolean;
    globalDeltas: Record<string, number | null>;
    targetDeltas: Record<string, number | null>;
    scoreDeltas?: Record<string, number | null>;
    metricObservations?: Record<string, { before: number | null; after: number | null; delta: number | null; unit: string; valueBasis: DecisionMetricValueBasis }>;
  }>;
  evaluatePlan?: (operations: LayoutOperation[], targetRegion?: TargetRegionSnapshot) => Promise<{
    valid: boolean;
    globalDeltas: Record<string, number | null>;
    targetDeltas: Record<string, number | null>;
    scoreDeltas?: Record<string, number | null>;
    metricObservations?: Record<string, { before: number | null; after: number | null; delta: number | null; unit: string; valueBasis: DecisionMetricValueBasis }>;
  }>;
};

export type LocalDecisionBudget = {
  maxSuggestions: number;
  maxPlacementCandidates: number;
  maxFullAnalysisEvaluations: number;
  yieldEveryCandidates: number;
};

export type ProposedOperation = {
  operation: LayoutOperation;
  reason: string;
  expectedImpact: string;
  risk: string;
  evidence: DecisionEvidence[];
  assumptions: string[];
};

export type DecisionProposalSnapshot = {
  proposalId?: string;
  userRequirement: string;
  summary: string;
  rationale: string;
  expectedImpacts: string[];
  warnings: string[];
  assumptions: string[];
  unresolvedConstraints: string[];
  issues: DecisionProposalIssue[];
  operations: ProposedOperation[];
  groundedGoalSet?: GroundedGoalSet;
  candidateOptions?: CandidateOption[];
  intentTargetAggregate?: IntentTargetAggregate;
  schemaVersion?: "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0";
  requestBaseline: {
    contextFingerprint: string;
    layoutFingerprint: string;
    analysisSummary: DecisionAnalysisSummary[];
    targetRegion?: TargetRegionSnapshot;
    selectedPlacementId?: string;
    selectedSpaceUnitId?: string;
  };
};

export type DecisionAnalysisDelta = {
  layerId: string;
  before: number | null;
  after: number | null;
  delta: number | null;
  unit?: string;
  domain?: readonly [number, number];
};

export type CandidateAnalysisComparison = {
  current: DecisionContextBundle;
  projected: DecisionContextBundle;
  projectedPlacedUnits: import("./types").PlacedSpaceUnit[];
  deltas: DecisionAnalysisDelta[];
  target?: TargetRegionSnapshot & { deltas: DecisionAnalysisDelta[] };
  colorDomains: Record<string, readonly [number, number]>;
};

export type DecisionProposal = DecisionProposalSnapshot & {
  proposalId: string;
  projectId: string;
  designId?: string;
  baseRevisionId: string;
  baseLayoutFingerprint: string;
  baseContextFingerprint: string;
};

export type DecisionInsight = {
  insightId: string;
  severity: DecisionInsightSeverity;
  title: string;
  description: string;
  evidence: DecisionEvidence[];
  suggestedIntent?: string;
  suggestedIntentMode?: "analysis" | "adjustment";
  relatedPlacementIds: string[];
};

export interface DecisionProvider {
  generate(request: DecisionRequestEnvelope): Promise<DecisionProposal>;
}

export const LOCAL_DECISION_BUDGET: LocalDecisionBudget = {
  maxSuggestions: 5,
  maxPlacementCandidates: 96,
  maxFullAnalysisEvaluations: 48,
  yieldEveryCandidates: 4
};
