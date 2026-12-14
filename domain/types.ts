export type Locale = "zh" | "en";

export type LocalizedText = {
  zh: string;
  en: string;
};

export type ProjectStatus = "draft" | "active" | "archived";
export type ProjectVisibility = "private" | "public" | "unlisted";
export type UnitCategory = "building" | "landscape" | "custom";
export type ViewMode = "2d" | "3d" | "axonometric" | "split";
export type PlacementStatus = "valid" | "out_of_boundary" | "blocked" | "collision" | "invalid_by_rule";
export type DataStatus = "mock" | "real" | "mixed";
export type ProjectDataSource = "demo" | "user-upload" | "research-data";
export type SimulationStatus = "mock" | "rule-based" | "external-simulation";
export type FormulaVersion = "platform_v2";
export type FormulaId =
  | "functional_coverage_v2"
  | "service_accessibility_v2"
  | "space_utilization_v2"
  | "circulation_crossing_v2"
  | "public_space_ratio_v2"
  | "activity_capacity_v2"
  | "green_ratio_v2"
  | "sunlight_v2"
  | "wind_v2"
  | "visual_permeability_v2"
  | "form_diversity_v2"
  | "culture_symbol_density_v2";
export type IndicatorStatus = "complete" | "incomplete" | "invalid" | "estimated";
export type DemandCategory = "learning" | "living" | "health" | "social" | "commercial" | "innovation";
export type CardinalDirection = "N" | "E" | "S" | "W";

export type ProjectAsset = {
  id: string;
  mock?: boolean;
  type: "cover" | "basemap" | "preview" | "model" | "document";
  name: LocalizedText;
  url: string;
  description?: LocalizedText;
};

export type SiteConfig = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  campus?: LocalizedText;
  location?: LocalizedText;
  widthM: number;
  heightM: number;
  areaM2?: number;
  northAngleDeg: number;
  basemapAssetId?: string;
  sourceNote?: string;
  longitudeGcj02?: number;
  latitudeGcj02?: number;
  longitudeWgs84Approx?: number;
  latitudeWgs84Approx?: number;
  coordinateSystem?: string;
  timezone?: string;
  utcOffsetHours?: number;
  prevailingWindDirections?: string[];
  prevailingWindWeights?: number[];
  sunlightEvalMonthDay?: string;
  sunlightStartTime?: string;
  sunlightEndTime?: string;
  sunlightStepMin?: number;
  sunlightTargetHours?: number;
  windAnalysisHeightM?: number;
  visualObserverHeightM?: number;
  parameterNote?: string;
  analysisRegions?: Array<{
    id: string;
    name: LocalizedText;
    aliases?: string[];
    source: "project" | "template";
    cells: GridCellRef[];
  }>;
};

export type GridCellRef = {
  row: number;
  col: number;
};

export type GridSurface = "road" | "ground" | "restricted" | "outside";

export type GridSurfaceCell = GridCellRef & {
  surface: GridSurface;
  analysisEnabled?: boolean;
  probeAllowed?: boolean;
  visibilityTraversable?: boolean;
};

export type GridConfig = {
  id: string;
  mock?: boolean;
  rows: number;
  cols: number;
  cellSizeM: number;
  showCellLabels: boolean;
  allowOutOfBoundaryPlacement: boolean;
  allowedCells: GridCellRef[];
  blockedCells: GridCellRef[];
  surfaceCells?: GridSurfaceCell[];
};

export type BoundaryConfig = {
  id: string;
  mock?: boolean;
  polygon: Array<{ x: number; y: number }>;
};

export type BaseUnitEvaluation = {
  siteAreaM2: number;
  floorAreaM2?: number;
  greenRatio: number;
  publicRatio: number;
  activityCapacity?: number;
  demandShares: Record<DemandCategory, number>;
  serviceTags: DemandCategory[];
  primaryEntranceEdge: CardinalDirection;
  entranceRowOffset: number;
  entranceColOffset: number;
  circulationPorts: CardinalDirection[];
  visualPermeability: number;
  windBlockageFactor: number;
  culturalSymbolCount: number;
  modelMinYExpectedM: number;
  defaultForwardAxis: string;
  parameterStatusNote?: string;
};

