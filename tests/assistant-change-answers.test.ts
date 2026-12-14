import { describe, expect, it } from "vitest";
import { assistantRequestFixture } from "./fixtures/decision-assistant";
import {
  routeLocalConversationTurn,
  type AssistantLayoutChangeRecord
} from "@/engines/decision-engine/conversation-router";
import { displayGoalObservation } from "@/engines/decision-engine/metric-evaluation";
import { presentGoalSatisfaction } from "@/features/studio/candidate-presentation";
import type { GoalSatisfaction } from "@/domain/decision";

function changeContext() {
  const base = assistantRequestFixture();
  const indicatorEvidence = { evidenceId: "ev_indicator_visual-permeability", kind: "indicator" as const, label: "视觉通透性", value: 25.6, unit: "分" };
  return {
    ...base.semanticContext,
    evaluation: {
      ...base.semanticContext.evaluation,
      overall: { label: "综合评分", value: 68.2, evidenceId: "ev_score_overall" },
      indicators: [{ metricId: "visual-permeability", label: "视觉通透性", value: 25.6, unit: "分", evidenceId: "ev_indicator_visual-permeability" }]
    },
    evidenceCatalog: [...base.semanticContext.evidenceCatalog, indicatorEvidence],
    metricCatalog: [
      ...base.semanticContext.metricCatalog,
      {
        metricId: "visual-permeability",
        label: "视觉通透性",
        aliases: ["视觉通透性", "可见性", "视线"],
        valueBasis: "raw" as const,
        objectiveKind: "maximize" as const,
        planningSupport: "actionable" as const,
        verifiedDefinition: "场地视觉通透程度。",
        verifiedCalculationBasis: "基于等视域射线采样。",
        formulaId: "visual_permeability_v2",
        formulaVersion: "platform_v2",
        precisionBoundary: "确定性比较估计。",
        definitionEvidenceId: "ev_definition_visual-permeability"
      }
    ]
  };
}

function layoutChangeRecord(): AssistantLayoutChangeRecord {
  return {
    changeId: "layout-change-1",
    transactionId: "transaction-1",
    transactionLabel: "Move SpaceUnit",
    appliedAt: "2026-08-24T07:00:00.000Z",
    sourceRevisionId: "revision-after",
    sourceContextFingerprint: "f".repeat(64),
    overall: { before: 68.2, after: 68.5, delta: 0.3, unit: "分" },
    metricChanges: [
      { metricId: "visual-permeability", label: "视觉通透性", before: 25.6, after: 26.3, delta: 0.7, unit: "分" },
      { metricId: "green-ratio", label: "绿化率", before: 40.2, after: 40.2, delta: 0, unit: "分" }
    ]
  };
}

