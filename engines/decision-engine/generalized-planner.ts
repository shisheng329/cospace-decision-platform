import type { DecisionIntent } from "@/domain/decision-assistant";
import type {
  CandidateOption,
  DecisionContext,
  DecisionMetricCatalogEntry,
  DecisionProposal,
  DecisionRequestEnvelope,
  GoalSatisfaction,
  GroundedGoalSet,
  ProposedOperation,
  TargetRegionSnapshot
} from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { getPlacedGridCells, getRectFootprintCells, rotatePlacementAroundCenter } from "@/engines/grid-edit-engine";
import { canonicalSerialize, fingerprintDecisionContext, fingerprintLayout, sha256Fingerprint } from "./fingerprint";
import { analyzeDecisionFeasibility, groundDecisionIntent } from "./goal-grounder";
import { buildIntentTargetAggregate, resolveDecisionIntentTarget, selectWeakRegionForMetric, type IntentTargetResolution, type WeakRegionBias } from "./intent-target";
import type { DecisionFeasibility } from "./goal-grounder";
import { metricCatalogEntry } from "./metric-catalog";
import { parseDecisionProposal } from "./schema";

type PlanEvaluation = Awaited<ReturnType<NonNullable<DecisionRequestEnvelope["evaluatePlan"]>>>;
type OperationDraft =
  | { kind: "add"; placement: PlacedSpaceUnit }
  | { kind: "remove"; placement: PlacedSpaceUnit }
  | { kind: "move"; before: PlacedSpaceUnit; after: PlacedSpaceUnit }
  | { kind: "rotate"; before: PlacedSpaceUnit; after: PlacedSpaceUnit }
  | { kind: "set-locked"; before: PlacedSpaceUnit; after: PlacedSpaceUnit };
type StrategyCandidate = {
  strategy: "add" | "move" | "rotate" | "remove" | "combined";
  operations: LayoutOperation[];
  proposed: ProposedOperation[];
  stableKey: string;
};
type EvaluatedPlan = StrategyCandidate & {
  evaluation: PlanEvaluation;
  satisfaction: GoalSatisfaction[];
  primarySatisfied: boolean;
  primaryScore: number;
  secondarySatisfied: number;
  secondaryScore: number;
  overallDelta: number;
  safetySatisfied: boolean;
  preferenceScore: number;
  recommendationEligible: boolean;
  primaryImproves: boolean;
  hasTradeoff: boolean;
};

const EPSILON = 1e-9;

function cellKey(row: number, col: number) {
  return `${row}:${col}`;
}

function operationPlacementIds(operation: LayoutOperation) {
  if (operation.kind === "add" || operation.kind === "remove") return [operation.placement.id];
  return [operation.before.id, operation.after.id];
}

function planConflicts(left: StrategyCandidate, right: StrategyCandidate) {
  const leftIds = new Set(left.operations.flatMap(operationPlacementIds));
  return right.operations.flatMap(operationPlacementIds).some((id) => leftIds.has(id));
}

async function operationId(seed: string, operation: OperationDraft) {
  return `decision-op-${(await sha256Fingerprint({ seed, operation })).slice(0, 16)}`;
}

async function withOperationId(seed: string, operation: OperationDraft): Promise<LayoutOperation> {
  return { ...operation, id: await operationId(seed, operation) } as LayoutOperation;
}

async function placementId(seed: string, spaceUnitId: string, row: number, col: number) {
  return `decision-placement-${(await sha256Fingerprint({ seed, spaceUnitId, row, col })).slice(0, 16)}`;
}

function legalSurfaceKeys(context: DecisionContext) {
  return new Set(context.grid.surfaces.filter((cell) => cell.analysisEnabled && cell.surface !== "outside" && cell.surface !== "restricted").map((cell) => cellKey(cell.row, cell.col)));
}

function occupiedKeys(context: DecisionContext, excludedPlacementId?: string) {
  return new Set(context.placements.filter((placement) => placement.id !== excludedPlacementId).flatMap((placement) => placement.footprint.map((cell) => cellKey(cell.row, cell.col))));
}

function validAnchor(context: DecisionContext, unit: DecisionContext["availableSpaceUnits"][number], placement: PlacedSpaceUnit, excludedPlacementId?: string) {
  const allowed = legalSurfaceKeys(context);
  const occupied = occupiedKeys(context, excludedPlacementId);
  return getPlacedGridCells(getRectFootprintCells(unit.footprint), unit.footprint, placement)
    .every((cell) => allowed.has(cellKey(cell.row, cell.col)) && !occupied.has(cellKey(cell.row, cell.col)));
}

function sortedLegalCells(context: DecisionContext) {
  return context.grid.surfaces
    .filter((cell) => cell.analysisEnabled && cell.surface !== "outside" && cell.surface !== "restricted")
    .map(({ row, col }) => ({ row, col }))
    .sort((left, right) => left.row - right.row || left.col - right.col);
}

function primaryMetric(goalSet: GroundedGoalSet) {
  const planningIds = new Set(goalSet.planningCoverage.filter((coverage) => coverage.support === "drives-planning").map((coverage) => coverage.goalId));
  return [...goalSet.primaryGoals, ...goalSet.secondaryGoals].find((goal) => planningIds.has(goal.goalId))?.metricId;
}

function unitMetricPreference(unit: DecisionContext["availableSpaceUnits"][number], metricId: string | undefined) {
  if (metricId === "public-open-space-ratio") return unit.metrics.publicRatio ?? 0;
  if (metricId === "green-ratio") return unit.metrics.greenRatio ?? 0;
  if (metricId === "activity-capacity") return unit.metrics.activityCapacity ?? 0;
  if (metricId === "campus-symbol-density") return unit.metrics.campusCulturePoints ?? 0;
  return 0;
}

function targetKeys(target?: TargetRegionSnapshot) {
  return new Set((target?.cells ?? []).map((cell) => cellKey(cell.row, cell.col)));
}

function regionDistance(footprint: Array<{ row: number; col: number }>, regionSet: Set<string>) {
  let minimum = Number.POSITIVE_INFINITY;
  for (const cell of footprint) {
    for (const keyValue of regionSet) {
      const [row, col] = keyValue.split(":").map(Number);
      const distance = Math.abs(cell.row - row) + Math.abs(cell.col - col);
      if (distance < minimum) minimum = distance;
    }
  }
  return minimum;
}

