import type { FormulaId, GridCellRef, IndicatorStatus, ScalarGridResult, VectorGridResult } from "@/domain/types";
import type { EvaluationContext } from "@/engines/evaluation-context";
import type { ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2/parameters";
import { clamp01, clampScore, normalizedWeightedAverage } from "@/engines/scoring-engine/platform-v2/math";

const key = (cell: GridCellRef) => `${cell.row}:${cell.col}`;
const radians = (degrees: number) => degrees * Math.PI / 180;

export type EnvironmentalIndicatorOutput = {
  formulaId: Extract<FormulaId, "sunlight_v2" | "wind_v2" | "visual_permeability_v2">;
  status: IndicatorStatus;
  score: number | null;
  rawValue: number | null;
  rawUnit: string;
  inputs: Record<string, number | string | boolean | number[] | string[]>;
  breakdown: Array<{ key: string; labelZh: string; labelEn?: string; value: number | string; unit?: string }>;
  warnings: string[];
  estimated: boolean;
};
export type OutdoorAnalysisCell = GridCellRef & {
  source: "explicit_public" | "explicit_path" | "courtyard" | "landscape" | "dynamic_occupied" | "unoccupied_site";
  greenRatio: number;
  visualPermeability: number;
  windBlockageFactor: number;
  diagnostics?: string[];
};

type LandscapeAttributes = Pick<OutdoorAnalysisCell, "greenRatio" | "visualPermeability" | "windBlockageFactor">;


export type EnvironmentalEvaluationResult = {
  indicators: Record<"sunlight_v2" | "wind_v2" | "visual_permeability_v2", EnvironmentalIndicatorOutput>;
  layers: Array<ScalarGridResult | VectorGridResult>;
  outdoorCells: OutdoorAnalysisCell[];
};

function incomplete(formulaId: EnvironmentalIndicatorOutput["formulaId"], unit: string, warning: string): EnvironmentalIndicatorOutput {
  return { formulaId, status: "incomplete", score: null, rawValue: null, rawUnit: unit, inputs: {}, breakdown: [], warnings: [warning], estimated: true };
}

function normalizeGreenRatio(value: unknown, diagnostics?: string[]): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    diagnostics?.push("INVALID_GREEN_VALUE");
    return undefined;
  }
  const ratio = value > 1 ? value / 100 : value;
  return clamp01(ratio);
}

/** Resolve a green value without treating zero as missing data. */
export function resolveCellGreenValue(instance: EvaluationContext["instances"][number], diagnostics?: string[]): number {
  const candidates = [
    instance.evaluation?.greenRatio,
    instance.baseUnit.metrics.greenRatio,
    instance.spaceUnitMetrics.greenRatio
  ];
  for (const candidate of candidates) {
    const resolved = normalizeGreenRatio(candidate, diagnostics);
    if (resolved !== undefined) return resolved;
  }
  return 0;
}

function landscapeAttributesByCell(context: EvaluationContext, diagnostics?: string[]): Map<string, LandscapeAttributes> {
  const accumulated = new Map<string, { weight: number; green: number; visual: number; wind: number }>();
  for (const instance of context.instances) {
    if (instance.cells.length === 0) continue;
    const evaluation = instance.evaluation;
    const weight = Math.max(evaluation?.siteAreaM2 ?? instance.baseUnit.metrics.siteAreaM2 ?? 1, 1) / instance.cells.length;
    const greenRatio = resolveCellGreenValue(instance, diagnostics);
    const visualPermeability = clamp01(evaluation?.visualPermeability ?? instance.baseUnit.metrics.visualPermeability ?? 1);
    const windBlockageFactor = clamp01(evaluation?.windBlockageFactor ?? instance.baseUnit.metrics.windBlockageFactor ?? 0);
    for (const cell of instance.cells) {
      const existing = accumulated.get(key(cell)) ?? { weight: 0, green: 0, visual: 0, wind: 0 };
      existing.weight += weight;
      existing.green += greenRatio * weight;
      existing.visual += visualPermeability * weight;
      existing.wind += windBlockageFactor * weight;
      accumulated.set(key(cell), existing);
    }
  }
  return new Map([...accumulated].map(([cellKey, value]) => [cellKey, {
    greenRatio: value.green / value.weight,
    visualPermeability: value.visual / value.weight,
    windBlockageFactor: value.wind / value.weight
  }]));
}

