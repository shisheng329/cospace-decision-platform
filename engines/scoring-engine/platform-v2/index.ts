import type {
  DimensionResult,
  EvaluationResult,
  FormulaId,
  IndicatorResult,
  IndicatorStatus,
  ScoringIndicator,
  ScoringRuleSet,
  ScoringTargetSet
} from "@/domain/types";
import type { EvaluationContext } from "@/engines/evaluation-context";
import { evaluateEnvironment, type EnvironmentalEvaluationResult } from "@/engines/environment-engine";
import { calculateTheoreticalMaxSse, clamp01, clampScore, distributionScore, normalizedWeightedAverage } from "./math";
import { ScoringParameterResolver } from "./parameters";
import { analyzePathConflicts, buildSharedPathEvaluation, summarizeAccessibilityByCategory, type SharedPathEvaluation } from "./paths";

const CATEGORIES = ["learning", "living", "health", "social", "commercial", "innovation"] as const;

type CalculatorOutput = {
  status: IndicatorStatus;
  score: number | null;
  rawValue: number | null;
  rawUnit: string;
  inputs: IndicatorResult["inputs"];
  breakdown?: IndicatorResult["breakdown"];
  warnings?: string[];
  estimated?: boolean;
};

export type SharedEvaluationArtifacts = { paths: SharedPathEvaluation; environment?: EnvironmentalEvaluationResult };
export type IndicatorCalculator = (context: EvaluationContext, parameters: ScoringParameterResolver, shared?: SharedEvaluationArtifacts) => CalculatorOutput;

const incomplete = (rawUnit: string, warning: string, inputs: IndicatorResult["inputs"] = {}): CalculatorOutput => ({
  status: "incomplete", score: null, rawValue: null, rawUnit, inputs, warnings: [warning]
});

const complete = (score: number, rawValue: number, rawUnit: string, inputs: IndicatorResult["inputs"], warnings: string[] = []): CalculatorOutput => ({
  status: "complete", score: clampScore(score), rawValue, rawUnit, inputs, warnings
});

export const calculateFunctionalCoverage: IndicatorCalculator = (context, parameters) => {
  const actual = CATEGORIES.map((category) => context.demand.categoryTotals[category]);
  const target = CATEGORIES.map((category) => parameters.getNumber(`fc_expected_${category}`));
  const result = distributionScore(actual, target);
  if (!result) return incomplete("SSE", "No functional demand is available for this layout.", { actual, target });
  return complete(result.score, result.sse, "SSE", { actual, target, theoreticalMaxSse: calculateTheoreticalMaxSse(target) });
};

export const calculateServiceAccessibility: IndicatorCalculator = (_context, parameters, shared) => {
  if (!shared) return incomplete("ratio", "Shared path evaluation is unavailable.");
  if (shared.paths.demandPaths.length === 0) return incomplete("ratio", "No demand mass is available for accessibility evaluation.");
  let numerator = 0;
  let denominator = 0;
  for (const path of shared.paths.demandPaths) {
    const categoryWeight = parameters.getNumber(`sa_weight_${path.demand.category}`);
    const weightedDemand = path.demand.mass * categoryWeight;
    denominator += weightedDemand;
    numerator += weightedDemand * path.accessibility;
  }
  if (denominator <= 0) return incomplete("ratio", "Weighted service demand is zero.");
  const accessible = numerator / denominator;
  return {
    ...complete(accessible * 100, accessible, "ratio", {
      fullDistanceM: parameters.getNumber("sa_full_distance_m"),
      maxDistanceM: parameters.getNumber("sa_max_distance_m"),
      pathMode: parameters.getString("sa_path_mode"),
      demandPathCount: shared.paths.demandPaths.length
    }),
    breakdown: summarizeAccessibilityByCategory(shared.paths.demandPaths)
  };
};