function displayCode(context: DecisionContext, placement: DecisionContext["placements"][number]) {
  return placement.displayCode ?? "目标单元";
}

async function addCandidates(context: DecisionContext, goalSet: GroundedGoalSet, seed: string, target?: TargetRegionSnapshot) {
  if (!goalSet.allowedOperations.includes("add") || context.placements.length >= context.constraints.maxPlacedUnits) return [];
  const metricId = primaryMetric(goalSet);
  const cells = sortedLegalCells(context);
  const targetSet = targetKeys(target);
  // Enumerate across every available unit instead of truncating to the first
  // six, so non-region requests consider the full canvas and region requests
  // consider every unit that fits the region.
  const units = [...context.availableSpaceUnits]
    .sort((left, right) => unitMetricPreference(right, metricId) - unitMetricPreference(left, metricId) || left.id.localeCompare(right.id));
  const results: StrategyCandidate[] = [];
  for (const unit of units) {
    for (const cell of cells) {
      if (targetSet.size > 0 && metricId !== "target-open-cell-ratio" && !targetSet.has(cellKey(cell.row, cell.col))) continue;
      if (targetSet.size > 0 && metricId === "target-open-cell-ratio" && targetSet.has(cellKey(cell.row, cell.col))) continue;
      const placement: PlacedSpaceUnit = { id: await placementId(seed, unit.id, cell.row, cell.col), spaceUnitId: unit.id, row: cell.row, col: cell.col, rotationDeg: 0 };
      if (!validAnchor(context, unit, placement)) continue;
      const operation = await withOperationId(seed, { kind: "add", placement });
      results.push({
        strategy: "add",
        operations: [operation],
        proposed: [{
          operation,
          reason: `新增${unit.name.zh}以改善当前主要目标。`,
          expectedImpact: "该调整会通过本地评分和空间分析重新计算。",
          risk: "新增单元会占用网格，并可能影响其他评价指标。",
          evidence: [{ kind: "heuristic", label: "候选位置", value: `${cell.row + 1}-${cell.col + 1}` }],
          assumptions: []
        }],
        stableKey: `add:${unit.id}:${cell.row}:${cell.col}`
      });
    }
  }
  return results;
}

async function moveCandidates(context: DecisionContext, intent: DecisionIntent, goalSet: GroundedGoalSet, seed: string, target?: TargetRegionSnapshot) {
  if (!goalSet.allowedOperations.includes("move")) return [];
  const explicitCode = intent.referencedDisplayCodes[0];
  const protectedCodes = new Set(goalSet.protectedDisplayCodes);
  const targetSet = targetKeys(target);
  const metricId = primaryMetric(goalSet);
  const placements = context.placements
    .filter((placement) => !placement.locked && (!placement.displayCode || !protectedCodes.has(placement.displayCode)))
    .filter((placement) => !explicitCode || placement.displayCode === explicitCode)
    .filter((placement) => metricId !== "target-open-cell-ratio" || targetSet.size === 0 || placement.footprint.some((cell) => targetSet.has(cellKey(cell.row, cell.col))))
    .sort((left, right) => (left.displayCode ?? left.id).localeCompare(right.displayCode ?? right.id));
  const cells = sortedLegalCells(context);
  const results: StrategyCandidate[] = [];
  // Destination-major, source-round-robin: the evaluation budget must reach
  // candidates for EVERY movable unit (e.g. landscape units sorted after
  // buildings), not exhaust itself on one unit's destination sweep.
  for (const cell of cells) {
    const key = cellKey(cell.row, cell.col);
    for (const source of placements) {
      const unit = context.availableSpaceUnits.find((candidate) => candidate.id === source.spaceUnitId);
      if (!unit) continue;
      if (cell.row === source.row && cell.col === source.col) continue;
      if (targetSet.size > 0 && metricId === "target-open-cell-ratio" && targetSet.has(key)) continue;
      // Region goals evaluate the region itself. For optimization goals every
      // unit may move anywhere: the improvement may come from moving a unit
      // out of the region, into it, or from relocating an obstructing unit
      // that stands OUTSIDE the region (e.g. a building blocking south-facing
      // sightlines from the north). Ranking by region proximity keeps the
      // evaluation budget on the plausible candidates. Explicit move commands
      // keep their hard destination anchor.
      if (targetSet.size > 0 && metricId !== "target-open-cell-ratio" && intent.mode === "move" && !targetSet.has(key)) continue;
      const before: PlacedSpaceUnit = { id: source.id, spaceUnitId: source.spaceUnitId, row: source.row, col: source.col, rotationDeg: source.rotationDeg, locked: source.locked, instanceNumber: source.instanceNumber };
      const after = { ...before, row: cell.row, col: cell.col };
      if (!validAnchor(context, unit, after, source.id)) continue;
      const operation = await withOperationId(seed, { kind: "move", before, after });
      results.push({
        strategy: "move",
        operations: [operation],
        proposed: [{
          operation,
          reason: `移动 ${displayCode(context, source)} 以改善当前主要目标。`,
          expectedImpact: "位置关系和相关评分、分析会被重新计算。",
          risk: "移动可能改变周边通行、日照、风和可见性。",
          evidence: [{ kind: "heuristic", label: "候选位置", value: `${cell.row + 1}-${cell.col + 1}` }],
          assumptions: []
        }],
        stableKey: `move:${source.id}:${cell.row}:${cell.col}`
      });
    }
  }
  return results;
}