export function resolveOutdoorAnalysisCells(context: EvaluationContext): OutdoorAnalysisCell[] {
  const buildingKeys = new Set(context.cells.building.map(key));
  const explicitPublicKeys = new Set(context.cells.explicitPublic.map(key));
  const explicitPathKeys = new Set(context.cells.explicitPath.map(key));
  const courtyardKeys = new Set(context.cells.courtyard.map(key));
  const landscapeKeys = new Set(context.cells.landscape.map(key));
  const landscapeAttributes = landscapeAttributesByCell(context);

  return context.cells.allowed
    .filter((cell) => !buildingKeys.has(key(cell)))
    .map((cell) => {
      const cellKey = key(cell);
      const source: OutdoorAnalysisCell["source"] = explicitPublicKeys.has(cellKey)
        ? "explicit_public"
        : explicitPathKeys.has(cellKey)
          ? "explicit_path"
          : courtyardKeys.has(cellKey)
            ? "courtyard"
            : landscapeKeys.has(cellKey)
              ? "landscape"
              : "unoccupied_site";
      const attributes = landscapeAttributes.get(cellKey) ?? { greenRatio: 0, visualPermeability: 1, windBlockageFactor: 0 };
      return { ...cell, source, ...attributes };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

export function resolveLayerAnalysisCells(context: EvaluationContext): OutdoorAnalysisCell[] {
  const buildingKeys = new Set(context.cells.building.map(key));
  const landscapeKeys = new Set(context.cells.landscape.map(key));
  const landscapeAttributes = landscapeAttributesByCell(context);
  return context.cells.analysisSurface
    .filter((cell) => !buildingKeys.has(key(cell)))
    .map((cell) => {
      const attributes = landscapeAttributes.get(key(cell)) ?? { greenRatio: 0, visualPermeability: 1, windBlockageFactor: 0 };
      return { ...cell, source: landscapeKeys.has(key(cell)) ? "landscape" as const : buildingKeys.has(key(cell)) ? "courtyard" as const : "unoccupied_site" as const, ...attributes };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);
}
export function resolveGreenAnalysisCells(context: EvaluationContext): OutdoorAnalysisCell[] {
  const buildingKeys = new Set(context.cells.building.map(key));
  const landscapeKeys = new Set(context.cells.landscape.map(key));
  const occupiedKeys = new Set(context.cells.occupied.map(key));
  const diagnostics: string[] = [];
  const landscapeAttributes = landscapeAttributesByCell(context, diagnostics);
  return context.cells.analysisSurface
    .map((cell) => {
      const cellKey = key(cell);
      const attributes = landscapeAttributes.get(cellKey) ?? { greenRatio: 0, visualPermeability: 1, windBlockageFactor: 0 };
      const source: OutdoorAnalysisCell["source"] = buildingKeys.has(cellKey) || occupiedKeys.has(cellKey)
        ? "dynamic_occupied"
        : landscapeKeys.has(cellKey) ? "landscape" : "unoccupied_site";
      return { ...cell, source, ...attributes, diagnostics: diagnostics.length ? [...new Set(diagnostics)] : undefined };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

function buildingHeightMap(context: EvaluationContext): Map<string, number> {
  const result = new Map<string, number>();
  for (const instance of context.instances) {
    const height = Math.max(0, instance.baseUnit.heightM ?? 0);
    for (const cell of instance.cells) result.set(key(cell), Math.max(result.get(key(cell)) ?? 0, height));
  }
  return result;
}

function landscapePermeabilityMap(context: EvaluationContext): Map<string, number> {
  const result = new Map<string, number>();
  for (const instance of context.instances) {
    const permeability = clamp01(instance.evaluation?.visualPermeability ?? 1);
    for (const cell of instance.cells) result.set(key(cell), Math.max(result.get(key(cell)) ?? 0, permeability));
  }
  return result;
}

function parseTime(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) throw new Error(`Invalid time: ${value}`);
  return hours + minutes / 60;
}

function dayOfYear(monthDay: string): number {
  const [month, day] = monthDay.split("-").map(Number);
  const date = new Date(Date.UTC(2024, month - 1, day));
  const start = new Date(Date.UTC(2024, 0, 0));
  return Math.floor((date.getTime() - start.getTime()) / 86400000);
}

function solarPosition(options: { latitude: number; longitude: number; utcOffsetHours: number; day: number; localHour: number; northAngleDeg: number }) {
  const gamma = 2 * Math.PI / 365 * (options.day - 1 + (options.localHour - 12) / 24);
  const equationOfTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const declination = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const trueSolarMinutes = options.localHour * 60 + equationOfTime + 4 * options.longitude - 60 * options.utcOffsetHours;
  const hourAngle = radians(trueSolarMinutes / 4 - 180);
  const latitude = radians(options.latitude);
  const altitude = Math.asin(Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle));
  const azimuth = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(latitude) - Math.tan(declination) * Math.cos(latitude)) + Math.PI + radians(options.northAngleDeg);
  return { altitude, azimuth };
}

function isSunOccluded(context: EvaluationContext, heights: Map<string, number>, x: number, z: number, sampleHeight: number, altitude: number, azimuth: number): boolean {
  if (altitude <= 0) return true;
  const step = context.site.cellSizeM / 4;
  const maxDistance = Math.hypot(context.site.cols * context.site.cellSizeM, context.site.rows * context.site.cellSizeM);
  for (let distance = step; distance <= maxDistance; distance += step) {
    const sampleX = x + Math.sin(azimuth) * distance;
    const sampleZ = z - Math.cos(azimuth) * distance;
    const col = Math.floor(sampleX / context.site.cellSizeM);
    const row = Math.floor(sampleZ / context.site.cellSizeM);
    if (row < 0 || col < 0 || row >= context.site.rows || col >= context.site.cols) return false;
    const obstacleHeight = heights.get(`${row}:${col}`) ?? 0;
    const rayHeight = sampleHeight + Math.tan(altitude) * distance;
    if (obstacleHeight > rayHeight) return true;
  }
  return false;
}

function evaluateSunlight(context: EvaluationContext, parameters: ScoringParameterResolver, outdoorCells: OutdoorAnalysisCell[]) {
  if (outdoorCells.length === 0) return { indicator: incomplete("sunlight_v2", "h", "NO_OUTDOOR_ANALYSIS_CELLS"), cells: [] as Array<GridCellRef & { value: number }> };
  const monthDay = parameters.getString("sl_eval_month_day");
  const start = parseTime(parameters.getString("sl_start_time"));
  const end = parseTime(parameters.getString("sl_end_time"));
  const stepMinutes = parameters.getNumber("sl_step_minutes");
  const targetHours = parameters.getNumber("sl_target_hours");
  const spacing = parameters.getNumber("sl_sample_spacing_m");
  const sampleHeight = parameters.getNumber("sl_sample_height_m");
  const latitude = parameters.getNumber("sl_latitude");
  const longitude = parameters.getNumber("sl_longitude");
  const utcOffsetHours = context.site.utcOffsetHours;
  const heights = buildingHeightMap(context);
  const samplesPerAxis = Math.max(1, Math.round(context.site.cellSizeM / spacing));
  const day = dayOfYear(monthDay);
  const durationMinutes = Math.round((end - start) * 60);
  if (stepMinutes <= 0 || durationMinutes < 0) throw new Error("Invalid sunlight analysis interval");
  // Each sample represents the interval starting at that time. The end is exclusive.
  const intervals: Array<ReturnType<typeof solarPosition> & { minutes: number }> = [];
  for (let elapsed = 0; elapsed < durationMinutes; elapsed += stepMinutes) {
    const sun = solarPosition({ latitude, longitude, utcOffsetHours, day, localHour: start + elapsed / 60, northAngleDeg: context.site.northAngleDeg });
    if (sun.altitude > 0) intervals.push({ ...sun, minutes: Math.min(stepMinutes, durationMinutes - elapsed) });
  }
  const values = outdoorCells.map((cell) => {
    let totalMinutes = 0;
    for (let sampleRow = 0; sampleRow < samplesPerAxis; sampleRow += 1) {
      for (let sampleCol = 0; sampleCol < samplesPerAxis; sampleCol += 1) {
        const x = (cell.col + (sampleCol + 0.5) / samplesPerAxis) * context.site.cellSizeM;
        const z = (cell.row + (sampleRow + 0.5) / samplesPerAxis) * context.site.cellSizeM;
        for (const sun of intervals) {
          if (!isSunOccluded(context, heights, x, z, sampleHeight, sun.altitude, sun.azimuth)) totalMinutes += sun.minutes;
        }
      }
    }
    return { ...cell, value: totalMinutes / (60 * samplesPerAxis * samplesPerAxis) };
  });
  const averageHours = values.reduce((sum, cell) => sum + cell.value, 0) / values.length;
  const score = 100 * values.reduce((sum, cell) => sum + Math.min(1, cell.value / targetHours), 0) / values.length;
  const compliant = values.filter((cell) => cell.value >= targetHours).length / values.length;
  return {
    cells: values,
    indicator: {
      formulaId: "sunlight_v2" as const, status: "estimated" as const, score: clampScore(score), rawValue: averageHours, rawUnit: "h",
      inputs: { monthDay, startHour: start, endHour: end, stepMinutes, targetHours, spacing, sampleHeight, latitude, longitude, timezone: context.site.timezone },
      breakdown: [
        { key: "averageSunlightHours", labelZh: "平均日照时数", labelEn: "Average sunlight hours", value: averageHours, unit: "h" },
        { key: "compliantPointRatio", labelZh: "达标点比例", labelEn: "Compliant point ratio", value: compliant, unit: "ratio" }
      ], warnings: ["SUNLIGHT_SIMPLIFIED_ESTIMATE"], estimated: true
    }
  };
}

function directionVector(direction: string): { row: number; col: number } {
  const vectors: Record<string, { row: number; col: number }> = {
    N: { row: 1, col: 0 }, NE: { row: 1, col: -1 }, E: { row: 0, col: -1 }, SE: { row: -1, col: -1 },
    S: { row: -1, col: 0 }, SW: { row: -1, col: 1 }, W: { row: 0, col: 1 }, NW: { row: 1, col: 1 }
  };
  return vectors[direction] ?? { row: 0, col: 0 };
}

function headingFromVector(vectorX: number, vectorZ: number): number {
  if (Math.abs(vectorX) < 1e-9 && Math.abs(vectorZ) < 1e-9) return 0;
  return ((Math.atan2(vectorX, -vectorZ) * 180 / Math.PI) % 360 + 360) % 360;
}

function evaluateWind(context: EvaluationContext, parameters: ScoringParameterResolver, outdoorCells: OutdoorAnalysisCell[]) {
  if (outdoorCells.length === 0) return { indicator: incomplete("wind_v2", "ratio", "NO_OUTDOOR_ANALYSIS_CELLS"), cells: [] as VectorGridResult["cells"] };
  const directions = parameters.getStringList("wd_directions");
  const directionWeights = parameters.getNumberList("wd_direction_weights");
  const blockageWeight = parameters.getNumber("wd_blockage_weight");
  const corridorWeight = parameters.getNumber("wd_corridor_weight");
  const analysisHeight = parameters.getNumber("wd_analysis_height_m");
  const buildingHeights = buildingHeightMap(context);
  const maxBuildingHeight = Math.max(analysisHeight, ...buildingHeights.values());
  const outdoorKeys = new Set(outdoorCells.map(key));
  const outdoorByKey = new Map(outdoorCells.map((cell) => [key(cell), cell]));
  const perDirection = directions.map((direction, index) => {
    const vector = directionVector(direction);
    const cellPotentials = outdoorCells.map((cell) => {
      let blockage = 0;
      for (let step = 1; step <= Math.max(context.site.rows, context.site.cols); step += 1) {
        const upstream = { row: cell.row - vector.row * step, col: cell.col - vector.col * step };
        if (upstream.row < 0 || upstream.col < 0 || upstream.row >= context.site.rows || upstream.col >= context.site.cols) break;
        const buildingHeight = buildingHeights.get(key(upstream));
        if (buildingHeight !== undefined) blockage = Math.max(blockage, buildingHeight / maxBuildingHeight);
        blockage = Math.max(blockage, outdoorByKey.get(key(upstream))?.windBlockageFactor ?? 0);
      }
      return { cell, value: clamp01(1 - blockage) };
    });
    const blockageRatio = 1 - cellPotentials.reduce((sum, item) => sum + item.value, 0) / cellPotentials.length;
    const upwindBoundary = outdoorCells.filter((cell) => !outdoorKeys.has(key({ row: cell.row - vector.row, col: cell.col - vector.col })));
    const corridorStarts = upwindBoundary.filter((startCell) => {
      let current: GridCellRef = startCell;
      for (let step = 0; step < Math.max(context.site.rows, context.site.cols); step += 1) {
        const next = { row: current.row + vector.row, col: current.col + vector.col };
        if (next.row < 0 || next.col < 0 || next.row >= context.site.rows || next.col >= context.site.cols) return true;
        if (!context.circulation.graph.nodes.has(key(next))) return false;
        current = next;
      }
      return true;
    }).length;
    const corridorRatio = upwindBoundary.length > 0 ? corridorStarts / upwindBoundary.length : 0;
    const potential = clamp01(blockageWeight * (1 - blockageRatio) + corridorWeight * corridorRatio);
    return { direction, weight: directionWeights[index] ?? 0, blockageRatio, corridorRatio, potential, cellPotentials };
  });
  const aggregate = normalizedWeightedAverage(perDirection.map((item) => ({ value: item.potential, weight: item.weight }))) ?? 0;
  const cells = outdoorCells.map((cell) => {
    const weighted = perDirection.map((item) => {
      const potential = item.cellPotentials.find((candidate) => key(candidate.cell) === key(cell))?.value ?? 0;
      return { vector: directionVector(item.direction), potential, weight: item.weight };
    });
    const weightTotal = weighted.reduce((sum, item) => sum + item.weight, 0);
    const vectorX = weightTotal > 0 ? weighted.reduce((sum, item) => sum + item.vector.col * item.potential * item.weight, 0) / weightTotal : 0;
    const vectorZ = weightTotal > 0 ? weighted.reduce((sum, item) => sum + item.vector.row * item.potential * item.weight, 0) / weightTotal : 0;
    return { row: cell.row, col: cell.col, magnitude: clamp01(Math.hypot(vectorX, vectorZ)), directionDeg: headingFromVector(vectorX, vectorZ), vectorX, vectorZ };
  });
  return {
    cells,
    indicator: {
      formulaId: "wind_v2" as const, status: "estimated" as const, score: clampScore(aggregate * 100), rawValue: aggregate, rawUnit: "ratio",
      inputs: { directions, directionWeights, blockageWeight, corridorWeight, analysisHeight, method: parameters.getString("wd_method") },
      breakdown: perDirection.flatMap((item) => [
        { key: `${item.direction}-blockage`, labelZh: `${item.direction}遮挡率`, labelEn: `${item.direction} blockage`, value: item.blockageRatio, unit: "ratio" },
        { key: `${item.direction}-corridor`, labelZh: `${item.direction}通廊率`, labelEn: `${item.direction} corridor`, value: item.corridorRatio, unit: "ratio" },
        { key: `${item.direction}-potential`, labelZh: `${item.direction}通风潜力`, labelEn: `${item.direction} potential`, value: item.potential, unit: "ratio" }
      ]), warnings: ["WIND_SIMPLIFIED_ESTIMATE"], estimated: true
    }
  };
}

function evaluateVisibility(context: EvaluationContext, parameters: ScoringParameterResolver, outdoorCells: OutdoorAnalysisCell[], options?: { forceFallback?: boolean }) {
  if (outdoorCells.length === 0) return { indicator: incomplete("visual_permeability_v2", "ratio", "NO_OUTDOOR_ANALYSIS_CELLS"), cells: [] as Array<GridCellRef & { value: number }> };
  const preferredViewpoints = options?.forceFallback ? [] : outdoorCells.filter((cell) => cell.source !== "unoccupied_site");
  const usesFallback = preferredViewpoints.length === 0;
  const viewpoints = usesFallback ? outdoorCells : preferredViewpoints;
  const rayCount = parameters.getNumber("vp_ray_count");
  const maxDistanceM = parameters.getNumber("vp_max_distance_m");
  const observerHeightM = parameters.getNumber("vp_observer_height_m");
  const buildingKeys = new Set(context.cells.building.map(key));
  const permeability = landscapePermeabilityMap(context);
  const step = context.site.cellSizeM / 4;
  const values = viewpoints.map((cell) => {
    let effectiveDistance = 0;
    for (let ray = 0; ray < rayCount; ray += 1) {
      const angle = 2 * Math.PI * ray / rayCount;
      let transmission = 1;
      for (let distance = step; distance <= maxDistanceM; distance += step) {
        const x = (cell.col + 0.5) * context.site.cellSizeM + Math.cos(angle) * distance;
        const z = (cell.row + 0.5) * context.site.cellSizeM + Math.sin(angle) * distance;
        const target = { row: Math.floor(z / context.site.cellSizeM), col: Math.floor(x / context.site.cellSizeM) };
        if (target.row < 0 || target.col < 0 || target.row >= context.site.rows || target.col >= context.site.cols) break;
        if (buildingKeys.has(key(target))) break;
        transmission *= permeability.get(key(target)) ?? 1;
        effectiveDistance += step * transmission;
      }
    }
    return { ...cell, value: clamp01(effectiveDistance / (rayCount * maxDistanceM)) };
  });
  const mean = values.reduce((sum, cell) => sum + cell.value, 0) / values.length;
  return {
    cells: values,
    indicator: {
      formulaId: "visual_permeability_v2" as const, status: usesFallback ? "estimated" as const : "complete" as const, score: clampScore(mean * 100), rawValue: mean, rawUnit: "ratio",
      inputs: { rayCount, maxDistanceM, observerHeightM, viewpointSource: usesFallback ? "fallback_outdoor_cells" : parameters.getString("vp_viewpoint_source"), landscapeField: parameters.getString("vp_landscape_field") },
      breakdown: [
        { key: "viewpointCount", labelZh: "视点数", labelEn: "Viewpoint count", value: values.length },
        { key: "meanVisibility", labelZh: "平均视觉通透性", labelEn: "Mean visibility", value: mean, unit: "ratio" },
        { key: "minVisibility", labelZh: "最小视觉通透性", labelEn: "Minimum visibility", value: Math.min(...values.map((cell) => cell.value)), unit: "ratio" },
        { key: "maxVisibility", labelZh: "最大视觉通透性", labelEn: "Maximum visibility", value: Math.max(...values.map((cell) => cell.value)), unit: "ratio" }
      ], warnings: usesFallback ? ["VISIBILITY_FALLBACK_OUTDOOR_CELLS"] : [], estimated: usesFallback
    }
  };
}

function greenLayer(outdoorCells: OutdoorAnalysisCell[]): ScalarGridResult {
  const cells = outdoorCells.map((cell) => ({ row: cell.row, col: cell.col, value: Math.round(cell.greenRatio * 10000) / 100 }));
  const diagnostics = [...new Set(outdoorCells.flatMap((cell) => cell.diagnostics ?? []))];
  return {
    kind: "scalar-grid", layerId: "green-ratio", formulaId: "green_ratio_v2", formulaVersion: "platform_v2",
    status: cells.length ? "complete" : "incomplete",
    provenance: { source: "platform_v2", method: "base_unit_green_attributes_by_allowed_cell", precision: { zh: "基于平台 BaseUnit 属性与场地网格的确定性分析。", en: "Deterministic analysis from platform BaseUnit attributes and the site grid." }, deterministic: true },
    min: cells.length ? Math.min(...cells.map((cell) => cell.value)) : null,
    max: cells.length ? Math.max(...cells.map((cell) => cell.value)) : null,
    unit: "%", legend: { zh: "绿化率", en: "Green ratio" }, cells,
    warnings: [...diagnostics, ...(cells.length ? [] : ["NO_OUTDOOR_ANALYSIS_CELLS"])]
  };
}

function sunlightLayer(options: { status: IndicatorStatus; cells: Array<GridCellRef & { value: number }>; warnings: string[] }): ScalarGridResult {
  return {
    kind: "scalar-grid", layerId: "sunlight", formulaId: "sunlight_v2", formulaVersion: "platform_v2", status: options.status, estimated: true,
    provenance: { source: "platform_v2", method: "solar_position_and_envelope_occlusion_interval_minutes", precision: { zh: "简化包络级日照估算，不是法规级日照分析。", en: "Simplified envelope-level sunlight estimate; not regulation-grade." }, deterministic: true },
    min: options.cells.length ? Math.min(...options.cells.map((cell) => cell.value)) : null,
    max: options.cells.length ? Math.max(...options.cells.map((cell) => cell.value)) : null,
    unit: "h", legend: { zh: "简化日照时数", en: "Simplified sunlight hours" }, cells: options.cells, warnings: options.warnings
  };
}

function windLayer(options: { status: IndicatorStatus; cells: VectorGridResult["cells"]; warnings: string[] }): VectorGridResult {
  return {
    kind: "vector-grid", layerId: "wind", formulaId: "wind_v2", formulaVersion: "platform_v2", status: options.status, estimated: true,
    provenance: { source: "platform_v2", method: "weighted_prevailing_direction_blockage_vectors", precision: { zh: "基于主导风向与简化遮挡的启发式向量场，不是 CFD。", en: "Heuristic vector field from prevailing winds and simplified blockage; not CFD." }, deterministic: true },
    min: options.cells.length ? Math.min(...options.cells.map((cell) => cell.magnitude)) : null,
    max: options.cells.length ? Math.max(...options.cells.map((cell) => cell.magnitude)) : null,
    unit: "relative", legend: { zh: "相对风强与流向", en: "Relative wind magnitude and flow direction" }, cells: options.cells, warnings: options.warnings
  };
}
function visibilityLayer(options: { status: IndicatorStatus; cells: Array<GridCellRef & { value: number }>; warnings: string[] }): ScalarGridResult {
  return {
    kind: "scalar-grid", layerId: "visibility", formulaId: "visual_permeability_v2", formulaVersion: "platform_v2", status: options.status, estimated: options.status === "estimated",
    provenance: { source: "platform_v2", method: "isovist_ray_sampling_per_viewpoint", precision: { zh: "基于每个视点72条等视域射线的确定性通透性估计。", en: "Deterministic visibility estimate from 72 isovist rays per viewpoint." }, deterministic: true },
    min: options.cells.length ? Math.min(...options.cells.map((cell) => cell.value)) : null,
    max: options.cells.length ? Math.max(...options.cells.map((cell) => cell.value)) : null,
    unit: "ratio", legend: { zh: "视觉通透性", en: "Visual permeability" }, cells: options.cells, warnings: options.warnings
  };
}

export function evaluateEnvironment(context: EvaluationContext, parameters: ScoringParameterResolver): EnvironmentalEvaluationResult {
  const outdoorCells = resolveOutdoorAnalysisCells(context);
  const layerCells = resolveLayerAnalysisCells(context);
  const greenCells = resolveGreenAnalysisCells(context);
  const sunlight = evaluateSunlight(context, parameters, outdoorCells);
  const wind = evaluateWind(context, parameters, outdoorCells);
  const visibility = evaluateVisibility(context, parameters, outdoorCells);
  const layerSunlight = evaluateSunlight(context, parameters, layerCells);
  const layerWind = evaluateWind(context, parameters, layerCells);
  // The layer covers the whole analysis surface (fallback viewpoints), so
  // every region has measurable visibility values; the indicator keeps the
  // preferred public/path viewpoint semantics for scoring.
  const layerVisibility = evaluateVisibility(context, parameters, layerCells, { forceFallback: true });
  return {
    indicators: { sunlight_v2: sunlight.indicator, wind_v2: wind.indicator, visual_permeability_v2: visibility.indicator },
    layers: [
      greenLayer(greenCells),
      sunlightLayer({ status: sunlight.indicator.status, cells: layerSunlight.cells, warnings: layerSunlight.indicator.warnings }),
      windLayer({ status: wind.indicator.status, cells: layerWind.cells, warnings: layerWind.indicator.warnings }),
      visibilityLayer({ status: visibility.indicator.status, cells: layerVisibility.cells, warnings: visibility.indicator.warnings })
    ],
    outdoorCells
  };
}
