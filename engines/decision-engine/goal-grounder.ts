import type { DecisionIntent } from "@/domain/decision-assistant";
import type {
  DecisionContext,
  DecisionMetricCatalogEntry,
  GroundedDecisionGoal,
  GroundedGoalSet
} from "@/domain/decision";
import { canonicalSerialize, sha256Fingerprint } from "./fingerprint";
import { findExplicitMetricAnchors, metricCatalogEntry } from "./metric-catalog";

const operationKinds = ["add", "move", "rotate", "remove"] as const;

export class DecisionGoalGroundingError extends Error {
  constructor(readonly issues: string[]) {
    super(issues[0] ?? "无法将当前需求绑定到 CoSpace 的决策指标。");
    this.name = "DecisionGoalGroundingError";
  }
}

function explicitRawDirection(source: string, aliases: string[]) {
  const matched = aliases.find((alias) => source.toLocaleLowerCase().includes(alias.toLocaleLowerCase()));
  if (!matched) return undefined;
  const position = source.toLocaleLowerCase().indexOf(matched.toLocaleLowerCase());
  const nearby = source.slice(Math.max(0, position - 8), position + matched.length + 8);
  if (/提高|增加|增大|提升|more|increase|raise/i.test(nearby)) return "increase" as const;
  if (/降低|减少|减小|less|decrease|reduce/i.test(nearby)) return "decrease" as const;
  return undefined;
}

function valueBasis(entry: DecisionMetricCatalogEntry, source: string, regionId?: string) {
  const rawDirection = explicitRawDirection(source, entry.aliases);
  const explicitlyNamesRawQuantity = /比例|比率|率\b|小时|时长|强度|风强|风速|ratio|rate|hours?|duration|strength|speed/i.test(source);
  const rawDirectionAllowed = entry.objectiveKind !== "score-optimize" && entry.objectiveKind !== "within-range"
    || explicitlyNamesRawQuantity;
  if (rawDirection && rawDirectionAllowed && entry.current.rawValue !== undefined) return { valueBasis: "raw" as const, direction: rawDirection };
  // Region-scoped goals must evaluate the region, and the only region-aware
  // path for indicator metrics is the raw analysis value; a global 0-100
  // score cannot tell whether the REGION improved.
  if (regionId && entry.metricKind === "indicator" && entry.current.rawValue !== undefined && entry.current.rawValue !== null) {
    return { valueBasis: "raw" as const, direction: rawDirection ?? "increase" as const };
  }
  if (entry.metricKind === "analysis") return { valueBasis: "analysis" as const, direction: "increase" as const };
  if (entry.metricKind === "geometry") return { valueBasis: "geometry" as const, direction: "increase" as const };
  return { valueBasis: "score" as const, direction: "increase" as const };
}

function actionableChildren(entry: DecisionMetricCatalogEntry, catalog: DecisionMetricCatalogEntry[]) {
  return entry.dependencies
    .map((metricId) => metricCatalogEntry(catalog, metricId))
    .filter((candidate): candidate is DecisionMetricCatalogEntry => Boolean(candidate && candidate.planningSupport === "actionable"))
    .sort((left, right) => (left.current.score ?? 101) - (right.current.score ?? 101) || left.metricId.localeCompare(right.metricId));
}

function groundedGoal(input: {
  entry: DecisionMetricCatalogEntry;
  source: string;
  priority: GroundedDecisionGoal["priority"];
  regionId?: string;
  fallbackDirection: GroundedDecisionGoal["direction"];
  goalId: string;
}): GroundedDecisionGoal {
  const basis = valueBasis(input.entry, input.source, input.regionId);
  const direction = input.fallbackDirection === "preserve" || input.fallbackDirection === "assess"
    ? input.fallbackDirection
    : basis.direction;
  const domainSpan = input.entry.domain ? Math.abs(input.entry.domain[1] - input.entry.domain[0]) : undefined;
  const preservationTolerance = basis.valueBasis === "score" ? 3 : domainSpan === undefined ? 0 : domainSpan * 0.03;
  return {
    goalId: input.goalId,
    metricId: input.entry.metricId,
    valueBasis: basis.valueBasis,
    objectiveKind: input.entry.objectiveKind,
    scope: input.regionId ? "region" : "global",
    regionId: input.regionId,
    direction,
    priority: input.priority,
    target: input.entry.target,
    tolerance: direction === "preserve" ? preservationTolerance : undefined,
    sourceMeaning: input.source
  };
}

