import type { DecisionContext, DecisionMetricValueBasis, TargetRegionSnapshot } from "@/domain/decision";
import { buildIntentTargetAggregate } from "./intent-target";

export type DecisionMetricObservation = {
  before: number | null;
  after: number | null;
  delta: number | null;
  unit: string;
  valueBasis: DecisionMetricValueBasis;
};

function difference(before: number | null, after: number | null) {
  return before !== null && after !== null ? after - before : null;
}

function scoreFor(context: DecisionContext, metricId: string) {
  if (metricId === "overall") return context.evaluation?.overallScore ?? null;
  const dimension = context.evaluation?.dimensions.find((item) => item.dimensionId === metricId);
  if (dimension) return dimension.score;
  return context.evaluation?.dimensions.flatMap((item) => item.indicators).find((item) => item.indicatorId === metricId)?.score ?? null;
}

function rawFor(context: DecisionContext, metricId: string, target?: TargetRegionSnapshot) {
  // Region-scoped goals must observe the region, not the global indicator
  // value; the analysis grid provides the region aggregate when the metric
  // has a matching layer (green-ratio / sunlight / wind).
  if (target) {
    const layerId = analysisLayerId(metricId);
    const layer = context.analysisResults.find((item) => item.layerId === layerId);
    if (layer) return buildIntentTargetAggregate(context, target).layers[layerId]?.value ?? null;
  }
  const evaluated = context.evaluation?.dimensions.flatMap((item) => item.indicators).find((item) => item.indicatorId === metricId)?.rawValue;
  if (evaluated !== undefined && evaluated !== null) return evaluated;
  return context.analysisResults.find((item) => item.layerId === analysisLayerId(metricId))?.aggregate?.value ?? null;
}

function analysisLayerId(metricId: string) {
  return metricId === "visual-permeability" ? "visibility" : metricId;
}

function analysisFor(context: DecisionContext, metricId: string, target?: TargetRegionSnapshot) {
  const layerId = analysisLayerId(metricId);
  if (target) return buildIntentTargetAggregate(context, target).layers[layerId]?.value ?? null;
  return context.analysisResults.find((item) => item.layerId === layerId)?.aggregate?.value ?? null;
}

function opennessFor(context: DecisionContext, target?: TargetRegionSnapshot) {
  const cells = target?.cells ?? context.grid.surfaces.filter((cell) => cell.analysisEnabled && cell.surface !== "outside" && cell.surface !== "restricted").map(({ row, col }) => ({ row, col }));
  if (cells.length === 0) return null;
  const occupied = new Set(context.placements.flatMap((placement) => placement.footprint.map((cell) => `${cell.row}:${cell.col}`)));
  const open = cells.filter((cell) => !occupied.has(`${cell.row}:${cell.col}`)).length;
  return open / cells.length;
}

function metricValue(context: DecisionContext, metricId: string, valueBasis: DecisionMetricValueBasis, target?: TargetRegionSnapshot) {
  if (metricId === "target-open-cell-ratio") return opennessFor(context, target);
  if (valueBasis === "score") return scoreFor(context, metricId);
  if (valueBasis === "raw") return rawFor(context, metricId, target);
  return analysisFor(context, metricId, target);
}

export function decisionMetricObservations(current: DecisionContext, projected: DecisionContext, target?: TargetRegionSnapshot) {
  return Object.fromEntries(current.metricCatalog.map((metric) => {
    const before = metricValue(current, metric.metricId, metric.valueBasis, target);
    const after = metricValue(projected, metric.metricId, metric.valueBasis, target);
    return [metric.metricId, {
      before,
      after,
      delta: difference(before, after),
      unit: metric.unit,
      valueBasis: metric.valueBasis
    } satisfies DecisionMetricObservation];
  }));
}

export function decisionScoreDeltas(current: DecisionContext, projected: DecisionContext) {
  const metricIds = new Set(["overall", ...[...current.metricCatalog, ...projected.metricCatalog].map((metric) => metric.metricId)]);
  return Object.fromEntries([...metricIds].map((metricId) => [metricId, difference(scoreFor(current, metricId), scoreFor(projected, metricId))]));
}

export type DecisionMetricScoreChange = {
  before: number | null;
  after: number | null;
  delta: number | null;
};

/**
 * Score-scale before/after for every scoreable metric plus the overall score.
 * Used by the retained layout-change record so change questions can be
 * answered on the official 0-100 scale.
 */
export function decisionMetricScoreChanges(current: DecisionContext, projected: DecisionContext): Record<string, DecisionMetricScoreChange> {
  const metricIds = new Set(["overall", ...[...current.metricCatalog, ...projected.metricCatalog].map((metric) => metric.metricId)]);
  return Object.fromEntries([...metricIds].map((metricId) => {
    const before = scoreFor(current, metricId);
    const after = scoreFor(projected, metricId);
    return [metricId, { before, after, delta: difference(before, after) }];
  }));
}

/**
 * User-facing scale for a goal's change values. Score-backed ratio
 * indicators (visual-permeability) must be presented on the official 0-100
 * 分 scale so candidate cards and assistant answers agree with the scoring
 * dashboard; other metrics keep their own units (green-ratio %, hours, …).
 */
function goalDisplayScale(goal: { metricId: string; valueBasis: DecisionMetricValueBasis; unit: string }): { scale: number; unit: string } {
  if (goal.metricId === "visual-permeability" && goal.valueBasis === "raw" && /ratio/i.test(goal.unit)) {
    return { scale: 100, unit: "分" };
  }
  return { scale: 1, unit: goal.unit };
}

export type DisplayGoalObservation = {
  metricId: string;
  label: string;
  before: number | null;
  after: number | null;
  delta: number | null;
  unit: string;
};

export function displayGoalObservation(goal: { metricId: string; label: string; valueBasis: DecisionMetricValueBasis; unit: string; before: number | null; after: number | null; delta: number | null }): DisplayGoalObservation {
  const { scale, unit } = goalDisplayScale(goal);
  return {
    metricId: goal.metricId,
    label: goal.label,
    before: goal.before === null ? null : goal.before * scale,
    after: goal.after === null ? null : goal.after * scale,
    delta: goal.delta === null ? null : goal.delta * scale,
    unit
  };
}
