import { describe, expect, it, vi } from "vitest";
import type { DecisionIntent } from "@/domain/decision-assistant";
import type { DecisionRequestEnvelope } from "@/domain/decision";
import { DeterministicDecisionPlanner } from "@/engines/decision-engine/local-provider";
import { applyMinimalClarificationPolicy } from "@/engines/decision-engine/semantic-policy";
import { appendConversationExchange, hasConfirmedDestructiveIntent, plannerOutcomeConversationSummary, updateDestructiveIntentState } from "@/engines/decision-engine/conversation-policy";
import { buildCapabilityAnswer, buildDeepSeekSemanticContext, isCapabilityQuestion } from "@/engines/decision-engine/semantic-context";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { DecisionAssistantSession, DecisionAssistantStaleError, decisionEvaluationDeltas } from "@/engines/decision-engine/assistant-session";
import type { DecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { JsonProjectRepository } from "@/repositories";
import { assistantRequestFixture } from "./fixtures/decision-assistant";
import { decisionContextFixture } from "./fixtures/decision-context";

function intent(overrides: Partial<DecisionIntent> = {}): DecisionIntent {
  return {
    mode: "optimize",
    goals: [{ metricId: "spatial-efficiency", direction: "increase", priority: "primary", regionId: "central" }],
    regionIds: ["central"],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: ["remove"],
    preferredOperations: ["move"],
    maxOverallScoreDecrease: 3,
    spaceUnitReferences: [],
    ...overrides
  };
}

function plannerRequest(): DecisionRequestEnvelope {
  const context = decisionContextFixture();
  return {
    requestId: "request",
    requestedAt: "now",
    signal: new AbortController().signal,
    input: { context, normalizedRequirement: "unused" },
    evaluateCandidate: async (operation) => {
      const placement = operation.kind === "move" ? operation.after : operation.kind === "add" ? operation.placement : undefined;
      const improvement = placement ? placement.row * 10 + placement.col : 0;
      return {
        valid: true,
        globalDeltas: { "green-ratio": improvement / 100 },
        targetDeltas: { "green-ratio": improvement / 50 },
        scoreDeltas: { "spatial-efficiency": improvement, "space-efficiency": improvement, overall: 1 }
      };
    }
  };
}

describe("deterministic decision planner", () => {
  it("produces the same operations for the same normalized intent and context", async () => {
    const planner = new DeterministicDecisionPlanner();
    const first = await planner.generate(plannerRequest(), intent(), "中间有点挤，帮我调整");
    const second = await planner.generate(plannerRequest(), intent(), "中央区域需要疏解");
    expect(first.operations.map((item) => item.operation)).toEqual(second.operations.map((item) => item.operation));
    expect(first.operations[0]?.operation.kind).toBe(second.operations[0]?.operation.kind);
  });

  it("never moves a protected placement during optimization", async () => {
    const proposal = await new DeterministicDecisionPlanner().generate(plannerRequest(), intent({ goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "central" }], protectedDisplayCodes: ["A1"] }), "中央区域拥挤，但不要动 A1");
    expect(proposal.operations).toEqual([]);
    expect(proposal.issues.length).toBeGreaterThan(0);
  });

  it("uses explicit structured display codes for rotate and remove", async () => {
    const planner = new DeterministicDecisionPlanner();
    const rotate = await planner.generate(plannerRequest(), intent({ mode: "rotate", goals: [], regionIds: [], referencedDisplayCodes: ["A1"], forbiddenOperations: [] }), "旋转 A1");
    expect(rotate.operations[0]?.operation.kind).toBe("rotate");
    const remove = await planner.generate(plannerRequest(), intent({ mode: "remove", goals: [], regionIds: [], referencedDisplayCodes: ["A1"], forbiddenOperations: [] }), "删除 A1");
    expect(remove.operations[0]?.operation.kind).toBe("remove");
  });
});

