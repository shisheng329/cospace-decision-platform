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
import { resolveDecisionIntentTarget, type IntentTargetResolution } from "./intent-target";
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

function displayCode(context: DecisionContext, placement: DecisionContext["placements"][number]) {
  return placement.displayCode ?? "目标单元";
}

async function addCandidates(context: DecisionContext, goalSet: GroundedGoalSet, seed: string, target?: TargetRegionSnapshot) {
  if (!goalSet.allowedOperations.includes("add") || context.placements.length >= context.constraints.maxPlacedUnits) return [];
  const metricId = primaryMetric(goalSet);
  const cells = sortedLegalCells(context);
  const targetSet = targetKeys(target);
  const units = [...context.availableSpaceUnits]
    .sort((left, right) => unitMetricPreference(right, metricId) - unitMetricPreference(left, metricId) || left.id.localeCompare(right.id))
    .slice(0, 6);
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
      if (results.length >= 12) return results;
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
  for (const source of placements) {
    const unit = context.availableSpaceUnits.find((candidate) => candidate.id === source.spaceUnitId);
    if (!unit) continue;
    for (const cell of cells) {
      const key = cellKey(cell.row, cell.col);
      if (cell.row === source.row && cell.col === source.col) continue;
      if (targetSet.size > 0 && metricId === "target-open-cell-ratio" && targetSet.has(key)) continue;
      if (targetSet.size > 0 && metricId !== "target-open-cell-ratio" && !targetSet.has(key)) continue;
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
      if (results.length >= 12) return results;
    }
  }
  return results;
}

async function rotateCandidates(context: DecisionContext, intent: DecisionIntent, goalSet: GroundedGoalSet, seed: string) {
  if (!goalSet.allowedOperations.includes("rotate")) return [];
  const explicitCode = intent.referencedDisplayCodes[0];
  const protectedCodes = new Set(goalSet.protectedDisplayCodes);
  const results: StrategyCandidate[] = [];
  for (const source of context.placements
    .filter((placement) => !placement.locked && (!placement.displayCode || !protectedCodes.has(placement.displayCode)))
    .filter((placement) => !explicitCode || placement.displayCode === explicitCode)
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
  return results.slice(0, 6);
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
    const delta = useObservation
      ? observation?.delta ?? null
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

function materializeOptions(plans: EvaluatedPlan[], evaluationRevisionId: string, evaluationContextFingerprint: string) {
  const operations: ProposedOperation[] = [];
  const alternativeCounts = new Map<string, number>();
  plans.slice(0, 3).forEach((plan) => {
    const key = semanticAlternativeKey(plan);
    if (key) alternativeCounts.set(key, (alternativeCounts.get(key) ?? 0) + 1);
  });
  const options: CandidateOption[] = plans.slice(0, 3).map((plan, index) => {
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
      summary: plan.primarySatisfied ? "满足当前主要目标。" : "在当前约束下最接近主要目标。"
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
  return {
    goalSet,
    feasibility,
    targetResolution: resolveDecisionIntentTarget(input.context, input.intent)
  };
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
  if (feasibility.feasible && !targetResolution.clarification) {
    const seed = canonicalSerialize({ intent, goalSetId: goalSet.goalSetId });
    const groups = {
      add: (await addCandidates(context, goalSet, seed, targetResolution.region)).slice(0, 6),
      move: (await moveCandidates(context, intent, goalSet, seed, targetResolution.region)).slice(0, 6),
      rotate: (await rotateCandidates(context, intent, goalSet, seed)).slice(0, 6),
      remove: await removeCandidates(context, intent, goalSet, seed)
    };
    const generated = interleaveStrategyCandidates(groups, {
      ...goalSet,
      allowedOperations: goalSet.allowedOperations.filter((operation) => feasibility.allowedStrategies.includes(operation))
    }, 8);
    const singles: EvaluatedPlan[] = [];
    for (const candidate of generated) {
      if (request.signal.aborted) throw new DOMException("Decision generation cancelled", "AbortError");
      const evaluation = await evaluate(request, candidate, targetResolution.region);
      if (evaluation.valid) singles.push(evaluatedPlan(candidate, evaluation, goalSet, context));
    }
    singles.sort(comparePlans);
    const acceptedSingles = singles.filter((plan) => plan.recommendationEligible);
    let ranked = acceptedSingles;
    if (acceptedSingles.length === 0) {
      const pairs: EvaluatedPlan[] = [];
      const pairSources = singles.slice(0, 6);
      for (let leftIndex = 0; leftIndex < pairSources.length && pairs.length < 4; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < pairSources.length && pairs.length < 4; rightIndex += 1) {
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
    materialized = materializeOptions(ranked.sort(comparePlans), context.workingRevisionId, contextFingerprint);
    if (materialized.options.length === 0) {
      const message = "当前合法候选没有真实改善全部主要目标。";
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
  const proposal: DecisionProposal = {
    proposalId,
    projectId: context.projectId,
    designId: context.designId,
    baseRevisionId: context.workingRevisionId,
    baseLayoutFingerprint: layoutFingerprint,
    baseContextFingerprint: contextFingerprint,
    userRequirement: sourceRequirement,
    summary: materialized.options.length > 0 ? `已生成 ${materialized.options.length} 个可比较方案。` : "当前目标尚未形成可执行方案。",
    rationale: materialized.options.length > 0 ? "方案按主要目标、次要目标、安全影响和稳定顺序排列。" : unresolvedConstraints[0] ?? "当前目标仅支持分析说明。",
    expectedImpacts: materialized.operations.map((operation) => operation.expectedImpact),
    warnings: [],
    assumptions: [...goalSet.assumptions],
    unresolvedConstraints,
    issues,
    operations: materialized.operations,
    groundedGoalSet: goalSet,
    candidateOptions: materialized.options,
    intentTargetAggregate: targetResolution.aggregate,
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