export type BaseUnit = {
  id: string;
  code?: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  category: Exclude<UnitCategory, "custom">;
  footprint: { w: number; h: number };
  floors?: number;
  heightM?: number;
  previewImage: string;
  visualModel: string;
  fallbackColor?: string;
  rotatable: boolean;
  canBeUsedAlone: boolean;
  canStack: boolean;
  tags: LocalizedText[];
  metrics: Record<string, number>;
  evaluation?: BaseUnitEvaluation;
};

export type SpaceUnitComposition = {
  instanceId: string;
  baseUnitId: string;
  quantity: number;
  offset: { x: number; y: number };
  z: number;
  rotationDeg: number;
  scale: number;
  role: string;
  required: boolean;
  replaceable: boolean;
  replacementGroup?: string;
};

export type SiteGeometry = {
  footprintCells: Array<GridCellRef & { role?: string }>;
  heightM?: number;
  simplifiedVolumeM3?: number;
};

export type SpaceUnit = {
  id: string;
  mock?: boolean;
  source: "preset" | "custom" | "uploaded";
  name: LocalizedText;
  description: LocalizedText;
  category: UnitCategory;
  footprint: { w: number; h: number };
  floors?: number;
  heightM?: number;
  previewImage: string;
  visualModel?: string | null;
  simulationGeometry: SiteGeometry;
  composition: SpaceUnitComposition[];
  rotatable: boolean;
  tags: LocalizedText[];
  metrics: Record<string, number>;
  supportedSimulationLayers: SimulationLayerType[];
  fallbackColor?: string;
};

export type PlacedSpaceUnit = {
  id: string;
  spaceUnitId: string;
  row: number;
  col: number;
  rotationDeg: number;
  locked?: boolean;
  instanceNumber?: number;
};

export type BaseUnitPlacement = {
  id: string;
  baseUnitId: string;
  row: number;
  col: number;
  rotationDeg: number;
};

export type BaseUnitCompositionDraft = {
  id: string;
  projectId: string;
  name: string;
  placedUnits: BaseUnitPlacement[];
  createdAt: string;
  updatedAt: string;
};

export type DesignLayout = {
  designId: string;
  projectId: string;
  title: string;
  nickname: string;
  role?: ParticipantRole;
  placedUnits: PlacedSpaceUnit[];
  evaluationResult?: EvaluationResult;
  environmentLayers?: EvaluationLayerResult[];
  analysisState?: import("./design").SpatialAnalysisState;
  scoreResult?: ScoreResult;
  simulationResult?: SimulationResult;
  createdAt: string;
  updatedAt: string;
  schemaVersion: string;
  projectVersion: string;
  ruleSetVersion: string;
  simulationVersion: string;
  nextInstanceNumberBySpaceUnitId?: Record<string, number>;
};

export type ProjectSpaceUnitCodeRegistry = {
  projectId: string;
  codeBySpaceUnitId: Record<string, string>;
  reservedCodes: string[];
};

export type FormulaTemplate = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  expression: string;
  todo?: string;
};

export type ScoringIndicator = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  helpText: LocalizedText;
  weight: number;
  formulaTemplateId?: string;
  formulaId?: FormulaId;
  formulaVersion?: FormulaVersion;
  rawDirection?: string;
  rawUnit?: string;
  targetRefs?: string[];
  visualizationEnabled?: boolean;
  implementationNote?: string;
  status?: string;
};

export type ScoringDimension = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  helpText: LocalizedText;
  weight: number;
  indicators: ScoringIndicator[];
};

export type ScoringRuleSet = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  formulaVersion?: FormulaVersion;
  dimensions: ScoringDimension[];
  formulaTemplates: FormulaTemplate[];
};

export type ScoringParameterValue = number | string | boolean | number[] | string[];