async function rotateCandidates(context: DecisionContext, intent: DecisionIntent, goalSet: GroundedGoalSet, seed: string, target?: TargetRegionSnapshot) {
  if (!goalSet.allowedOperations.includes("rotate")) return [];
  const explicitCode = intent.referencedDisplayCodes[0];
  const protectedCodes = new Set(goalSet.protectedDisplayCodes);
  const targetSet = targetKeys(target);
  const results: StrategyCandidate[] = [];
  for (const source of context.placements
    .filter((placement) => !placement.locked && (!placement.displayCode || !protectedCodes.has(placement.displayCode)))
    .filter((placement) => !explicitCode || placement.displayCode === explicitCode)
    // Region-scoped goals rotate units anchored in the region or standing
    // close to it (an orientation change of a nearby blocker can matter for
    // visibility/sunlight); distant unrelated units stay excluded.
    .filter((placement) => targetSet.size === 0
      || placement.footprint.some((cell) => targetSet.has(cellKey(cell.row, cell.col)))
      || regionDistance(placement.footprint, targetSet) <= 9)
    .sort((left, right) => (left.displayCode ?? left.id).localeCompare(right.displayCode ?? right.id))) {
    const unit = context.availableSpaceUnits.find((candidate) => candidate.id === source.spaceUnitId);
    if (!unit?.rotatable) continue;
    const before: PlacedSpaceUnit = { id: source.id, spaceUnitId: source.spaceUnitId, row: source.row, col: source.col, rotationDeg: source.rotationDeg, locked: source.locked, instanceNumber: source.instanceNumber };
    const after = rotatePlacementAroundCenter(getRectFootprintCells(unit.footprint), unit.footprint, before, (before.rotationDeg + 90) % 360);
    if (!validAnchor(context, unit, after, source.id)) continue;
    const operation = await withOperationId(seed, { kind: "rotate", before, after });
    results.push({
      strategy: "rotate",
      operations: [operation],
      proposed: [{
        operation,
        reason: `旋转 ${displayCode(context, source)} 并比较新朝向的真实表现。`,
        expectedImpact: `朝向由 ${before.rotationDeg}° 调整为 ${after.rotationDeg}°。`,
        risk: "朝向变化可能同时影响日照、风和可见性。",
        evidence: [{ kind: "constraint", label: "目标单元", value: displayCode(context, source) }],
        assumptions: []
      }],
      stableKey: `rotate:${source.id}:${after.rotationDeg}`
    });
  }
  return results;
}

async function removeCandidates(context: DecisionContext, intent: DecisionIntent, goalSet: GroundedGoalSet, seed: string) {
  if (intent.mode !== "remove" || !goalSet.allowedOperations.includes("remove")) return [];
  const target = context.placements.find((placement) => placement.displayCode === intent.referencedDisplayCodes[0]);
  if (!target || target.locked || (target.displayCode && goalSet.protectedDisplayCodes.includes(target.displayCode))) return [];
  const placement: PlacedSpaceUnit = { id: target.id, spaceUnitId: target.spaceUnitId, row: target.row, col: target.col, rotationDeg: target.rotationDeg, locked: target.locked, instanceNumber: target.instanceNumber };
  const operation = await withOperationId(seed, { kind: "remove", placement });
  return [{
    strategy: "remove" as const,
    operations: [operation],
    proposed: [{
      operation,
      reason: `按你的明确要求移除 ${displayCode(context, target)}。`,
      expectedImpact: "该对象会在你采用方案后从当前布局移除。",
      risk: "删除是破坏性操作，但仍可通过布局撤销恢复。",
      evidence: [{ kind: "constraint", label: "目标单元", value: displayCode(context, target) }],
      assumptions: []
    }],
    stableKey: `remove:${target.id}`
  }] satisfies StrategyCandidate[];
}

function normalizedDelta(entry: DecisionMetricCatalogEntry | undefined, delta: number | null) {
  if (delta === null || !Number.isFinite(delta)) return Number.NEGATIVE_INFINITY;
  const span = entry?.domain ? Math.abs(entry.domain[1] - entry.domain[0]) : entry?.valueBasis === "score" ? 100 : Math.max(1, Math.abs(entry?.target ?? 1));
  return delta / Math.max(EPSILON, span);
}

export function evaluateGoalSatisfaction(goalSet: GroundedGoalSet, context: DecisionContext, evaluation: PlanEvaluation) {
  const goals = [...goalSet.primaryGoals, ...goalSet.secondaryGoals];
  return goals.map((goal) => {
    const entry = metricCatalogEntry(context.metricCatalog, goal.metricId);
    const observation = evaluation.metricObservations?.[goal.metricId];
    const scoreDelta = evaluation.scoreDeltas?.[goal.metricId] ?? null;
    const useObservation = goal.valueBasis !== "score" && observation?.valueBasis === goal.valueBasis;
    const before = useObservation ? observation?.before ?? null : goal.valueBasis === "score" ? entry?.current.score ?? null : goal.valueBasis === "raw" ? entry?.current.rawValue ?? null : entry?.current.analysisValue ?? null;
    const legacyMetricDelta = goal.scope === "region"
      ? evaluation.targetDeltas?.[goal.metricId] ?? evaluation.globalDeltas?.[goal.metricId]
      : evaluation.globalDeltas?.[goal.metricId];
    // Region-scoped goals must observe the region. targetDeltas are keyed by
    // analysis layer ids; the visibility layer serves visual-permeability.
    const regionLayerDelta = goal.scope === "region"
      ? evaluation.targetDeltas?.[goal.metricId]
        ?? evaluation.targetDeltas?.[goal.metricId === "visual-permeability" ? "visibility" : goal.metricId]
        ?? null
      : null;
    const delta = useObservation
      ? observation?.delta ?? null
      : regionLayerDelta !== null && regionLayerDelta !== undefined
        ? regionLayerDelta
        : goal.valueBasis === "score"
          ? scoreDelta
          : legacyMetricDelta ?? scoreDelta;
    const after = useObservation ? observation?.after ?? null : before !== null && delta !== null ? before + delta : null;
    const signed = goal.direction === "decrease" ? (delta === null ? null : -delta) : delta;
    const tolerance = goal.tolerance ?? (goal.valueBasis === "score" ? 3 : 0);
    const satisfied = goal.direction === "preserve"
      ? delta !== null && delta >= -tolerance
      : goal.direction === "assess"
        ? true
        : signed !== null && signed > EPSILON;
    const normalized = normalizedDelta(entry, signed);
    return {
      goalId: goal.goalId,
      metricId: goal.metricId,
      label: entry?.businessName.zh ?? goal.metricId,
      valueBasis: goal.valueBasis,
      scope: goal.scope,
      priority: goal.priority,
      support: goalSet.planningCoverage.find((item) => item.goalId === goal.goalId)?.support ?? "evaluation-only",
      unit: observation?.unit ?? entry?.unit ?? "",
      before,
      after,
      delta,
      normalizedDelta: Number.isFinite(normalized) ? normalized : -1,
      satisfied,
      tradeoff: delta !== null && !satisfied
    } satisfies GoalSatisfaction;
  });
}

