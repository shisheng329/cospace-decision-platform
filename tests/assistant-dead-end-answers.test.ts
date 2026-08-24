import { describe, expect, it } from "vitest";
import type { DecisionIntent } from "@/domain/decision-assistant";
import { DecisionAssistantSession } from "@/engines/decision-engine/assistant-session";
import type { DecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { DecisionAssistantValidationError, parseAssistantDecisionResponse } from "@/engines/decision-engine/assistant-schema";
import { assistantRequestFixture } from "./fixtures/decision-assistant";
import { decisionContextFixture } from "./fixtures/decision-context";

function intent(overrides: Partial<DecisionIntent> = {}): DecisionIntent {
  return {
    mode: "optimize",
    goals: [{ metricId: "campus-symbol-density", direction: "increase", priority: "primary" }],
    regionIds: [],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: ["remove"],
    preferredOperations: ["move"],
    maxOverallScoreDecrease: 3,
    spaceUnitReferences: [],
    ...overrides
  };
}

function baseResponse(overrides: Record<string, unknown> = {}) {
  return {
    type: "intent",
    message: "我将优化视觉通透性。",
    executableRequested: false,
    evidenceRefs: [],
    claims: [],
    assumptions: [],
    intent: {
      mode: "optimize",
      goals: [{ metricId: "visual-permeability", direction: "increase", priority: "primary" }],
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["remove"],
      preferredOperations: ["move"],
      spaceUnitReferences: []
    },
    ...overrides
  };
}

describe("claimType normalization", () => {
  it("maps well-known claimType synonyms to the schema enum", () => {
    const parsed = parseAssistantDecisionResponse({
      type: "answer",
      message: "当前环境品质是相对较弱的维度之一。",
      evidenceRefs: ["ev_score_overall"],
      claims: [
        { evidenceId: "ev_score_overall", claimType: "positive" },
        { evidenceId: "ev_score_overall", claimType: "support" }
      ]
    });
    expect(parsed.type).toBe("answer");
    if (parsed.type !== "answer") throw new Error("wrong type");
    expect(parsed.claims.map((claim) => claim.claimType)).toEqual(["strength", "supports"]);
  });

  it("still rejects unknown claimType values instead of guessing", () => {
    expect(() => parseAssistantDecisionResponse({
      type: "answer",
      message: "ok",
      evidenceRefs: [],
      claims: [{ evidenceId: "ev_score_overall", claimType: "garbage-value" }]
    })).toThrow(DecisionAssistantValidationError);
  });

  it("leaves already-valid claim types untouched", () => {
    const parsed = parseAssistantDecisionResponse({
      type: "answer",
      message: "ok",
      evidenceRefs: [],
      claims: [{ evidenceId: "ev_score_overall", claimType: "weakness" }]
    });
    if (parsed.type !== "answer") throw new Error("wrong type");
    expect(parsed.claims[0]?.claimType).toBe("weakness");
  });
});

describe("non-actionable optimize turns never end silent", () => {
  function plannerContext() {
    const base = decisionContextFixture();
    return {
      ...base,
      metricCatalog: [
        ...base.metricCatalog,
        {
          metricId: "visual-permeability",
          businessName: { zh: "视觉通透性", en: "Visual permeability" },
          aliases: ["视觉通透性", "可见性", "视线"],
          metricKind: "indicator" as const,
          valueBasis: "raw" as const,
          objectiveKind: "maximize" as const,
          unit: "ratio",
          domain: [0, 1] as const,
          dependencies: [],
          planningSupport: "actionable" as const,
          operationSensitivity: { add: "direct" as const, move: "direct" as const, rotate: "direct" as const, remove: "direct" as const },
          current: { rawValue: 0.51 }
        },
        {
          metricId: "campus-symbol-density",
          businessName: { zh: "校园文化符号密度", en: "Campus symbol density" },
          aliases: ["校园文化符号密度", "文化符号"],
          metricKind: "indicator" as const,
          valueBasis: "score" as const,
          objectiveKind: "maximize" as const,
          unit: "score",
          domain: [0, 100] as const,
          dependencies: [],
          planningSupport: "analyze-only" as const,
          operationSensitivity: {},
          current: { score: 40 }
        }
      ]
    };
  }

  function sessionInput(message: string) {
    const assistantRequest = assistantRequestFixture({ message });
    const identity = {
      projectId: assistantRequest.projectId,
      designId: assistantRequest.designId,
      workingRevisionId: assistantRequest.workingRevisionId,
      contextFingerprint: assistantRequest.contextFingerprint,
      requestId: assistantRequest.requestId
    };
    return {
      assistantRequest,
      plannerRequest: {
        requestId: "planner",
        requestedAt: "now",
        signal: new AbortController().signal,
        input: { context: plannerContext(), normalizedRequirement: message }
      },
      userTurnId: "user-1",
      getCurrentIdentity: () => identity
    };
  }

  it("returns a local answer with feasibility reasons when no strategy is actionable", async () => {
    // campus-symbol-density has no operation sensitivity, so grounding cannot
    // form a drives-planning strategy: the CTA must not be the only outcome.
    const response = { type: "intent" as const, message: "我将优化校园文化符号密度。", executableRequested: false, evidenceRefs: [], claims: [], assumptions: [], intent: intent() };
    const interpreter: DecisionLanguageInterpreter = { interpret: async () => response };
    const input = sessionInput("帮我优化校园文化符号密度");
    const result = await new DecisionAssistantSession(interpreter).interpretAndMaybePlan(input);
    expect(result.proposal).toBeUndefined();
    expect(result.retainedIntent).toBeUndefined();
    expect(result.planningContinuation).toBeUndefined();
    expect(result.responseSource).toBe("local_deterministic");
    expect(result.response.type).toBe("answer");
    if (result.response.type !== "answer") throw new Error("expected local answer");
    expect(result.response.message).toContain("无法形成可执行方案");
    expect(result.response.message).toContain("重新评估");
  });

  it("keeps the CTA when the intent is actionable", async () => {
    const response = { type: "intent" as const, message: "我将优化视觉通透性。", executableRequested: false, evidenceRefs: [], claims: [], assumptions: [], intent: intent({ goals: [{ metricId: "visual-permeability", direction: "increase", priority: "primary", regionId: "central" }], regionIds: ["central"] }) };
    const interpreter: DecisionLanguageInterpreter = { interpret: async () => response };
    const input = sessionInput("帮我优化中央区域视觉通透性");
    const result = await new DecisionAssistantSession(interpreter).interpretAndMaybePlan(input);
    expect(result.proposal).toBeUndefined();
    expect(result.retainedIntent).toBeDefined();
    expect(result.planningContinuation).toBeDefined();
    expect(result.planningContinuation?.ctaLabel).toContain("生成调整方案");
  });

  it("routes layout change questions through the retained record", async () => {
    const interpreter: DecisionLanguageInterpreter = { interpret: async () => { throw new Error("model must not be called"); } };
    const input = sessionInput("视觉通透性比移动前提高了多少分？");
    const result = await new DecisionAssistantSession(interpreter).interpretAndMaybePlan(input);
    expect(result.responseSource).toBe("local_deterministic");
    expect(result.response.type).toBe("answer");
    if (result.response.type !== "answer") throw new Error("expected local answer");
    expect(result.response.message).toContain("没有保留最近一次调整前的对比快照");
  });
});