export type ScoringParameter = {
  id: string;
  indicatorId: string;
  name: LocalizedText;
  value: ScoringParameterValue;
  minValue?: number;
  maxValue?: number;
  unit: string;
  role: string;
  sourceNote: string;
  status: string;
  note?: string;
};

export type ScoringTargetSet = {
  formulaVersion: FormulaVersion;
  parameters: ScoringParameter[];
};

export type IndicatorBreakdownItem = {
  key: string;
  labelZh: string;
  labelEn?: string;
  value: number | string;
  unit?: string;
};

export type IndicatorResult = {
  indicatorId: string;
  formulaId: FormulaId;
  formulaVersion: FormulaVersion;
  status: IndicatorStatus;
  score: number | null;
  rawValue: number | null;
  rawUnit: string;
  weight: number;
  weightedContribution: number | null;
  inputs: Record<string, number | string | boolean | number[] | string[]>;
  breakdown: IndicatorBreakdownItem[];
  warnings: string[];
  estimated?: boolean;
};

export type DimensionResult = {
  dimensionId: string;
  score: number | null;
  weight: number;
  weightedContribution: number | null;
  indicators: IndicatorResult[];
  status: IndicatorStatus;
};

export type EvaluationResult = {
  formulaVersion: FormulaVersion;
  /** Absent on historical snapshots that counted the closing sunlight sample. */
  calculationRevision?: "sunlight-interval-v1";
  overallScore: number | null;
  completion: {
    completedIndicators: number;
    totalIndicators: 12;
    ratio: number;
  };
  dimensions: DimensionResult[];
  generatedAt: string;
  layoutRevision: string | number;
  warnings: string[];
};

export type IndicatorScore = {
  indicatorId: string;
  score: number;
  note: LocalizedText;
};

export type DimensionScore = {
  dimensionId: string;
  score: number;
  indicators: IndicatorScore[];
};

export type ScoreResult = {
  mock?: boolean;
  overallScore: number;
  dimensions: DimensionScore[];
  generatedAt: string;
};

export type SimulationLayerType =
  | "green-ratio"
  | "green"
  | "public_space"
  | "sunlight"
  | "wind"
  | "visibility"
  | "circulation";

export type SimulationLayer = {
  id: SimulationLayerType;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  defaultVisible: boolean;
  legend: LocalizedText;
  formulaId?: FormulaId;
  formulaVersion?: FormulaVersion;
  dataSource?: string;
  valueRange?: number[];
  unit?: string;
  colorRamp?: string;
  estimated?: boolean;
};

export type SimulationRuleSet = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  formulaVersion?: FormulaVersion;
  layers: SimulationLayer[];
};

export type EvaluationLayerCell = GridCellRef & {
  value: number;
};

export type SimulationProvenanceSource = "platform_v2" | "heuristic" | "mock" | "external";
export type SimulationProvenance = { source: SimulationProvenanceSource; method: string; precision: LocalizedText; deterministic: boolean };

export type ScalarGridResult = {
  kind: "scalar-grid";
  layerId: Extract<SimulationLayerType, "green-ratio" | "sunlight" | "visibility">;
  formulaId: Extract<FormulaId, "green_ratio_v2" | "sunlight_v2" | "visual_permeability_v2">;
  formulaVersion: FormulaVersion;
  status: IndicatorStatus;
  estimated?: boolean;
  provenance: SimulationProvenance;
  min: number | null;
  max: number | null;
  unit: string;
  legend: LocalizedText;
  cells: EvaluationLayerCell[];
  warnings: string[];
};

export type VectorGridCell = GridCellRef & { magnitude: number; directionDeg: number; vectorX: number; vectorZ: number };
export type VectorGridResult = {
  kind: "vector-grid";
  layerId: "wind";
  formulaId: "wind_v2";
  formulaVersion: FormulaVersion;
  status: IndicatorStatus;
  estimated: true;
  provenance: SimulationProvenance;
  min: number | null;
  max: number | null;
  unit: string;
  legend: LocalizedText;
  cells: VectorGridCell[];
  warnings: string[];
};