export function evaluateGoalSatisfactionPolicy(
  goalSet: Pick<GroundedGoalSet, "primaryGoals" | "planningCoverage" | "maxOverallScoreDecrease">,
  satisfaction: GoalSatisfaction[],
  overallScoreDelta: number | null | undefined
) {
  const planningIds = new Set(goalSet.planningCoverage.filter((item) => item.support === "drives-planning").map((item) => item.goalId));
  const primaryById = new Map(goalSet.primaryGoals.filter((goal) => planningIds.has(goal.goalId)).map((goal) => [goal.goalId, goal]));
  const primary = satisfaction.filter((goal) => primaryById.has(goal.goalId));
  const violatesTolerance = primary.some((result) => {
    const goal = primaryById.get(result.goalId);
    if (!goal || result.delta === null || goal.direction === "assess") return false;
    const tolerance = goal.tolerance ?? 0;
    if (goal.direction === "preserve") return result.delta < -tolerance;
    const signed = goal.direction === "decrease" ? -result.delta : result.delta;
    return signed < -tolerance;
  });
  const primaryUtility = primary.reduce((sum, goal) => sum + goal.normalizedDelta, 0);
  const safetySatisfied = (overallScoreDelta ?? 0) >= -(goalSet.maxOverallScoreDecrease ?? 3);
  return {
    primaryUtility,
    safetySatisfied,
    violatesTolerance,
    hasTradeoff: primary.some((goal) => goal.tradeoff),
    recommendationEligible: (primary.length === 0 || primaryUtility > EPSILON) && !violatesTolerance && safetySatisfied
  };
}

function evaluatedPlan(candidate: StrategyCandidate, evaluation: PlanEvaluation, goalSet: GroundedGoalSet, context: DecisionContext): EvaluatedPlan {
  const satisfaction = evaluateGoalSatisfaction(goalSet, context, evaluation);
  const planningIds = new Set(goalSet.planningCoverage.filter((item) => item.support === "drives-planning").map((item) => item.goalId));
  const primaryIds = new Set(goalSet.primaryGoals.filter((goal) => planningIds.has(goal.goalId)).map((goal) => goal.goalId));
  const secondaryIds = new Set(goalSet.secondaryGoals.filter((goal) => planningIds.has(goal.goalId)).map((goal) => goal.goalId));
  const primary = satisfaction.filter((goal) => primaryIds.has(goal.goalId));
  const secondary = satisfaction.filter((goal) => secondaryIds.has(goal.goalId));
  const policy = evaluateGoalSatisfactionPolicy(goalSet, satisfaction, evaluation.scoreDeltas?.overall);
  return {
    ...candidate,
    evaluation,
    satisfaction,
    primarySatisfied: primary.length === 0 || primary.every((goal) => goal.satisfied),
    primaryScore: primary.reduce((sum, goal) => sum + goal.normalizedDelta, 0),
    secondarySatisfied: secondary.filter((goal) => goal.satisfied).length,
    secondaryScore: secondary.reduce((sum, goal) => sum + goal.normalizedDelta, 0),
    overallDelta: evaluation.scoreDeltas?.overall ?? 0,
    safetySatisfied: (evaluation.scoreDeltas?.overall ?? 0) >= -(goalSet.maxOverallScoreDecrease ?? 3),
    preferenceScore: candidate.operations.filter((operation) => goalSet.preferredOperations.includes(operation.kind as "add" | "move" | "rotate" | "remove")).length,
    recommendationEligible: policy.recommendationEligible,
    // The primary goal genuinely improves even when the overall score falls
    // beyond the safety margin; these plans form the tradeoff tier.
    primaryImproves: (primary.length === 0 || policy.primaryUtility > EPSILON) && !policy.violatesTolerance,
    hasTradeoff: policy.hasTradeoff
  };
}

function comparePlans(left: EvaluatedPlan, right: EvaluatedPlan) {
  return Number(right.safetySatisfied) - Number(left.safetySatisfied)
    || Number(right.primarySatisfied) - Number(left.primarySatisfied)
    || right.primaryScore - left.primaryScore
    || right.secondarySatisfied - left.secondarySatisfied
    || right.secondaryScore - left.secondaryScore
    || right.overallDelta - left.overallDelta
    || right.preferenceScore - left.preferenceScore
    || left.stableKey.localeCompare(right.stableKey);
}

// Tradeoff plans improve the primary goal most while hurting the overall
// score least; the disclosure text carries the actual cost.
function compareTradeoffPlans(left: EvaluatedPlan, right: EvaluatedPlan) {
  return right.primaryScore - left.primaryScore
    || right.overallDelta - left.overallDelta
    || right.secondaryScore - left.secondaryScore
    || left.stableKey.localeCompare(right.stableKey);
}

async function evaluate(request: DecisionRequestEnvelope, candidate: StrategyCandidate, target?: TargetRegionSnapshot): Promise<PlanEvaluation> {
  if (request.evaluatePlan) return request.evaluatePlan(candidate.operations, target);
  if (candidate.operations.length === 1 && request.evaluateCandidate) return request.evaluateCandidate(candidate.operations[0], target);
  return { valid: false, globalDeltas: {}, targetDeltas: {}, scoreDeltas: {}, metricObservations: {} };
}

function cloneOperationId(operation: LayoutOperation, suffix: string): LayoutOperation {
  return { ...operation, id: `${operation.id}-${suffix}` } as LayoutOperation;
}

function optionTitle(index: number) {
  return `方案 ${String.fromCharCode(65 + index)}`;
}

function interleaveStrategyCandidates(
  groups: Partial<Record<"add" | "move" | "rotate" | "remove", StrategyCandidate[]>>,
  goalSet: GroundedGoalSet,
  limit: number
) {
  const stableOrder = ["add", "move", "rotate", "remove"] as const;
  const preferred = goalSet.preferredOperations.filter((operation) => goalSet.allowedOperations.includes(operation));
  const order = [...new Set([...preferred, ...stableOrder.filter((operation) => goalSet.allowedOperations.includes(operation))])];
  const cursors = new Map(order.map((operation) => [operation, 0]));
  const result: StrategyCandidate[] = [];
  while (result.length < limit) {
    let added = false;
    for (const operation of order) {
      const index = cursors.get(operation) ?? 0;
      const candidate = groups[operation]?.[index];
      if (!candidate) continue;
      result.push(candidate);
      cursors.set(operation, index + 1);
      added = true;
      if (result.length >= limit) break;
    }
    if (!added) break;
  }
  return result;
}