export const calculateCirculationConflict: IndicatorCalculator = (_context, parameters, shared) => {
  if (!shared) return incomplete("ratio", "Shared path evaluation is unavailable.");
  const paths = shared.paths.validPaths;
  if (paths.length === 0) return incomplete("ratio", "No valid service paths are available for circulation evaluation.");
  if (paths.length === 1) return complete(100, 0, "ratio", { pathCount: 1, potentialPairCount: 0 });
  const summary = analyzePathConflicts(paths, parameters.getNumber("cc_overlap_weight"), parameters.getNumber("cc_opposite_weight"));
  return {
    ...complete(100 * clamp01(1 - summary.conflictRatio), summary.conflictRatio, "ratio", {
      ...summary,
      endpointToleranceM: parameters.getNumber("cc_endpoint_tolerance_m")
    }),
    breakdown: Object.entries(summary).map(([itemKey, value]) => ({ key: itemKey, labelZh: itemKey, labelEn: itemKey, value }))
  };
};
export const calculateSpaceUtilization: IndicatorCalculator = (context, parameters) => {
  const area = context.site.effectiveDevelopableAreaM2;
  if (area <= 0) return incomplete("ratio", "Effective developable area is zero.");
  const coverage = context.areas.occupiedAreaM2 / area;
  const far = context.areas.floorAreaM2 / area;
  const coverageTarget = parameters.getNumber("su_coverage_target");
  const farTarget = parameters.getNumber("su_far_target");
  const coverageWeight = parameters.getNumber("su_coverage_weight");
  const farWeight = parameters.getNumber("su_far_weight");
  const utilization = normalizedWeightedAverage([
    { value: Math.min(1, coverage / coverageTarget), weight: coverageWeight },
    { value: Math.min(1, far / farTarget), weight: farWeight }
  ]);
  if (utilization === undefined) return incomplete("ratio", "Space-utilization weights are invalid.");
  const warnings = context.areas.occupiedAreaM2 === 0 ? ["The site has not been configured with placed units."] : [];
  return complete(utilization * 100, coverage, "ratio", { coverage, far, coverageTarget, farTarget, coverageWeight, farWeight }, warnings);
};

export const calculatePublicSpaceRatio: IndicatorCalculator = (context, parameters) => {
  if (context.areas.occupiedAreaM2 <= 0) return incomplete("ratio", "Occupied area is zero.");
  const denominator = parameters.getString("po_denominator");
  if (denominator !== "occupied_area") return incomplete("ratio", `Unsupported public-space denominator: ${denominator}`);
  const ratio = context.areas.publicOpenAreaM2 / context.areas.occupiedAreaM2;
  const target = parameters.getNumber("po_target_ratio");
  if (target <= 0) return incomplete("ratio", "Public-space target must be positive.");
  return complete(100 * clamp01(1 - Math.abs(ratio - target) / target), ratio, "ratio", { ratio, target, denominator });
};

export const calculateActivityCapacity: IndicatorCalculator = (context, parameters) => {
  const edges = parameters.getString("ac_bin_edges").split("|").map(Number);
  if (edges.length !== 3 || edges.some((edge) => !Number.isFinite(edge))) return incomplete("SSE", "Activity-capacity bin edges are invalid.");
  const counts = [0, 0, 0, 0];
  for (const instance of context.instances) {
    const capacity = instance.evaluation?.activityCapacity;
    if (!capacity || capacity <= 0) continue;
    if (capacity <= edges[0]) counts[0] += 1;
    else if (capacity <= edges[1]) counts[1] += 1;
    else if (capacity < edges[2]) counts[2] += 1;
    else counts[3] += 1;
  }
  const target = ["le50", "50_100", "100_200", "ge200"].map((bin) => parameters.getNumber(`ac_expected_${bin}`));
  if (counts.reduce((sum, count) => sum + count, 0) === 0) {
    return complete(0, 0, "SSE", { counts, target, edges }, ["No activity-capacity spaces are present."]);
  }
  const result = distributionScore(counts, target);
  if (!result) return incomplete("SSE", "Activity-capacity distribution cannot be calculated.", { counts, target, edges });
  return complete(result.score, result.sse, "SSE", { counts, target, edges, theoreticalMaxSse: result.sseMax });
};

