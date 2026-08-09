import type { DecisionContext } from "@/domain/decision";

export function decisionContextFixture(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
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
    ...overrides
  };
}
