import type { LayoutOperation, LayoutOperationStatus } from "./layout";
import type { CandidateOption, DecisionProposalSnapshot } from "./decision";
import type {
  EvaluationLayerResult,
  EvaluationResult,
  ParticipantRole,
  PlacedSpaceUnit,
  SpatialAnalysisParameters,
  VisibilityProbe
} from "./types";

export type SpatialAnalysisState = {
  visibilityProbes: VisibilityProbe[];
  activeProbeId?: string;
  spatialAnalysisParameters: SpatialAnalysisParameters;
};

export type Design = {
  id: string;
  projectId: string;
  title: string;
  nickname: string;
  role?: ParticipantRole;
  currentVersionId: string;
  currentWorkingRevisionId?: string;
  origin: DesignOrigin;
  ownerActorId?: string;
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
  createdAt: string;
  updatedAt: string;
};

export type DesignOrigin = "local" | "migration" | "example" | "system";

export type DesignActor = {
  id: string;
  kind: "local-browser" | "authenticated";
  manageProjectIds?: string[];
};

export type DesignPermissions = {
  canDelete: boolean;
};

export type DesignVersionSource = "save" | "migration" | "restore" | "candidate";

export type DesignVersion = {
  id: string;
  designId: string;
  versionNumber: number;
  parentVersionId?: string;
  source: DesignVersionSource;
  restoredFromVersionId?: string;
  placedUnits: PlacedSpaceUnit[];
  evaluationResult?: EvaluationResult;
  environmentLayers?: EvaluationLayerResult[];
  analysisState?: SpatialAnalysisState;
  createdAt: string;
  schemaVersion: "1.0.0" | "1.1.0" | "1.2.0";
  projectVersion: string;
  ruleSetVersion: string;
  simulationVersion: string;
};

export type WorkingLayoutRevision = {
  id: string;
  projectId: string;
  designId?: string;
  baseVersionId?: string;
  revisionNumber: number;
  placedUnits: PlacedSpaceUnit[];
  instanceNumberSnapshot?: Record<string, number>;
  analysisState?: SpatialAnalysisState;
  createdAt: string;
};

export type DraftInstanceAllocator = {
  projectId: string;
  draftId: string;
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
  updatedAt: string;
};

export type CandidateOperationState = "pending" | "accepted" | "rejected" | "invalid";

export type CandidateLayoutOperation = {
  operation: LayoutOperation;
  state?: CandidateOperationState;
  validationStatus?: LayoutOperationStatus;
};

export type CandidateLayoutStatus = "pending" | "partially_accepted" | "accepted" | "rejected" | "completed" | "stale";

export type CandidateLayout = {
  schemaVersion?: "1.3.0";
  coverageCompleteness?: "complete" | "legacy-limited";
  id: string;
  projectId: string;
  designId?: string;
  title: string;
  source: "local-demo" | "ai" | "collaboration";
  baseRevisionId: string;
  baseLayoutFingerprint?: string;
  baseContextFingerprint?: string;
  lastAppliedRevisionId?: string;
  operationStatuses?: Record<string, CandidateOperationState>;
  operationStatusReasons?: Record<string, string>;
  options?: CandidateOption[];
  decisionProposalSnapshot?: DecisionProposalSnapshot;
  operations: CandidateLayoutOperation[];
  status: CandidateLayoutStatus;
  createdAt: string;
  updatedAt: string;
  generatedAgainstGoalSetVersionId?: string;
};

export type DesignMigrationDiagnostics = {
  attempted: boolean;
  migratedCount: number;
  skippedCount: number;
  issues: string[];
};

export type PendingDesignCleanup = {
  id: string;
  kind: "design-delete";
  projectId: string;
  designId: string;
  storageKeys: string[];
  committedAt: string;
};

export type DesignStorageEnvelopeV1 = {
  schemaVersion: "1.2.0";
  designs: Design[];
  versions: DesignVersion[];
  workingRevisions: WorkingLayoutRevision[];
  draftInstanceAllocators: DraftInstanceAllocator[];
  candidates: CandidateLayout[];
  pendingCleanup: PendingDesignCleanup[];
  migration: DesignMigrationDiagnostics;
};