function semanticAlternativeKey(plan: EvaluatedPlan) {
  if (plan.operations.length !== 1) return undefined;
  const operation = plan.operations[0];
  if (!operation || (operation.kind !== "move" && operation.kind !== "rotate")) return undefined;
  return `${operation.kind}:${operation.before.id}`;
}

/**
 * Distinctness key for the evaluation early-exit. move/rotate keep their
 * alternative key; add/remove plans (which never had one) get a destination
 * key so add-only requests can stop early instead of exhausting the whole
 * evaluation budget.
 */
function evaluationDistinctKey(plan: EvaluatedPlan) {
  const alternative = semanticAlternativeKey(plan);
  if (alternative) return alternative;
  return plan.operations.map((operation) => {
    if (operation.kind === "add") return `add:${operation.placement.spaceUnitId}:${operation.placement.row}:${operation.placement.col}`;
    if (operation.kind === "remove") return `remove:${operation.placement.id}`;
    return operation.kind;
  }).join("+");
}

const FULL_SEARCH_POOL_LIMIT = 480;
const EVALUATION_COUNT_BUDGET = 24;
const EARLY_EXIT_MIN_EVALUATIONS = 12;
const PLANNING_EVALUATION_BUDGET_MS = 12_000;
// When nothing improving has been found yet, keep searching a while longer
// before reporting "no legal candidates": a slow machine may otherwise burn
// the whole soft budget on the first few ranked candidates.
const HARD_PLANNING_EVALUATION_BUDGET_MS = 22_000;

function preRankSearchCandidates(
  candidates: StrategyCandidate[],
  context: DecisionContext,
  goalSet: GroundedGoalSet,
  intent: DecisionIntent,
  target?: TargetRegionSnapshot,
  weakRegion?: WeakRegionBias
): StrategyCandidate[] {
  const metricId = primaryMetric(goalSet);
  const regionSet = targetKeys(target);
  // When the user did not name a region, a data-driven weak band re-orders the
  // evaluation budget only; explicit region requests keep their hard anchor.
  const weakSet = regionSet.size === 0
    ? new Set((weakRegion?.snapshot.cells ?? []).map((cell) => cellKey(cell.row, cell.col)))
    : new Set<string>();
  const regionCells = [...regionSet].map((keyValue) => {
    const [row, col] = keyValue.split(":").map(Number);
    return { row, col };
  });
  const distanceToRegion = (cells: Array<{ row: number; col: number }>) => {
    if (regionCells.length === 0) return Number.POSITIVE_INFINITY;
    let minimum = Number.POSITIVE_INFINITY;
    for (const cell of cells) {
      for (const regionCell of regionCells) {
        const distance = Math.abs(cell.row - regionCell.row) + Math.abs(cell.col - regionCell.col);
        if (distance < minimum) minimum = distance;
      }
    }
    return minimum;
  };
  const proximityBonus = (distance: number) => distance <= 0 ? 8 : distance <= 2 ? 7 : distance <= 5 ? 6 : distance <= 9 ? 5 : 4;
  const rank = (candidate: StrategyCandidate) => {
    let score = 0;
    for (const operation of candidate.operations) {
      if (operation.kind === "add") {
        if (regionSet.has(cellKey(operation.placement.row, operation.placement.col))) score += 8;
        else if (weakSet.has(cellKey(operation.placement.row, operation.placement.col))) score += 5;
        const unit = context.availableSpaceUnits.find((item) => item.id === operation.placement.spaceUnitId);
        if (unit) score += unitMetricPreference(unit, metricId) * 2;
      } else if (operation.kind === "move") {
        const sourcePlacement = context.placements.find((item) => item.id === operation.before.id);
        const destinationCell = { row: operation.after.row, col: operation.after.col };
        if (regionSet.size > 0 && intent.mode === "move") {
          if (regionSet.has(cellKey(operation.after.row, operation.after.col))) score += 8;
        } else if (regionSet.size > 0) {
          // Optimize goals: rank by the smaller of the source's and the
          // destination's distance to the region, so obstructing units just
          // outside the region are evaluated before distant ones.
          const sourceDistance = sourcePlacement ? distanceToRegion(sourcePlacement.footprint) : Number.POSITIVE_INFINITY;
          const destinationDistance = regionSet.has(cellKey(operation.after.row, operation.after.col)) ? 0 : distanceToRegion([destinationCell]);
          score += proximityBonus(Math.min(sourceDistance, destinationDistance));
        } else if (weakSet.has(cellKey(operation.after.row, operation.after.col))) {
          score += 5;
        }
        const unit = context.availableSpaceUnits.find((item) => item.id === operation.before.spaceUnitId);
        if (unit) score += unitMetricPreference(unit, metricId) * 2;
      } else if (operation.kind === "rotate") {
        const unit = context.availableSpaceUnits.find((item) => item.id === operation.before.spaceUnitId);
        if (unit) score += unitMetricPreference(unit, metricId) * 2;
        const sourcePlacement = context.placements.find((item) => item.id === operation.before.id);
        if (regionSet.size > 0 && sourcePlacement) {
          const distance = distanceToRegion(sourcePlacement.footprint);
          if (distance <= 0) score += 6;
          else if (distance <= 9) score += 3;
        } else if (regionSet.size === 0 && sourcePlacement?.footprint.some((cell) => weakSet.has(cellKey(cell.row, cell.col)))) {
          score += 3;
        }
      }
    }
    return score;
  };
  // Tie-break by the interleaved pool index (not stableKey): the interleave
  // already alternates strategies, so equal-rank adds and moves share the
  // evaluation budget instead of all adds (alphabetically first) starving the
  // moves that actually improve the region.
  const indexed = candidates.map((candidate, index) => ({ candidate, index, score: rank(candidate) }));
  indexed.sort((left, right) => right.score - left.score || left.index - right.index);
  return indexed.map((item) => item.candidate);
}

const MIN_OPTION_SEPARATION = 3;

function operationDestinations(plan: EvaluatedPlan) {
  return plan.operations.flatMap((operation) => {
    if (operation.kind === "add") return [{ row: operation.placement.row, col: operation.placement.col }];
    if (operation.kind === "move") return [{ row: operation.after.row, col: operation.after.col }];
    if (operation.kind === "rotate") return [{ row: operation.before.row, col: operation.before.col }];
    return [];
  });
}

