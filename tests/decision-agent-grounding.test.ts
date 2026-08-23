import { describe, expect, it } from "vitest";
import type { DecisionIntent } from "@/domain/decision-assistant";
import type { DecisionContext, DecisionMetricCatalogEntry, DecisionRequestEnvelope, GoalSatisfaction, GroundedGoalSet } from "@/domain/decision";
import { DeterministicDecisionPlanner } from "@/engines/decision-engine/local-provider";
import { analyzeDecisionFeasibility, groundDecisionIntent } from "@/engines/decision-engine/goal-grounder";
import { findExplicitMetricAnchors } from "@/engines/decision-engine/metric-catalog";
import { evaluateGoalSatisfactionPolicy } from "@/engines/decision-engine/generalized-planner";
import { decisionContextFixture, decisionMetricCatalogFixture } from "./fixtures/decision-context";

function metric(input: Partial<DecisionMetricCatalogEntry> & Pick<DecisionMetricCatalogEntry, "metricId" | "businessName">): DecisionMetricCatalogEntry {
  return {
    aliases: [input.businessName.zh],
    metricKind: "indicator",
    valueBasis: "raw",
    objectiveKind: "toward-target",
    unit: "ratio",
    dependencies: [],
    planningSupport: "actionable",
    operationSensitivity: { add: "direct", remove: "direct", move: "none", rotate: "none" },
    current: { score: 50, rawValue: 0.25 },
    ...input
  };
}

function intent(goal: DecisionIntent["goals"][number], overrides: Partial<DecisionIntent> = {}): DecisionIntent {
  return {
    mode: "optimize",
    goals: [goal],
    regionIds: [],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: ["remove"],
    preferredOperations: [],
    maxOverallScoreDecrease: 3,
    spaceUnitReferences: [],
    ...overrides
  };
}

const publicSpaceMetric = metric({
  metricId: "public-open-space-ratio",
  businessName: { zh: "公共开放空间比例", en: "Public open space ratio" },
  aliases: ["公共开放空间比例", "公共空间比例", "公共活动空间"]
});