export const calculateGreenRatio: IndicatorCalculator = (context, parameters) => {
  if (context.areas.occupiedAreaM2 <= 0) return incomplete("ratio", "Occupied area is zero.");
  const ratio = context.areas.greenAreaM2 / context.areas.occupiedAreaM2;
  const low = parameters.getNumber("gr_low");
  const mid = parameters.getNumber("gr_mid");
  const high = parameters.getNumber("gr_high");
  const lowScore = parameters.getNumber("gr_score_low");
  const midScore = parameters.getNumber("gr_score_mid");
  const highScore = parameters.getNumber("gr_score_high");
  let score: number;
  if (ratio < low) score = low > 0 ? lowScore * ratio / low : 0;
  else if (ratio < mid) score = lowScore + (midScore - lowScore) * (ratio - low) / (mid - low);
  else if (ratio < high) score = midScore + (highScore - midScore) * (ratio - mid) / (high - mid);
  else score = highScore;
  return complete(score, ratio, "ratio", { ratio, low, mid, high, lowScore, midScore, highScore });
};

export const calculateFormDiversity: IndicatorCalculator = (context, parameters) => {
  const typeCount = parameters.getNumber("fd_type_count");
  const counts = Object.values(context.counts.buildingTypes);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return complete(0, 0, "entropy", { counts, typeCount }, ["No building Base Unit instances are present."]);
  const entropy = counts.reduce((sum, count) => count > 0 ? sum - (count / total) * Math.log(count / total) : sum, 0);
  const denominator = Math.log(typeCount);
  if (denominator <= 0) return incomplete("entropy", "Form-diversity type count must be greater than one.");
  return complete(100 * entropy / denominator, entropy, "entropy", { counts, typeCount, total });
};

export const calculateCultureSymbolDensity: IndicatorCalculator = (context, parameters) => {
  const areaDivisor = parameters.getNumber("cs_area_divisor");
  const target = parameters.getNumber("cs_target_per_ha");
  if (context.site.effectiveDevelopableAreaM2 <= 0 || areaDivisor <= 0 || target <= 0) return incomplete("count/ha", "Cultural-symbol density parameters are invalid.");
  const density = context.counts.culturalSymbols / context.site.effectiveDevelopableAreaM2 * areaDivisor;
  return complete(100 * Math.min(1, density / target), density, "count/ha", { symbolCount: context.counts.culturalSymbols, areaDivisor, target });
};

function environmentalCalculator(formulaId: "sunlight_v2" | "wind_v2" | "visual_permeability_v2"): IndicatorCalculator {
  return (_context, _parameters, shared) => {
    if (!shared?.environment) return incomplete("", "Shared environmental evaluation is unavailable.");
    const result = shared.environment.indicators[formulaId];
    return {
      status: result.status,
      score: result.score,
      rawValue: result.rawValue,
      rawUnit: result.rawUnit,
      inputs: result.inputs,
      breakdown: result.breakdown,
      warnings: result.warnings,
      estimated: result.estimated
    };
  };
}

export const formulaRegistry: Record<FormulaId, IndicatorCalculator> = {
  functional_coverage_v2: calculateFunctionalCoverage,
  service_accessibility_v2: calculateServiceAccessibility,
  space_utilization_v2: calculateSpaceUtilization,
  circulation_crossing_v2: calculateCirculationConflict,
  public_space_ratio_v2: calculatePublicSpaceRatio,
  activity_capacity_v2: calculateActivityCapacity,
  green_ratio_v2: calculateGreenRatio,
  sunlight_v2: environmentalCalculator("sunlight_v2"),
  wind_v2: environmentalCalculator("wind_v2"),
  visual_permeability_v2: environmentalCalculator("visual_permeability_v2"),
  form_diversity_v2: calculateFormDiversity,
  culture_symbol_density_v2: calculateCultureSymbolDensity
};