export async function groundDecisionIntent(input: {
  intent: DecisionIntent;
  context: DecisionContext;
  sourceRequirement: string;
}): Promise<GroundedGoalSet> {
  const { intent, context, sourceRequirement } = input;
  const anchors = findExplicitMetricAnchors(sourceRequirement, context.metricCatalog);
  const intendedMetrics = new Set(intent.goals.map((goal) => goal.metricId));
  const omitted = anchors.filter((anchor) => !intendedMetrics.has(anchor.metricId));
  if (omitted.length > 0) {
    throw new DecisionGoalGroundingError(omitted.map((anchor) => `明确指标“${anchor.alias}”未被语义结果保留。`));
  }

  const goals: GroundedDecisionGoal[] = [];
  const assumptions: string[] = [];
  const planningCoverage: GroundedGoalSet["planningCoverage"] = [];
  for (const semanticGoal of intent.goals) {
    const entry = metricCatalogEntry(context.metricCatalog, semanticGoal.metricId);
    if (!entry) throw new DecisionGoalGroundingError([`未知指标：${semanticGoal.metricId}`]);
    const semanticKey = canonicalSerialize({ metricId: entry.metricId, direction: semanticGoal.direction, priority: semanticGoal.priority, regionId: semanticGoal.regionId ?? null });
    const goalId = `goal-${(await sha256Fingerprint(semanticKey)).slice(0, 20)}`;
    const coverageBase = { goalId, sourceMeaning: sourceRequirement, metricId: entry.metricId, label: entry.businessName.zh, priority: semanticGoal.priority, scope: semanticGoal.regionId ? "region" as const : "global" as const, regionId: semanticGoal.regionId };
    if (entry.planningSupport === "analyze-only") {
      const reason = `${entry.businessName.zh}当前仅支持分析说明。`;
      planningCoverage.push({ ...coverageBase, support: "evaluation-only", reason });
      goals.push(groundedGoal({ entry, source: sourceRequirement, priority: semanticGoal.priority, regionId: semanticGoal.regionId, fallbackDirection: "assess", goalId }));
      assumptions.push(reason);
      continue;
    }
    if (entry.planningSupport === "composite") {
      const children = actionableChildren(entry, context.metricCatalog);
      if (children.length === 0) {
        const reason = `${entry.businessName.zh}无法可靠分解为当前可规划指标。`;
        planningCoverage.push({ ...coverageBase, support: "evaluation-only", reason });
        goals.push(groundedGoal({ entry, source: sourceRequirement, priority: semanticGoal.priority, regionId: semanticGoal.regionId, fallbackDirection: "assess", goalId }));
        assumptions.push(reason);
        continue;
      }
      planningCoverage.push({ ...coverageBase, support: "drives-planning" });
      const primaryChild = children[0];
      goals.push(groundedGoal({
        entry: primaryChild,
        source: sourceRequirement,
        priority: semanticGoal.priority,
        regionId: semanticGoal.regionId,
        fallbackDirection: semanticGoal.direction,
        goalId
      }));
      for (const child of children.slice(1, 3)) {
        goals.push(groundedGoal({
          entry: child,
          source: sourceRequirement,
          priority: "secondary",
          regionId: semanticGoal.regionId,
          fallbackDirection: "preserve",
          goalId: `goal-${(await sha256Fingerprint(canonicalSerialize({ parent: goalId, metricId: child.metricId }))).slice(0, 20)}`
        }));
      }
      assumptions.push(`${entry.businessName.zh}按当前最弱且可规划的子指标分解。`);
      continue;
    }
    planningCoverage.push({ ...coverageBase, support: "drives-planning" });
    goals.push(groundedGoal({
      entry,
      source: sourceRequirement,
      priority: semanticGoal.priority,
      regionId: semanticGoal.regionId,
      fallbackDirection: semanticGoal.direction,
      goalId
    }));
  }

  const forbidden = [...new Set(intent.forbiddenOperations)];
  const explicitlyRequestedOperation = operationKinds.find((operation) => operation === intent.mode);
  const allowedOperations = operationKinds.filter((operation) => context.allowedOperations.includes(operation)
    && !forbidden.includes(operation)
    && (!explicitlyRequestedOperation || operation === explicitlyRequestedOperation));
  const draft = {
    primaryGoals: goals.filter((goal) => goal.priority === "primary"),
    secondaryGoals: goals.filter((goal) => goal.priority === "secondary"),
    hardConstraints: [
      ...intent.protectedDisplayCodes.map((code) => `protect:${code}`),
      ...forbidden.map((operation) => `forbid:${operation}`)
    ],
    softConstraints: intent.maxOverallScoreDecrease === undefined ? [] : [`overall-score-decrease<=${intent.maxOverallScoreDecrease}`],
    maxOverallScoreDecrease: intent.maxOverallScoreDecrease,
    protectedDisplayCodes: [...new Set(intent.protectedDisplayCodes)].sort(),
    allowedOperations,
    preferredOperations: [...new Set(intent.preferredOperations)].filter((operation) => allowedOperations.includes(operation)),
    forbiddenOperations: forbidden,
    assumptions,
    planningCoverage,
    coverageCompleteness: "complete" as const,
    sourceRequirement,
    metricCatalogRevision: context.metricCatalogRevision
  };
  const identityDraft = {
    ...draft,
    primaryGoals: draft.primaryGoals.map(({ sourceMeaning: _sourceMeaning, ...goal }) => goal),
    secondaryGoals: draft.secondaryGoals.map(({ sourceMeaning: _sourceMeaning, ...goal }) => goal),
    planningCoverage: draft.planningCoverage.map(({ sourceMeaning: _sourceMeaning, ...coverage }) => coverage),
    sourceRequirement: undefined
  };
  const goalSetId = `grounded-${(await sha256Fingerprint(canonicalSerialize(identityDraft))).slice(0, 20)}`;
  return { goalSetId, ...draft };
}