export type VisibilityProbeStatus = "valid" | "invalid_occupied" | "invalid_restricted" | "invalid_outside";
export type VisibilityProbe = {
  id: string;
  name?: string;
  row: number;
  col: number;
  eyeHeightM: number;
  headingDeg: number;
  horizontalFovDeg: number;
  maxDistanceM: number;
  status?: VisibilityProbeStatus;
};
export type SpatialAnalysisParameters = {
  sunlight: { azimuthDeg: number; elevationDeg: number };
  wind: { directionDeg: number; referenceSpeed: number };
  visibility: { defaultEyeHeightM: number };
};
export type VisibilityRayClassification = "visible" | "partial" | "blocked";
export type VisibilityRayResult = { headingDeg: number; classification: VisibilityRayClassification; visibleDistanceM: number; sampledDistanceM: number; end: { x: number; z: number }; blockingPlacementId?: string };
export type VisibilityCoverageCell = GridCellRef & { classification: VisibilityRayClassification; visibilityRatio: number };
export type VisibilityAnalysisResult = {
  kind: "visibility-analysis";
  layerId: "visibility";
  analysisId: "visibility_probe_v1";
  formulaVersion: "platform_v2";
  status: IndicatorStatus;
  estimated: true;
  provenance: SimulationProvenance;
  min: number | null;
  max: number | null;
  unit: "ratio";
  legend: LocalizedText;
  probe: VisibilityProbe;
  rays: VisibilityRayResult[];
  cells: VisibilityCoverageCell[];
  dominantBlockingPlacementId?: string;
  warnings: string[];
};
export type SpatialAnalysisResult = ScalarGridResult | VectorGridResult | VisibilityAnalysisResult;
/** @deprecated Use SpatialAnalysisResult. Kept for persisted P0 design compatibility. */
export type EvaluationLayerResult = SpatialAnalysisResult;

export type SimulationResult = {
  mock?: boolean;
  generatedAt: string;
  layers: Array<{
    layerId: SimulationLayerType;
    score: number;
    status: "idle" | "loading" | "ready";
  }>;
};

export type ParticipantRole = "student" | "designer" | "manager" | "public" | "other";

export type ParticipationConfig = {
  id: string;
  mock?: boolean;
  allowGuestSubmission: boolean;
  nicknameRequired: boolean;
  roleRecommended: boolean;
  enabledRoles: ParticipantRole[];
};

export type ProjectLimits = {
  maxPlacedUnits: number;
  enableUnitBuilder: boolean;
  unitBuilderAllowedRoles: string[];
  unitBuilderRules: LocalizedText;
};

export type PlatformLimits = {
  maxProjectsPerUser: number;
  maxDesignsPerProject: number;
};

export type Project = {
  id: string;
  mock?: boolean;
  dataStatus?: DataStatus;
  source?: ProjectDataSource;
  simulationStatus?: SimulationStatus;
  name: LocalizedText;
  description: LocalizedText;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  type: string;
  templateId?: string;
  coverImage?: string;
  site: SiteConfig;
  grid: GridConfig;
  boundary?: BoundaryConfig;
  baseUnits: BaseUnit[];
  spaceUnits: SpaceUnit[];
  spaceUnitCodeRegistry: ProjectSpaceUnitCodeRegistry;
  scoringRuleSet: ScoringRuleSet;
  scoringTargets: ScoringTargetSet;
  simulationRuleSet: SimulationRuleSet;
  participationConfig: ParticipationConfig;
  designLayouts: DesignLayout[];
  assets: ProjectAsset[];
  projectLimits: ProjectLimits;
  projectVersion: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectTemplate = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  category: string;
  coverImage: string;
  containsSite: boolean;
  containsSpaceUnits: boolean;
  containsScoringRuleSet: boolean;
  containsSimulationRuleSet: boolean;
  projectId: string;
};


