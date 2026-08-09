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
  userRequirement: string;
  summary: string;
  rationale: string;
  expectedImpacts: string[];
  warnings: string[];
  assumptions: string[];
  unresolvedConstraints: string[];
  issues: DecisionProposalIssue[];
  operations: ProposedOperation[];
  intentTargetAggregate?: IntentTargetAggregate;
  schemaVersion?: "1.0.0" | "1.1.0";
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
  maxPlacementCandidates: 24,
  maxFullAnalysisEvaluations: 12,
  yieldEveryCandidates: 4
};