function separatedFromSelected(plan: EvaluatedPlan, selected: EvaluatedPlan[], separation: number) {
  const destinations = operationDestinations(plan);
  if (destinations.length === 0) return true;
  const selectedDestinations = selected.flatMap(operationDestinations);
  if (selectedDestinations.length === 0) return true;
  return destinations.every((destination) => selectedDestinations.every((selectedCell) =>
    Math.abs(destination.row - selectedCell.row) + Math.abs(destination.col - selectedCell.col) >= separation));
}

function planCostText(plan: EvaluatedPlan, context: DecisionContext) {
  const goalIds = new Set(plan.satisfaction.map((item) => item.metricId));
  const drops = Object.entries(plan.evaluation.scoreDeltas ?? {})
    .filter(([metricId, delta]) => metricId !== "overall" && !goalIds.has(metricId) && typeof delta === "number" && delta < -EPSILON)
    .sort((left, right) => (left[1] as number) - (right[1] as number))
    .slice(0, 2)
    .map(([metricId, delta]) => `${metricCatalogEntry(context.metricCatalog, metricId)?.businessName.zh ?? metricId} ${Number((delta as number).toFixed(1))} 分`);
  const overall = Number(plan.overallDelta.toFixed(1));
  return `满足当前主要目标，但需要付出代价：综合评分预计 ${overall >= 0 ? "+" : ""}${overall} 分${drops.length > 0 ? `（${drops.join("、")}）` : ""}。接受这些代价即可采纳，不接受可不采纳。`;
}

function materializeOptions(
  plans: EvaluatedPlan[],
  evaluationRevisionId: string,
  evaluationContextFingerprint: string,
  context: DecisionContext,
  tradeoff = false
) {
  // Prefer genuinely distinct alternatives first so three options do not all
  // rotate the same unit; repetition remains possible when nothing else
  // satisfies the request.
  const selected: EvaluatedPlan[] = [];
  const usedKeys = new Set<string>();
  // Spread later options spatially so three options do not cluster in one
  // corner of a named region; the recommended option stays the top-ranked
  // plan. The separation threshold relaxes until three options exist, and
  // repetition remains possible only when nothing else satisfies the request.
  let separation = MIN_OPTION_SEPARATION;
  while (selected.length < 3 && separation > 0) {
    for (const plan of plans) {
      if (selected.length >= 3) break;
      if (selected.includes(plan)) continue;
      const key = semanticAlternativeKey(plan);
      if (key && usedKeys.has(key)) continue;
      if (selected.length > 0 && !separatedFromSelected(plan, selected, separation)) continue;
      selected.push(plan);
      if (key) usedKeys.add(key);
    }
    separation -= 1;
  }
  for (const plan of plans) {
    if (selected.length >= 3) break;
    if (!selected.includes(plan)) selected.push(plan);
  }
  const operations: ProposedOperation[] = [];
  const alternativeCounts = new Map<string, number>();
  selected.forEach((plan) => {
    const key = semanticAlternativeKey(plan);
    if (key) alternativeCounts.set(key, (alternativeCounts.get(key) ?? 0) + 1);
  });
  const options: CandidateOption[] = selected.map((plan, index) => {
    const suffix = `option-${index + 1}`;
    const cloned = plan.proposed.map((proposed) => {
      const operation = cloneOperationId(proposed.operation, suffix);
      operations.push({ ...proposed, operation });
      return operation;
    });
    const alternativeKey = semanticAlternativeKey(plan);
    return {
      optionId: suffix,
      ...(alternativeKey && (alternativeCounts.get(alternativeKey) ?? 0) > 1 ? { alternativeGroupId: `alternative-${alternativeKey}` } : {}),
      title: optionTitle(index),
      operationIds: cloned.map((operation) => operation.id),
      rank: index + 1,
      recommended: index === 0,
      evaluationRevisionId,
      evaluationContextFingerprint,
      goalSatisfaction: plan.satisfaction,
      overallScoreDelta: plan.evaluation.scoreDeltas?.overall ?? null,
      summary: tradeoff
        ? planCostText(plan, context)
        : plan.primarySatisfied ? "满足当前主要目标。" : "在当前约束下最接近主要目标。"
    };
  });
  return { operations, options };
}

export type GroundedPlanningPreparation = {
  goalSet: GroundedGoalSet;
  feasibility: DecisionFeasibility;
  targetResolution: IntentTargetResolution;
};

export class DecisionPlanningStageError extends Error {
  constructor(readonly stage: "grounding" | "feasibility" | "planning", options?: { cause?: unknown }) {
    super(`DECISION_${stage.toUpperCase()}_FAILED`, options);
    this.name = "DecisionPlanningStageError";
  }
}

export async function prepareGroundedDecisionPlanning(input: {
  context: DecisionContext;
  intent: DecisionIntent;
  sourceRequirement: string;
}): Promise<GroundedPlanningPreparation> {
  let goalSet: GroundedGoalSet;
  try {
    goalSet = await groundDecisionIntent(input);
  } catch (error) {
    throw new DecisionPlanningStageError("grounding", { cause: error });
  }
  let feasibility: DecisionFeasibility;
  try {
    feasibility = analyzeDecisionFeasibility(input.context, goalSet);
  } catch (error) {
    throw new DecisionPlanningStageError("feasibility", { cause: error });
  }
  const targetResolution = refineCentralIntersection(resolveDecisionIntentTarget(input.context, input.intent), input.context, input.sourceRequirement);
  return {
    goalSet,
    feasibility,
    targetResolution
  };
}

/**
 * "正南方中间区域" means the middle columns of the south band, not the whole
 * south strip. When the request mentions 中央/中间/中部 and the resolved
 * target is a pure direction band, intersect it with the central columns so
 * the evaluated region matches what the user described.
 */