describe("assistant change-question route", () => {
  it("distinguishes tiny positive and negative edits from a measured zero without contradictory rounded changes", () => {
    const record = layoutChangeRecord();
    const result = routeLocalConversationTurn({
      message: "那现在好点了吗？", semanticContext: changeContext(), primaryMetricIds: ["visual-permeability"],
      lastLayoutChange: { ...record, overall: { before: 55.104, after: 55.096, delta: -0.008, unit: "分" },
        metricChanges: [{ ...record.metricChanges[0], before: 74.896, after: 74.904, delta: 0.008 }] }
    });
    if (!result.resolved || result.response.type !== "answer") throw new Error("Expected a comparison");
    expect(result.response.message).toContain("上升不足 0.01 分");
    expect(result.response.message).toContain("下降不足 0.01 分");
    expect(result.response.message).not.toContain("74.9 → 74.9");
    expect(result.response.message).not.toContain("55.1 → 55.1");
  });

  it("keeps an immediate comparison topic separate from an optimization goal and a fresh check", () => {
    const check = (message: string) => routeLocalConversationTurn({
      message, semanticContext: changeContext(), primaryMetricIds: ["visual-permeability"],
      lastLayoutChange: {
        ...layoutChangeRecord(), comparisonMetricId: "green-ratio",
        action: "move", displayCodes: ["A10"], analysisPrompt: "检查 A10 移动后的空间分析"
      }
    });
    for (const question of ["它有变化吗？", "那么这个指标提高了多少？", "那它现在好点了吗？"]) {
      expect(check(question)).toMatchObject({ resolved: true, comparisonMetricId: "green-ratio",
        response: { message: expect.stringContaining("绿化率评分 40.2 → 40.2（没有变化）") } });
    }
    expect(check("那总分呢？")).toMatchObject({ comparisonMetricId: "overall",
      response: { message: expect.stringContaining("综合评分 68.2 → 68.5") } });
    expect(check("检查 A10 移动后的空间分析")).toMatchObject({ comparisonMetricId: "visual-permeability" });
    expect(check("如果再移动它会提高多少？")).toEqual({ resolved: false });
    expect(check("帮我继续优化绿化率")).toEqual({ resolved: false });
  });

  it("links an implicit check to the edited unit and primary goal, even for a measured zero", () => {
    const lastLayoutChange: AssistantLayoutChangeRecord = {
      ...layoutChangeRecord(), action: "rotate", displayCodes: ["A10"], transactionLabel: "Rotate SpaceUnit"
    };
    const check = (message: string) => routeLocalConversationTurn({
      message, semanticContext: changeContext(), lastLayoutChange, primaryMetricIds: ["visual-permeability"],
      activeCandidate: { stale: true, options: [{
        optionId: "old", title: "方案 A", recommended: true, primaryGoalLabels: ["视觉通透性"], overallScoreDelta: 9
      }] }
    });
    for (const message of ["检查旋转后位置的空间分析", "那现在好点了吗？", "提高了多少？"]) {
      const result = check(message);
      if (!result.resolved || result.response.type !== "answer") throw new Error("Missing edit context");
      expect(result.response.message).toMatch(/旋转.*A10.*全场视觉通透性.*25.6.*26.3/);
    }
    const other = check("那绿化率呢？");
    if (!other.resolved || other.response.type !== "answer") throw new Error("Missing explicit metric");
    expect(other.response.message).toContain("绿化率评分 40.2 → 40.2（没有变化）");
    expect(other.response.message).not.toContain("视觉通透性");
    for (const message of ["检查 A11 旋转后的空间分析", "移动后效果怎么样？", "如果再旋转一次会提高多少？", "帮我再旋转 A10", "方案 A 旋转后影响如何？"]) {
      expect(check(message).resolved).toBe(false);
    }
  });

  it("answers a metric-scoped before/after question from the retained record", () => {
    const routed = routeLocalConversationTurn({
      message: "视觉通透性比移动前提高了多少分？",
      semanticContext: changeContext(),
      lastLayoutChange: layoutChangeRecord()
    });
    expect(routed.resolved).toBe(true);
    if (!routed.resolved || routed.response.type !== "answer") throw new Error("change route missing");
    expect(routed.response.message).toContain("最近一次调整");
    expect(routed.response.message).toContain("视觉通透性");
    expect(routed.response.message).toContain("25.6");
    expect(routed.response.message).toContain("26.3");
    expect(routed.response.message).toContain("+0.7");
    expect(routed.response.message).toContain("68.2");
    expect(routed.response.message).not.toContain("比例");
  });

  it("carries the original edit only across identical saves, and clears just the topic with the dialog", async () => {
    const { useDecisionAssistantStore: assistant } = await import("@/features/studio/decision-assistant-store");
    const { useStudioStore: studio } = await import("@/features/studio/studio-store");
    const unit = { id: "one", spaceUnitId: "unit", row: 2, col: 3, rotationDeg: 90, instanceNumber: 1 };
    const edit = { ...layoutChangeRecord(), comparisonMetricId: "green-ratio" };
    const prepare = (workingRevisionId = edit.sourceRevisionId) => {
      assistant.getState().enterDesignScope("project", "design");
      assistant.setState({ lastLayoutChange: edit });
      studio.setState({ placedUnits: [unit], activeLayoutId: "design", workingRevisionId });
    };
    prepare();
    for (const revision of ["v2", "v3"]) {
      studio.getState().setVersionContext("design", revision, [{ ...unit }]);
      expect(assistant.getState().lastLayoutChange).toEqual({ ...edit, savedRevisionId: revision });
    }
    assistant.getState().clearConversation();
    expect(assistant.getState().lastLayoutChange?.comparisonMetricId).toBeUndefined();
    expect(assistant.getState().lastLayoutChange?.sourceRevisionId).toBe(edit.sourceRevisionId);
    for (const changed of [{ ...unit, instanceNumber: 2 }, { ...unit, row: 3 }]) {
      prepare();
      studio.getState().setVersionContext("design", "v2", [changed]);
      expect(assistant.getState().lastLayoutChange).toBeUndefined();
    }
    prepare("other-revision");
    studio.getState().setVersionContext("design", "v2", [unit]);
    expect(assistant.getState().lastLayoutChange).toBeUndefined();
    prepare();
    studio.getState().setVersionContext("other-design", "v2", [unit]);
    expect(assistant.getState().lastLayoutChange).toBeUndefined();
  });

  it("answers an overall change question without a metric anchor", () => {
    const routed = routeLocalConversationTurn({
      message: "我刚刚移动的方案，分数提高了多少？",
      semanticContext: changeContext(),
      lastLayoutChange: layoutChangeRecord()
    });
    expect(routed.resolved).toBe(true);
    if (!routed.resolved || routed.response.type !== "answer") throw new Error("change route missing");
    expect(routed.response.message).toContain("综合评分");
    expect(routed.response.message).toContain("视觉通透性");
  });

  it("answers honestly when no snapshot exists", () => {
    const routed = routeLocalConversationTurn({
      message: "视觉通透性比移动前提高了多少分？",
      semanticContext: changeContext()
    });
    expect(routed.resolved).toBe(true);
    if (!routed.resolved || routed.response.type !== "answer") throw new Error("change route missing");
    expect(routed.response.message).toContain("当前为 25.6");
    expect(routed.response.message).toContain("没有保留最近一次调整前的对比快照");
  });

  it("does not hijack hypothetical future questions", () => {
    const routed = routeLocalConversationTurn({
      message: "绿化率还能提高多少？",
      semanticContext: changeContext(),
      lastLayoutChange: layoutChangeRecord()
    });
    expect(routed.resolved).toBe(false);
  });

  it("does not hijack reason questions", () => {
    const routed = routeLocalConversationTurn({
      message: "为什么视觉通透性比移动前提高了？",
      semanticContext: changeContext(),
      lastLayoutChange: layoutChangeRecord()
    });
    expect(routed.resolved).toBe(false);
  });

  it("answers candidate option change questions from option observations", () => {
    const routed = routeLocalConversationTurn({
      message: "方案 A 的视觉通透性提高了多少？",
      semanticContext: changeContext(),
      activeCandidate: {
        options: [{
          optionId: "option-a",
          title: "方案 A",
          recommended: true,
          primaryGoalLabels: ["视觉通透性"],
          overallScoreDelta: 0.3,
          observations: [{ metricId: "visual-permeability", label: "视觉通透性", before: 25.6, after: 26.3, delta: 0.7, unit: "分" }]
        }]
      }
    });
    expect(routed.resolved).toBe(true);
    if (!routed.resolved || routed.response.type !== "answer") throw new Error("candidate change route missing");
    expect(routed.response.message).toContain("方案 A");
    expect(routed.response.message).toContain("25.6");
    expect(routed.response.message).toContain("26.3");
    expect(routed.response.message).not.toContain("布局快照");
  });

  it("answers stale candidate questions with a snapshot caveat", () => {
    const routed = routeLocalConversationTurn({
      message: "方案 A 的视觉通透性提高了多少？",
      semanticContext: changeContext(),
      activeCandidate: {
        stale: true,
        options: [{
          optionId: "option-a",
          title: "方案 A",
          recommended: true,
          primaryGoalLabels: ["视觉通透性"],
          overallScoreDelta: 0.3,
          observations: [{ metricId: "visual-permeability", label: "视觉通透性", before: 22.16, after: 22.9, delta: 0.74, unit: "分" }]
        }]
      }
    });
    expect(routed.resolved).toBe(true);
    if (!routed.resolved || routed.response.type !== "answer") throw new Error("stale candidate route missing");
    expect(routed.response.message).toContain("22.16");
    expect(routed.response.message).toContain("22.9");
    expect(routed.response.message).toContain("布局快照");
  });
});

