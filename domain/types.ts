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
};

export type GridCellRef = {
  row: number;
  col: number;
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
};

export type BoundaryConfig = {
  id: string;
  mock?: boolean;
  polygon: Array<{ x: number; y: number }>;
};

export type BaseUnit = {
  id: string;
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
  footprintCells: GridCellRef[];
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
  scoreResult?: ScoreResult;
  simulationResult?: SimulationResult;
  createdAt: string;
  updatedAt: string;
  schemaVersion: string;
  projectVersion: string;
  ruleSetVersion: string;
  simulationVersion: string;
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
  formulaTemplateId: string;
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
  dimensions: ScoringDimension[];
  formulaTemplates: FormulaTemplate[];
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
};

export type SimulationRuleSet = {
  id: string;
  mock?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  layers: SimulationLayer[];
};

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
  scoringRuleSet: ScoringRuleSet;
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