function refineCentralIntersection(resolution: IntentTargetResolution, context: DecisionContext, sourceRequirement: string): IntentTargetResolution {
  const region = resolution.region;
  if (!region || region.targetType !== "direction" || !/(中央|中间|中部|中心)/.test(sourceRequirement)) return resolution;
  const surfaces = context.grid.surfaces.filter((cell) => cell.surface !== "outside");
  if (surfaces.length === 0) return resolution;
  const minCol = Math.min(...surfaces.map((cell) => cell.col));
  const maxCol = Math.max(...surfaces.map((cell) => cell.col));
  const colSpan = maxCol - minCol + 1;
  const centralColumns = new Set(surfaces.filter((cell) => {
    const colCentre = (cell.col - minCol + 0.5) / colSpan;
    return colCentre >= 1 / 3 && colCentre < 2 / 3;
  }).map((cell) => cellKey(cell.row, cell.col)));
  const refined = region.cells.filter((cell) => centralColumns.has(cellKey(cell.row, cell.col)));
  if (refined.length === 0 || refined.length === region.cells.length) return resolution;
  const snapshot: TargetRegionSnapshot = { ...region, label: `${region.label}中部`, cells: refined };
  return { cells: refined, region: snapshot, aggregate: buildIntentTargetAggregate(context, snapshot) };
}