describe("goal display policy", () => {
  function goal(overrides: Partial<GoalSatisfaction> = {}): GoalSatisfaction {
    return {
      goalId: "goal-1",
      metricId: "visual-permeability",
      label: "视觉通透性",
      valueBasis: "raw",
      scope: "global",
      priority: "primary",
      support: "drives-planning",
      unit: "ratio",
      before: 0.5175,
      after: 0.55,
      delta: 0.0325,
      normalizedDelta: 0.1,
      satisfied: true,
      tradeoff: false,
      ...overrides
    };
  }

  it("converts raw visual-permeability ratios to the 0-100 分 scale", () => {
    const display = displayGoalObservation(goal());
    expect(display.unit).toBe("分");
    expect(display.before).toBeCloseTo(51.75, 2);
    expect(display.after).toBeCloseTo(55, 2);
    expect(display.delta).toBeCloseTo(3.25, 2);
  });

  it("keeps green-ratio percentages unchanged", () => {
    const display = displayGoalObservation(goal({ metricId: "green-ratio", label: "绿化率", unit: "ratio", before: 0.35, after: 0.4, delta: 0.05 }));
    expect(display.unit).toBe("ratio");
    expect(display.before).toBeCloseTo(0.35, 5);
    expect(display.delta).toBeCloseTo(0.05, 5);
    const text = presentGoalSatisfaction(goal({ metricId: "green-ratio", label: "绿化率", unit: "ratio", before: 0.35, after: 0.4, delta: 0.05 }), "zh");
    expect(text).toContain("35.0%");
    expect(text).toContain("40.0%");
  });

  it("renders visual-permeability cards in 分 with a region scope label", () => {
    const text = presentGoalSatisfaction(goal({ scope: "region" }), "zh");
    expect(text).toContain("视觉通透性（区域）");
    expect(text).toMatch(/51\.\d 分/);
    expect(text).toContain("55.0 分");
    expect(text).not.toContain("%");
  });

  it("keeps score-basis goals on the 分 scale", () => {
    const display = displayGoalObservation(goal({ metricId: "space-utilization", valueBasis: "score", unit: "score", before: 62.4, after: 63.1, delta: 0.7 }));
    expect(display.unit).toBe("score");
    expect(display.delta).toBeCloseTo(0.7, 5);
  });
});