describe("conversation and semantic policy", () => {
  it("converts unnecessary central and selected-neighborhood clarifications into safe assumptions", () => {
    const clarification = { type: "clarification" as const, message: "请确认区域", missingFields: ["region"], assumptions: [] };
    const central = applyMinimalClarificationPolicy(clarification, assistantRequestFixture({ message: "中间有点挤" }));
    expect(central).toMatchObject({ type: "intent", executableRequested: false, intent: { regionIds: ["central"] } });
    const selected = applyMinimalClarificationPolicy(clarification, assistantRequestFixture({
      message: "这里绿化不够",
      semanticContext: { ...assistantRequestFixture().semanticContext, regions: [...assistantRequestFixture().semanticContext.regions, { regionId: "selected-neighborhood", label: "A3附近", aliases: ["这里"] }] }
    }));
    expect(selected).toMatchObject({ type: "intent", intent: { regionIds: ["selected-neighborhood"] } });
  });

  it("retains user destructive provenance across a clarification turn", () => {
    const firstResponse = { type: "clarification" as const, message: "A2 还是 A3？", missingFields: ["targetDisplayCode"], assumptions: [], intentDraft: intent({ mode: "remove", goals: [], regionIds: [], referencedDisplayCodes: [], forbiddenOperations: [] }) };
    const pending = updateDestructiveIntentState({ userTurnId: "user-1", userMessage: "删除一个住宿单元", response: firstResponse });
    expect(pending?.targetPendingConfirmation).toBe(true);
    const confirmedResponse = { type: "intent" as const, message: "将删除 A3", executableRequested: true, evidenceRefs: [], claims: [], assumptions: [], intent: intent({ mode: "remove", goals: [], regionIds: [], referencedDisplayCodes: ["A3"], forbiddenOperations: [] }) };
    const confirmed = updateDestructiveIntentState({ previous: pending, userTurnId: "user-2", userMessage: "A3", response: confirmedResponse });
    expect(hasConfirmedDestructiveIntent(confirmedResponse, confirmed)).toBe(true);
    expect(hasConfirmedDestructiveIntent(confirmedResponse, undefined)).toBe(false);
  });

  it("bounds conversation to six exchanges and 6000 characters", () => {
    let history: ReturnType<typeof appendConversationExchange> = [];
    for (let index = 0; index < 8; index += 1) {
      history = appendConversationExchange(history, { turnId: `u-${index}`, role: "user", content: "u".repeat(600) }, { turnId: `a-${index}`, role: "assistant", content: "a".repeat(600) });
    }
    expect(history.length).toBeLessThanOrEqual(12);
    expect(history.reduce((total, item) => total + item.content.length, 0)).toBeLessThanOrEqual(6000);
  });

  it("creates a deterministic, bounded planner outcome only for zero-operation infeasible proposals", async () => {
    const proposal = await new DeterministicDecisionPlanner().generate(
      plannerRequest(),
      intent({ goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "central" }], protectedDisplayCodes: ["A1"] }),
      "中央区域拥挤，但不要动 A1"
    );
    const summary = plannerOutcomeConversationSummary(proposal);
    expect(proposal.operations).toEqual([]);
    expect(summary).toContain("本地规划结果");
    expect(summary).toContain("开敞");
    expect(summary?.length).toBeLessThanOrEqual(1000);
    // Zero-operation proposals without recorded issues must still explain the
    // outcome instead of leaving the provider message alone.
    expect(plannerOutcomeConversationSummary({ ...proposal, issues: [] })).toContain("本地规划结果");
  });

  it("builds capability answers locally from the real catalog", () => {
    const semantic = assistantRequestFixture().semanticContext;
    expect(isCapabilityQuestion("你能帮我做什么？")).toBe(true);
    const answer = buildCapabilityAnswer(semantic);
    expect(answer.message).toContain("布局调整");
  });
});