export type DecisionFeasibility = {
  feasible: boolean;
  allowedStrategies: Array<"add" | "move" | "rotate" | "remove">;
  issues: string[];
  alternatives: string[];
};

export function analyzeDecisionFeasibility(context: DecisionContext, goalSet: GroundedGoalSet): DecisionFeasibility {
  const planningIds = new Set(goalSet.planningCoverage.filter((coverage) => coverage.support === "drives-planning").map((coverage) => coverage.goalId));
  const planningPrimary = goalSet.primaryGoals.filter((goal) => planningIds.has(goal.goalId));
  const planningSecondary = goalSet.secondaryGoals.filter((goal) => planningIds.has(goal.goalId));
  const planningGoals = planningPrimary.length > 0 ? planningPrimary : planningSecondary;
  const perGoal = planningGoals.map((goal) => {
    const entry = metricCatalogEntry(context.metricCatalog, goal.metricId);
    return goalSet.allowedOperations.filter((operation) => entry?.operationSensitivity[operation] && entry.operationSensitivity[operation] !== "none");
  });
  const allowedStrategies = goalSet.allowedOperations.filter((operation) => perGoal.length === 0 || perGoal.every((operations) => operations.includes(operation)));
  const issues: string[] = [];
  const alternatives: string[] = [];
  const actionableCoverage = goalSet.planningCoverage.filter((item) => item.support === "drives-planning");
  const uncoveredPrimary = goalSet.planningCoverage.filter((item) => item.priority === "primary" && item.support !== "drives-planning");
  const explicitOperationWithoutMetricGoal = goalSet.planningCoverage.length === 0 && goalSet.allowedOperations.length === 1;
  if (actionableCoverage.length === 0 && !explicitOperationWithoutMetricGoal) {
    allowedStrategies.splice(0, allowedStrategies.length);
    issues.push("当前主要目标只能分析，尚不能形成可靠的布局操作。");
  } else if (uncoveredPrimary.length > 0) {
    issues.push("部分主要目标当前只能作为分析或评价参考，不会被静默替换为其他优化目标。");
  }
  if (planningGoals.length > 0 && allowedStrategies.length === 0 && actionableCoverage.length > 0) {
    const labels = planningGoals.map((goal) => metricCatalogEntry(context.metricCatalog, goal.metricId)?.businessName.zh ?? goal.metricId).join("、");
    issues.push(`当前允许的操作无法真实改变主要目标：${labels}。`);
    alternatives.push("允许该指标敏感的操作，或将目标改为可由当前操作影响的区域指标。 ");
  }
  if (allowedStrategies.includes("add") && context.placements.length >= context.constraints.maxPlacedUnits) {
    const filtered = allowedStrategies.filter((operation) => operation !== "add");
    allowedStrategies.splice(0, allowedStrategies.length, ...filtered);
    issues.push("当前方案已达到最大放置数量，不能继续新增。 ");
  }
  return { feasible: allowedStrategies.length > 0 && (actionableCoverage.length > 0 || explicitOperationWithoutMetricGoal), allowedStrategies, issues, alternatives };
}