function evaluateIndicator(context: EvaluationContext, indicator: ScoringIndicator, parameters: ScoringParameterResolver, shared: SharedEvaluationArtifacts): IndicatorResult {
  if (!indicator.formulaId) throw new Error(`Indicator ${indicator.id} has no formulaId`);
  let output: CalculatorOutput;
  try {
    output = formulaRegistry[indicator.formulaId](context, parameters, shared);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output = incomplete(indicator.rawUnit ?? "", message);
  }
  return {
    indicatorId: indicator.id,
    formulaId: indicator.formulaId,
    formulaVersion: "platform_v2",
    status: output.status,
    score: output.score,
    rawValue: output.rawValue,
    rawUnit: output.rawUnit || indicator.rawUnit || "",
    weight: indicator.weight,
    weightedContribution: output.score === null ? null : output.score * indicator.weight,
    inputs: output.inputs,
    breakdown: output.breakdown ?? [],
    warnings: output.warnings ?? [],
    estimated: output.estimated
  };
}

function aggregateDimension(dimensionId: string, weight: number, indicators: IndicatorResult[]): DimensionResult {
  const allAvailable = indicators.every((indicator) => indicator.status === "complete" || indicator.status === "estimated");
  const score = allAvailable ? normalizedWeightedAverage(indicators.map((indicator) => ({ value: indicator.score ?? 0, weight: indicator.weight }))) ?? null : null;
  const status: IndicatorStatus = !allAvailable ? "incomplete" : indicators.some((indicator) => indicator.status === "estimated") ? "estimated" : "complete";
  return { dimensionId, score, weight, weightedContribution: score === null ? null : score * weight, indicators, status };
}

function evaluateWithShared(context: EvaluationContext, ruleSet: ScoringRuleSet, parameters: ScoringParameterResolver, shared: SharedEvaluationArtifacts, layoutRevision: string | number): EvaluationResult {
  const dimensions = ruleSet.dimensions.map((dimension) => aggregateDimension(
    dimension.id,
    dimension.weight,
    dimension.indicators.map((indicator) => evaluateIndicator(context, indicator, parameters, shared))
  ));
  const allAvailable = dimensions.every((dimension) => dimension.status === "complete" || dimension.status === "estimated");
  const overallScore = allAvailable ? normalizedWeightedAverage(dimensions.map((dimension) => ({ value: dimension.score ?? 0, weight: dimension.weight }))) ?? null : null;
  const indicators = dimensions.flatMap((dimension) => dimension.indicators);
  const completedIndicators = indicators.filter((indicator) => indicator.status === "complete" || indicator.status === "estimated").length;
  return {
    formulaVersion: "platform_v2",
    calculationRevision: "sunlight-interval-v1",
    overallScore,
    completion: { completedIndicators, totalIndicators: 12, ratio: completedIndicators / 12 },
    dimensions,
    generatedAt: new Date().toISOString(),
    layoutRevision,
    warnings: [...context.warnings, ...indicators.flatMap((indicator) => indicator.warnings)]
  };
}

export type EvaluationBundle = { evaluationResult: EvaluationResult; environmentLayers: EnvironmentalEvaluationResult["layers"] };

export function evaluateLayoutBundle(context: EvaluationContext, ruleSet: ScoringRuleSet, targets: ScoringTargetSet, layoutRevision: string | number): EvaluationBundle {
  const parameters = new ScoringParameterResolver(targets);
  const shared: SharedEvaluationArtifacts = {
    paths: buildSharedPathEvaluation(context, parameters),
    environment: evaluateEnvironment(context, parameters)
  };
  return {
    evaluationResult: evaluateWithShared(context, ruleSet, parameters, shared, layoutRevision),
    environmentLayers: shared.environment?.layers ?? []
  };
}

export function evaluateLayout(context: EvaluationContext, ruleSet: ScoringRuleSet, targets: ScoringTargetSet, layoutRevision: string | number): EvaluationResult {
  return evaluateLayoutBundle(context, ruleSet, targets, layoutRevision).evaluationResult;
}
export { calculateTheoreticalMaxSse, clamp01, clampScore, distributionScore, normalizedWeightedAverage } from "./math";
export { ScoringParameterResolver } from "./parameters";
export { accessibilityFactor, analyzePathConflicts, buildSharedPathEvaluation } from "./paths";