describe("semantic context", () => {
  it("contains business facts but no internal revision, placement, or fingerprint fields", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const bundle = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-secret" });
    const semantic = buildDeepSeekSemanticContext({ project, context: bundle.context, locale: "zh" });
    const serialized = JSON.stringify(semantic);
    expect(semantic.capabilityCatalog.some((item) => !item.supported)).toBe(true);
    expect(semantic.regions.some((region) => region.regionId === "central")).toBe(true);
    expect(serialized).not.toContain("revision-secret");
    expect(serialized).not.toContain(bundle.contextFingerprint);
    expect(serialized).not.toContain("placementId");
    expect(serialized).not.toContain("row");
    expect(serialized).not.toContain("col");
  });

  it("does not make a network request to generate capabilities or examples", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    buildCapabilityAnswer(assistantRequestFixture().semanticContext);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("decision assistant session", () => {
  function sessionInput(message = "如果把 A1 移到北侧会更好吗？") {
    const assistantRequest = assistantRequestFixture({ message });
    const planner = plannerRequest();
    const identity = {
      projectId: assistantRequest.projectId,
      designId: assistantRequest.designId,
      workingRevisionId: assistantRequest.workingRevisionId,
      contextFingerprint: assistantRequest.contextFingerprint,
      requestId: assistantRequest.requestId
    };
    return { assistantRequest, plannerRequest: planner, userTurnId: "user-1", getCurrentIdentity: () => identity };
  }

  it("retains a non-executable intent and plans it locally through the CTA", async () => {
    const response = { type: "intent" as const, message: "可以先比较。", executableRequested: false, evidenceRefs: [], claims: [], assumptions: [], intent: intent({ mode: "move", goals: [], regionIds: ["north"], referencedDisplayCodes: ["A1"], forbiddenOperations: [] }) };
    const interpreter: DecisionLanguageInterpreter = { interpret: vi.fn(async () => response) };
    const session = new DecisionAssistantSession(interpreter);
    const input = sessionInput();
    const result = await session.interpretAndMaybePlan(input);
    expect(result.proposal).toBeUndefined();
    expect(result.retainedIntent).toEqual(response.intent);
    const proposal = await session.planRetainedIntent({ intent: response.intent, sourceRequirement: input.assistantRequest.message, plannerRequest: input.plannerRequest, baseline: input.getCurrentIdentity(), getCurrentIdentity: input.getCurrentIdentity });
    expect(proposal.operations[0]?.operation.kind).toBe("move");
  });

  it("answers capability questions locally without invoking the remote interpreter", async () => {
    const interpret = vi.fn<DecisionLanguageInterpreter["interpret"]>();
    const result = await new DecisionAssistantSession({ interpret }).interpretAndMaybePlan(sessionInput("你能帮我做什么？"));
    expect(result.response.type).toBe("answer");
    expect(interpret).not.toHaveBeenCalled();
  });

  it("discards a response when request identity changes before planning", async () => {
    const response = { type: "intent" as const, message: "调整中央区域", executableRequested: true, evidenceRefs: [], claims: [], assumptions: [], intent: intent() };
    let current = sessionInput().getCurrentIdentity();
    const interpreter: DecisionLanguageInterpreter = { interpret: vi.fn(async () => { current = { ...current, workingRevisionId: "revision-new" }; return response; }) };
    const input = sessionInput("帮我优化中央区域");
    await expect(new DecisionAssistantSession(interpreter).interpretAndMaybePlan({ ...input, getCurrentIdentity: () => current })).rejects.toBeInstanceOf(DecisionAssistantStaleError);
  });

  it("keeps an unproven remove outside planning", async () => {
    const response = { type: "intent" as const, message: "删除 A1", executableRequested: true, evidenceRefs: [], claims: [], assumptions: [], intent: intent({ mode: "remove", goals: [], regionIds: [], referencedDisplayCodes: ["A1"], forbiddenOperations: [] }) };
    const interpreter: DecisionLanguageInterpreter = { interpret: vi.fn(async () => response) };
    const result = await new DecisionAssistantSession(interpreter).interpretAndMaybePlan(sessionInput("优化当前布局"));
    expect(result.response.type).toBe("clarification");
    expect(result.proposal).toBeUndefined();
  });

  it("computes local score deltas without model-authored facts", () => {
    const current = decisionContextFixture();
    const projected = decisionContextFixture({ evaluation: { overallScore: 72, dimensions: [{ dimensionId: "spatial-efficiency", score: 60, indicators: [{ indicatorId: "space-efficiency", score: 61, rawValue: 0.61, rawUnit: "ratio", status: "complete" }] }] } });
    expect(decisionEvaluationDeltas(current, projected)).toMatchObject({ overall: 2, "spatial-efficiency": 5, "space-efficiency": 6 });
  });
});