export async function generateGroundedDecisionProposal(input: {
  request: DecisionRequestEnvelope;
  intent: DecisionIntent;
  sourceRequirement: string;
  preparation?: GroundedPlanningPreparation;
}): Promise<DecisionProposal> {
  const { request, intent, sourceRequirement } = input;
  const context = request.input.context;
  const preparation = input.preparation ?? await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement });
  const { goalSet, feasibility, targetResolution } = preparation;
  const layoutFingerprint = await fingerprintLayout(context);
  const contextFingerprint = await fingerprintDecisionContext(context);
  const unresolvedConstraints = [...feasibility.issues];
  const issues: DecisionProposal["issues"] = feasibility.issues.map((message, index) => ({ issueId: `feasibility-${index + 1}`, kind: "infeasible", message }));
  if (targetResolution.clarification) {
    unresolvedConstraints.push(targetResolution.clarification);
    issues.push({ issueId: `target-${targetResolution.issueKind ?? "clarification"}`, kind: targetResolution.issueKind ?? "clarification", message: targetResolution.clarification });
  }

  let materialized = { operations: [] as ProposedOperation[], options: [] as CandidateOption[] };
  let tradeoff = false;
  // Data-driven weak-region bias for requests that did not name a region and
  // are not explicit removals: it only re-orders the evaluation budget and is
  // reported transparently in the summary, never as a hard anchor.
  const planningMetricId = primaryMetric(goalSet);
  const planningGoal = [...goalSet.primaryGoals, ...goalSet.secondaryGoals].find((goal) => goal.metricId === planningMetricId);
  const weakRegion = !targetResolution.region && !targetResolution.clarification && intent.mode !== "remove" && planningMetricId && planningGoal
    ? selectWeakRegionForMetric(context, planningMetricId, planningGoal.direction, metricCatalogEntry(context.metricCatalog, planningMetricId)?.businessName.zh)
    : undefined;
  if (feasibility.feasible && !targetResolution.clarification) {
    const seed = canonicalSerialize({ intent, goalSetId: goalSet.goalSetId });
    const groups = {
      add: await addCandidates(context, goalSet, seed, targetResolution.region),
      move: await moveCandidates(context, intent, goalSet, seed, targetResolution.region),
      rotate: await rotateCandidates(context, intent, goalSet, seed, targetResolution.region),
      remove: await removeCandidates(context, intent, goalSet, seed)
    };
    // Full-canvas enumeration is cheap; the expensive step is evaluation, so
    // pre-rank the whole pool heuristically before spending the evaluation
    // budget and keep the best plan found when the budget is exhausted.
    const enumerated = interleaveStrategyCandidates(groups, {
      ...goalSet,
      allowedOperations: goalSet.allowedOperations.filter((operation) => feasibility.allowedStrategies.includes(operation))
    }, FULL_SEARCH_POOL_LIMIT);
    const preRanked = preRankSearchCandidates(enumerated, context, goalSet, intent, targetResolution.region, weakRegion);
    // The heuristic ranking cannot know which direction actually helps (for a
    // south-region visibility goal the improvement may come from relocating a
    // distant blocker, which ranks LOW). Evaluate the top candidates first,
    // then stride-sample the remaining pool uniformly so every rank band gets
    // a share of the budget.
    const topFirst = Math.min(3, preRanked.length);
    const remainder = preRanked.length - topFirst;
    const remainingBudget = Math.max(1, EVALUATION_COUNT_BUDGET - topFirst);
    const stride = Math.max(1, Math.ceil(remainder / remainingBudget));
    const evaluationOrder = [
      ...preRanked.slice(0, topFirst),
      ...Array.from({ length: Math.ceil(remainder / stride) }, (_, index) => preRanked[topFirst + index * stride]).filter(Boolean)
    ];
    const singles: EvaluatedPlan[] = [];
    const strategyEvaluationCounts = new Map<string, number>();
    const strategyPositiveCounts = new Map<string, number>();
    const deadline = performance.now() + PLANNING_EVALUATION_BUDGET_MS;
    const hardDeadline = performance.now() + HARD_PLANNING_EVALUATION_BUDGET_MS;
    const distinctEligibleKeys = new Set<string>();
    let evaluatedCount = 0;
    for (const candidate of evaluationOrder) {
      if (request.signal.aborted) throw new DOMException("Decision generation cancelled", "AbortError");
      const foundImproving = singles.some((plan) => plan.primaryImproves);
      if (evaluatedCount >= EVALUATION_COUNT_BUDGET
        || (performance.now() > deadline && foundImproving)
        || performance.now() > hardDeadline) break;
      const evaluation = await evaluate(request, candidate, targetResolution.region);
      evaluatedCount += 1;
      if (!evaluation.valid) continue;
      const plan = evaluatedPlan(candidate, evaluation, goalSet, context);
      singles.push(plan);
      strategyEvaluationCounts.set(plan.strategy, (strategyEvaluationCounts.get(plan.strategy) ?? 0) + 1);
      if (plan.primaryImproves) strategyPositiveCounts.set(plan.strategy, (strategyPositiveCounts.get(plan.strategy) ?? 0) + 1);
      if (plan.recommendationEligible) {
        const key = evaluationDistinctKey(plan);
        if (key) distinctEligibleKeys.add(key);
      }
      // Keep the common case fast: once a few genuinely distinct eligible
      // options exist the search stops; when they do not, the full pool keeps
      // being searched up to the budget so a real improvement is not missed.
      if (evaluatedCount >= EARLY_EXIT_MIN_EVALUATIONS && distinctEligibleKeys.size >= 3) break;
    }
    singles.sort(comparePlans);
    const acceptedSingles = singles.filter((plan) => plan.recommendationEligible);
    let ranked = acceptedSingles;
    if (acceptedSingles.length === 0 && performance.now() < hardDeadline) {
      const pairs: EvaluatedPlan[] = [];
      const pairSources = singles.slice(0, 8);
      for (let leftIndex = 0; leftIndex < pairSources.length && pairs.length < 4; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < pairSources.length && pairs.length < 4; rightIndex += 1) {
          if (performance.now() > hardDeadline) break;
          const left = pairSources[leftIndex];
          const right = pairSources[rightIndex];
          if (!left || !right || planConflicts(left, right)) continue;
          const combined: StrategyCandidate = {
            strategy: "combined",
            operations: [...left.operations, ...right.operations],
            proposed: [...left.proposed, ...right.proposed],
            stableKey: `combined:${left.stableKey}+${right.stableKey}`
          };
          const evaluation = await evaluate(request, combined, targetResolution.region);
          if (evaluation.valid) pairs.push(evaluatedPlan(combined, evaluation, goalSet, context));
        }
      }
      ranked = pairs.filter((plan) => plan.recommendationEligible).sort(comparePlans);
    }
    // Tradeoff tier: when no plan satisfies the goal inside the safety margin,
    // plans that genuinely improve the primary goal at a measurable overall
    // cost are offered transparently instead of a misleading "no legal
    // candidates" message. The user decides by accepting or not.
    if (ranked.length === 0) {
      const tradeoffSingles = singles.filter((plan) => !plan.recommendationEligible && plan.primaryImproves).sort(compareTradeoffPlans);
      ranked = tradeoffSingles;
      tradeoff = ranked.length > 0;
    }
    materialized = materializeOptions(ranked.sort(comparePlans), context.workingRevisionId, contextFingerprint, context, tradeoff);
    if (materialized.options.length === 0) {
      // Honest, diagnosable zero-option reporting: what was allowed, how many
      // candidates were actually evaluated per strategy, and whether any of
      // them genuinely improved the primary goal.
      const strategyNames: Record<string, string> = { add: "新增", move: "移动", rotate: "旋转", remove: "删除" };
      const evaluatedText = [...strategyEvaluationCounts.entries()]
        .map(([strategy, count]) => `${strategyNames[strategy] ?? strategy} ${count} 个`)
        .join("、");
      const positiveTotal = [...strategyPositiveCounts.values()].reduce((sum, count) => sum + count, 0);
      const positiveText = positiveTotal > 0
        ? `其中 ${positiveTotal} 个确实改善主要目标，但综合评分下降超过安全线，已作为权衡方案另行提供（若无显示，说明其评分下降过于严重）。`
        : "没有一个候选真实改善主要目标。";
      const message = `当前合法候选没有真实改善全部主要目标。允许的操作：${goalSet.allowedOperations.map((operation) => strategyNames[operation] ?? operation).join("、")}；本次实际评估了${evaluatedText || "0 个候选"}。${positiveText}`;
      unresolvedConstraints.push(message);
      issues.push({ issueId: "no-goal-satisfying-option", kind: "infeasible", message });
    }
  }

  const proposalBody = {
    projectId: context.projectId,
    designId: context.designId,
    baseRevisionId: context.workingRevisionId,
    baseLayoutFingerprint: layoutFingerprint,
    baseContextFingerprint: contextFingerprint,
    userRequirement: sourceRequirement,
    groundedGoalSet: goalSet,
    candidateOptions: materialized.options,
    operations: materialized.operations,
    unresolvedConstraints,
    issues
  };
  const proposalId = `decision-proposal-${(await sha256Fingerprint(proposalBody)).slice(0, 20)}`;
  const weakRegionReason = weakRegion?.reason;
  const weakRegionAggregate = weakRegion && !targetResolution.aggregate ? buildIntentTargetAggregate(context, weakRegion.snapshot) : undefined;
  const tradeoffOverallDrop = tradeoff && materialized.options.length > 0
    ? Math.min(...materialized.options.map((option) => option.overallScoreDelta ?? 0))
    : null;
  const proposal: DecisionProposal = {
    proposalId,
    projectId: context.projectId,
    designId: context.designId,
    baseRevisionId: context.workingRevisionId,
    baseLayoutFingerprint: layoutFingerprint,
    baseContextFingerprint: contextFingerprint,
    userRequirement: sourceRequirement,
    summary: materialized.options.length > 0
      ? tradeoff
        ? `已生成 ${materialized.options.length} 个需要权衡的方案：能改善主要目标，但会降低其他指标分数（综合评分最多预计下降 ${Number(Math.abs(tradeoffOverallDrop ?? 0).toFixed(1))} 分），接受代价可采纳，不接受可不采纳。${weakRegionReason ? ` ${weakRegionReason}` : ""}`
        : `已生成 ${materialized.options.length} 个可比较方案。${weakRegionReason ? ` ${weakRegionReason}` : ""}`
      : `当前目标尚未形成可执行方案。${weakRegionReason ? ` ${weakRegionReason}` : ""}`,
    rationale: materialized.options.length > 0
      ? tradeoff
        ? "方案按主要目标改善幅度与代价从低到高排列；采纳即表示接受所列代价。"
        : "方案按主要目标、次要目标、安全影响和稳定顺序排列。"
      : unresolvedConstraints[0] ?? "当前目标仅支持分析说明。",
    expectedImpacts: materialized.operations.map((operation) => operation.expectedImpact),
    warnings: [],
    assumptions: [...goalSet.assumptions],
    unresolvedConstraints,
    issues,
    operations: materialized.operations,
    groundedGoalSet: goalSet,
    candidateOptions: materialized.options,
    intentTargetAggregate: targetResolution.aggregate ?? weakRegionAggregate,
    schemaVersion: "1.3.0",
    requestBaseline: {
      contextFingerprint,
      layoutFingerprint,
      analysisSummary: context.analysisResults,
      targetRegion: targetResolution.region,
      selectedPlacementId: context.selectedPlacementId,
      selectedSpaceUnitId: context.selectedSpaceUnitId
    }
  };
  return parseDecisionProposal(proposal);
}