describe("generalized decision grounding", () => {
  it("preserves every explicit primary goal with stable semantic identity and planning coverage", async () => {
    const context = decisionContextFixture();
    const dualIntent = intent(
      { metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "south" },
      { goals: [
        { metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "south" },
        { metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "south" }
      ] }
    );
    const first = await groundDecisionIntent({ context, intent: dualIntent, sourceRequirement: "左下角有点挤，绿化也不够。" });
    const reordered = await groundDecisionIntent({ context, intent: { ...dualIntent, goals: [...dualIntent.goals].reverse() }, sourceRequirement: "左下角有点挤，绿化也不够。" });
    expect(first.primaryGoals.map((goal) => goal.metricId)).toEqual(["target-open-cell-ratio", "green-ratio"]);
    expect(first.planningCoverage).toHaveLength(2);
    expect(first.planningCoverage.every((coverage) => coverage.support === "drives-planning")).toBe(true);
    expect(new Map(reordered.primaryGoals.map((goal) => [goal.metricId, goal.goalId]))).toEqual(new Map(first.primaryGoals.map((goal) => [goal.metricId, goal.goalId])));
  });

  it("keeps evaluation-only goals in the goal set but excludes them from planning participation", async () => {
    const analysisOnly = metric({ metricId: "heritage-quality", businessName: { zh: "文化品质", en: "Heritage quality" }, planningSupport: "analyze-only", operationSensitivity: {} });
    const context = decisionContextFixture({ metricCatalog: [...decisionMetricCatalogFixture, analysisOnly] });
    const grounded = await groundDecisionIntent({ context, intent: intent({ metricId: "heritage-quality", direction: "increase", priority: "primary" }), sourceRequirement: "提高文化品质" });
    expect(grounded.primaryGoals[0]).toMatchObject({ metricId: "heritage-quality", direction: "assess" });
    expect(grounded.planningCoverage[0]).toMatchObject({ goalId: grounded.primaryGoals[0]?.goalId, support: "evaluation-only" });
    expect(analyzeDecisionFeasibility(context, grounded).feasible).toBe(false);
  });
  it("keeps every explicit catalog metric as a semantic anchor", () => {
    const catalog = [...decisionMetricCatalogFixture, publicSpaceMetric];
    expect(findExplicitMetricAnchors("提高公共空间比例，不是绿化率", catalog).map((item) => item.metricId)).toEqual(["public-open-space-ratio"]);
  });

  it("grounds an explicit public-space increase to the raw ratio instead of greenery", async () => {
    const context = decisionContextFixture({ metricCatalog: [...decisionMetricCatalogFixture, publicSpaceMetric] });
    const grounded = await groundDecisionIntent({
      context,
      sourceRequirement: "提高公共空间比例",
      intent: intent({ metricId: "public-open-space-ratio", direction: "increase", priority: "primary" })
    });
    expect(grounded.primaryGoals[0]).toMatchObject({ metricId: "public-open-space-ratio", valueBasis: "raw", direction: "increase" });
    expect(grounded.primaryGoals.some((goal) => goal.metricId === "green-ratio")).toBe(false);
  });

  it("uses score semantics for a generic wind improvement instead of maximizing relative wind strength", async () => {
    const wind = metric({
      metricId: "wind",
      businessName: { zh: "风环境", en: "Wind environment" },
      aliases: ["风环境", "通风"],
      valueBasis: "raw",
      objectiveKind: "score-optimize",
      unit: "ventilation_potential",
      operationSensitivity: { add: "direct", move: "direct", rotate: "direct", remove: "direct" }
    });
    const context = decisionContextFixture({ metricCatalog: [...decisionMetricCatalogFixture, wind] });
    const grounded = await groundDecisionIntent({ context, sourceRequirement: "改善风环境", intent: intent({ metricId: "wind", direction: "increase", priority: "primary" }) });
    expect(grounded.primaryGoals[0]).toMatchObject({ metricId: "wind", valueBasis: "score", objectiveKind: "score-optimize" });
    const raised = await groundDecisionIntent({ context, sourceRequirement: "提高风环境", intent: intent({ metricId: "wind", direction: "increase", priority: "primary" }) });
    expect(raised.primaryGoals[0]).toMatchObject({ metricId: "wind", valueBasis: "score", objectiveKind: "score-optimize" });
  });

  it("decomposes a composite dimension into its weakest actionable child instead of choosing a familiar unrelated metric", async () => {
    const coverage = metric({
      metricId: "functional-coverage",
      businessName: { zh: "功能覆盖率", en: "Functional coverage" },
      aliases: ["功能覆盖率"],
      current: { score: 38, rawValue: 0.4 }
    });
    const accessibility = metric({
      metricId: "service-accessibility",
      businessName: { zh: "服务可达性", en: "Service accessibility" },
      aliases: ["服务可达性"],
      current: { score: 62, rawValue: 0.6 },
      operationSensitivity: { add: "direct", move: "region-dependent", rotate: "none", remove: "direct" }
    });
    const functionalDimension = metric({
      metricId: "functional-rationality",
      businessName: { zh: "功能合理性", en: "Functional rationality" },
      aliases: ["功能合理性"],
      metricKind: "dimension",
      valueBasis: "score",
      objectiveKind: "score-optimize",
      unit: "score",
      dependencies: ["functional-coverage", "service-accessibility"],
      planningSupport: "composite",
      operationSensitivity: {},
      current: { score: 50 }
    });
    const context = decisionContextFixture({ metricCatalog: [...decisionMetricCatalogFixture, functionalDimension, coverage, accessibility] });
    const grounded = await groundDecisionIntent({
      context,
      sourceRequirement: "提高功能合理性",
      intent: intent({ metricId: "functional-rationality", direction: "increase", priority: "primary" })
    });
    expect(grounded.primaryGoals[0]?.metricId).toBe("functional-coverage");
    expect(grounded.secondaryGoals[0]?.metricId).toBe("service-accessibility");
    expect(grounded.primaryGoals.some((goal) => goal.metricId === "green-ratio")).toBe(false);
  });

  it("rejects infeasible operation restrictions before candidate search", async () => {
    const context = decisionContextFixture({ metricCatalog: [...decisionMetricCatalogFixture, publicSpaceMetric] });
    const grounded = await groundDecisionIntent({
      context,
      sourceRequirement: "提高公共空间比例，但不要新增也不要删除",
      intent: intent(
        { metricId: "public-open-space-ratio", direction: "increase", priority: "primary" },
        { forbiddenOperations: ["add", "remove"], preferredOperations: ["move"] }
      )
    });
    expect(analyzeDecisionFeasibility(context, grounded)).toMatchObject({ feasible: false, allowedStrategies: [] });
  });

  it("ranks and presents the grounded primary metric rather than a familiar fallback metric", async () => {
    const context: DecisionContext = decisionContextFixture({
      placements: [],
      availableSpaceUnits: [{ ...decisionContextFixture().availableSpaceUnits[0], metrics: { greenRatio: 5, publicRatio: 90 } }],
      metricCatalog: [...decisionMetricCatalogFixture, publicSpaceMetric]
    });
    const request: DecisionRequestEnvelope = {
      requestId: "public-space-request",
      requestedAt: "2026-08-09T00:00:00.000Z",
      signal: new AbortController().signal,
      input: { context, normalizedRequirement: "structured-intent" },
      evaluatePlan: async (operations) => ({
        valid: operations.every((operation) => operation.kind === "add"),
        globalDeltas: { "green-ratio": -5 },
        targetDeltas: {},
        scoreDeltas: { overall: 0, "public-open-space-ratio": 8, "green-ratio": -2 },
        metricObservations: {
          "public-open-space-ratio": { before: 0.25, after: 0.3, delta: 0.05, unit: "ratio", valueBasis: "raw" }
        }
      })
    };
    const proposal = await new DeterministicDecisionPlanner().generate(request, intent({ metricId: "public-open-space-ratio", direction: "increase", priority: "primary" }), "提高公共空间比例");
    expect(proposal.candidateOptions?.length).toBeGreaterThan(0);
    expect(proposal.candidateOptions?.[0]).toMatchObject({ evaluationRevisionId: context.workingRevisionId, evaluationContextFingerprint: proposal.baseContextFingerprint });
    expect(proposal.candidateOptions?.[0]?.goalSatisfaction[0]).toMatchObject({ metricId: "public-open-space-ratio", before: 0.25, after: 0.3, satisfied: true });
    expect(proposal.candidateOptions?.[0]?.goalSatisfaction.some((goal) => goal.metricId === "green-ratio")).toBe(false);
  });

  it("restricts an explicit move request to move strategies and the referenced display code", async () => {
    const context = decisionContextFixture();
    const request: DecisionRequestEnvelope = {
      requestId: "move-a1-request",
      requestedAt: "2026-08-09T00:00:00.000Z",
      signal: new AbortController().signal,
      input: { context, normalizedRequirement: "structured-intent" },
      evaluatePlan: async (operations) => ({
        valid: operations.every((operation) => operation.kind === "move" && operation.before.id === "placement-a"),
        globalDeltas: { "green-ratio": 2 },
        targetDeltas: {},
        scoreDeltas: { overall: 0, "green-ratio": 2 },
        metricObservations: {
          "green-ratio": { before: 70, after: 72, delta: 2, unit: "%", valueBasis: "analysis" }
        }
      })
    };
    const proposal = await new DeterministicDecisionPlanner().generate(request, intent(
      { metricId: "green-ratio", direction: "increase", priority: "primary" },
      { mode: "move", referencedDisplayCodes: ["A1"], forbiddenOperations: ["remove"] }
    ), "把A1移到更适合的位置，提高绿化率");
    expect(proposal.candidateOptions?.length).toBeGreaterThan(0);
    expect(proposal.operations.every((operation) => operation.operation.kind === "move" && operation.operation.before.id === "placement-a")).toBe(true);
    const groups = new Set(proposal.candidateOptions?.map((option) => option.alternativeGroupId).filter(Boolean));
    if ((proposal.candidateOptions?.length ?? 0) > 1) expect(groups.size).toBe(1);
  });

  it("uses aggregate primary utility and explicit tolerances instead of any single positive delta", () => {
    const goalSet: Pick<GroundedGoalSet, "primaryGoals" | "planningCoverage" | "maxOverallScoreDecrease"> = {
      primaryGoals: [
        { goalId: "green", metricId: "green-ratio", valueBasis: "raw", objectiveKind: "maximize", scope: "global", direction: "increase", tolerance: 0, priority: "primary", sourceMeaning: "green" },
        { goalId: "public", metricId: "public-open-space-ratio", valueBasis: "raw", objectiveKind: "maximize", scope: "global", direction: "increase", tolerance: 1, priority: "primary", sourceMeaning: "public" }
      ],
      planningCoverage: [
        { goalId: "green", sourceMeaning: "green", metricId: "green-ratio", label: "green", priority: "primary", scope: "global", support: "drives-planning" },
        { goalId: "public", sourceMeaning: "public", metricId: "public-open-space-ratio", label: "public", priority: "primary", scope: "global", support: "drives-planning" }
      ],
      maxOverallScoreDecrease: 3
    };
    const result = (goalId: string, normalizedDelta: number, delta: number): GoalSatisfaction => ({
      goalId,
      metricId: goalId,
      label: goalId,
      priority: "primary",
      support: "drives-planning",
      valueBasis: "raw",
      scope: "global",
      unit: "%",
      before: 10,
      after: 10 + delta,
      delta,
      normalizedDelta,
      satisfied: delta > 0,
      tradeoff: delta < 0
    });
    expect(evaluateGoalSatisfactionPolicy(goalSet, [result("green", 0.1, 10), result("public", -0.08, -8)], 0).recommendationEligible).toBe(false);
    const tolerated = evaluateGoalSatisfactionPolicy(goalSet, [result("green", 0.1, 10), result("public", -0.005, -0.5)], 0);
    expect(tolerated).toMatchObject({ recommendationEligible: true, hasTradeoff: true });
  });

  it("exposes goal-improving options beyond the overall-score safety limit as transparent tradeoffs", async () => {
    const context: DecisionContext = decisionContextFixture({ placements: [] });
    const request: DecisionRequestEnvelope = {
      requestId: "unsafe-plan-request",
      requestedAt: "2026-08-09T00:00:00.000Z",
      signal: new AbortController().signal,
      input: { context, normalizedRequirement: "structured-intent" },
      evaluatePlan: async () => ({
        valid: true,
        globalDeltas: { "green-ratio": 5 },
        targetDeltas: {},
        scoreDeltas: { overall: -4, "green-ratio": 5 },
        metricObservations: {
          "green-ratio": { before: 70, after: 75, delta: 5, unit: "%", valueBasis: "analysis" }
        }
      })
    };
    const proposal = await new DeterministicDecisionPlanner().generate(request, intent(
      { metricId: "green-ratio", direction: "increase", priority: "primary" },
      { maxOverallScoreDecrease: 3 }
    ), "提高绿化率，但综合评分不要明显下降");
    // The safety line no longer hides genuine primary-goal improvements: they
    // are offered with an explicit cost disclosure and the user decides.
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    expect(proposal.summary).toContain("权衡");
    expect(proposal.candidateOptions?.[0]?.summary).toContain("代价");
    expect(proposal.issues.some((issue) => issue.issueId === "no-goal-satisfying-option")).toBe(false);
  });
});
