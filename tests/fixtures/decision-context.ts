import type { DecisionContext } from "@/domain/decision";

export const decisionMetricCatalogFixture: DecisionContext["metricCatalog"] = [
  {
    metricId: "spatial-efficiency",
    businessName: { zh: "空间效率", en: "Spatial efficiency" },
    aliases: ["空间效率"],
    metricKind: "dimension",
    valueBasis: "score",
    objectiveKind: "score-optimize",
    unit: "分",
    domain: [0, 100],
    dependencies: ["space-efficiency"],
    planningSupport: "composite",
    operationSensitivity: {},
    current: { score: 55 }
  },
  {
    metricId: "space-efficiency",
    businessName: { zh: "空间利用效率", en: "Space efficiency" },
    aliases: ["空间利用效率"],
    metricKind: "indicator",
    valueBasis: "raw",
    objectiveKind: "toward-target",
    unit: "ratio",
    target: 0.65,
    dependencies: [],
    planningSupport: "actionable",
    operationSensitivity: { add: "direct", move: "region-dependent", remove: "direct" },
    current: { score: 55, rawValue: 0.55 }
  },
  {
    metricId: "green-ratio",
    businessName: { zh: "绿化率", en: "Green ratio" },
    aliases: ["绿化率", "绿化"],
    metricKind: "analysis",
    valueBasis: "analysis",
    objectiveKind: "maximize",
    unit: "%",
    domain: [0, 100],
    dependencies: [],
    planningSupport: "actionable",
    operationSensitivity: { add: "direct", move: "region-dependent", remove: "direct" },
    current: { analysisValue: 70 }
  },
  {
    metricId: "target-open-cell-ratio",
    businessName: { zh: "目标区域开敞度", en: "Target-area openness" },
    aliases: ["开敞度", "拥挤"],
    metricKind: "geometry",
    valueBasis: "geometry",
    objectiveKind: "maximize",
    unit: "%",
    domain: [0, 100],
    dependencies: [],
    planningSupport: "actionable",
    operationSensitivity: { add: "region-dependent", move: "region-dependent", remove: "region-dependent" },
    current: {}
  }
];

export function decisionContextFixture(overrides: Partial<DecisionContext> = {}): DecisionContext {
  const base: DecisionContext = {
    projectId: "project-1",
    designId: "design-1",
    workingRevisionId: "revision-1",
    projectVersion: "project-v1",
    placements: [{
      id: "placement-a",
      spaceUnitId: "landscape-1",
      row: 1,
      col: 1,
      rotationDeg: 0,
      locked: false,
      displayCode: "A1",
      footprint: [{ row: 1, col: 1 }]
    }],
    availableSpaceUnits: [{
      id: "landscape-1",
      displayCode: "A",
      name: { zh: "景观", en: "Landscape" },
      category: "landscape",
      footprint: { w: 1, h: 1 },
      heightM: 2,
      rotatable: true,
      metrics: { greenRatio: 80 },
      supportedSimulationLayers: ["green-ratio"]
    }],
    selectedPlacementId: "placement-a",
    selectedSpaceUnitId: "landscape-1",
    grid: {
      rows: 4,
      cols: 4,
      cellSizeM: 4,
      surfaceRevision: "surface-1",
      surfaces: Array.from({ length: 16 }, (_, index) => ({
        row: Math.floor(index / 4),
        col: index % 4,
        surface: "ground",
        analysisEnabled: true,
        probeAllowed: true,
        visibilityTraversable: true
      }))
    },
    spatialAnalysisParameters: {
      sunlight: { azimuthDeg: 135, elevationDeg: 42 },
      wind: { directionDeg: 315, referenceSpeed: 4 },
      visibility: { defaultEyeHeightM: 1.6 }
    },
    activeVisibilityProbe: {
      id: "probe-1",
      row: 0,
      col: 0,
      eyeHeightM: 1.6,
      headingDeg: 90,
      horizontalFovDeg: 90,
      maxDistanceM: 20,
      status: "valid"
    },
    allowedOperations: ["add", "move", "rotate", "remove"],
    constraints: { maxPlacedUnits: 20, allowedCellCount: 16, lockedPlacementIds: [] },
    scoringRuleVersion: "rules-v1",
    simulationRuleVersion: "simulation-v1",
    metricCatalogRevision: "b".repeat(64),
    metricCatalog: decisionMetricCatalogFixture,
    evaluation: {
      overallScore: 70,
      dimensions: [{
        dimensionId: "spatial-efficiency",
        score: 55,
        indicators: [{ indicatorId: "space-efficiency", score: 55, rawValue: 0.55, rawUnit: "ratio", status: "complete" }]
      }]
    },
    analysisResults: [{
      layerId: "green-ratio",
      status: "complete",
      formulaVersion: "platform_v2",
      inputFingerprint: "analysis-input-1",
      summary: { min: 0, max: 80, cellCount: 15, overallScore: 70, unit: "%" },
      aggregate: { value: 70, unit: "%", cellCount: 15 },
      cells: Array.from({ length: 16 }, (_, index) => ({ row: Math.floor(index / 4), col: index % 4, value: index === 5 ? 80 : 0 }))
    }],
  };
  return { ...base, ...overrides };
}
