import { describe, expect, it } from "vitest";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import {
  DecisionAssistantValidationError,
  parseAssistantDecisionResponse,
  parseDecisionAssistantRequest,
  validateAssistantDecisionSemantics
} from "@/engines/decision-engine/assistant-schema";
import { DecisionInterpreterPromptV1, buildDecisionInterpreterMessages } from "@/engines/decision-engine/decision-interpreter-prompt";
import { assistantRequestFixture } from "./fixtures/decision-assistant";

describe("decision assistant contract", () => {
  it("uses a versioned JSON-only prompt with all response examples and forbidden implementation fields", () => {
    expect(DECISION_INTENT_PROMPT_VERSION).toBe("decision-intent-v1");
    expect(DecisionInterpreterPromptV1).toContain("Return exactly one JSON object");
    expect(DecisionInterpreterPromptV1).toContain('"type":"answer"');
    expect(DecisionInterpreterPromptV1).toContain('"type":"clarification"');
    expect(DecisionInterpreterPromptV1).toContain('"type":"intent"');
    expect(DecisionInterpreterPromptV1).toContain("placementId");
    expect(DecisionInterpreterPromptV1).toContain("instanceNumber");
  });

  it("does not put request identity or fingerprints into the model messages", () => {
    const request = assistantRequestFixture();
    const messages = buildDecisionInterpreterMessages(request);
    const serialized = JSON.stringify(messages);
    expect(serialized).toContain("D'Twin 学生社区协同决策项目");
    expect(serialized).toContain("中间有点挤");
    expect(serialized).not.toContain(request.projectId);
    expect(serialized).not.toContain(request.designId);
    expect(serialized).not.toContain(request.workingRevisionId);
    expect(serialized).not.toContain(request.contextFingerprint);
    expect(serialized).not.toContain(request.requestId);
  });

  it("rejects oversized history and unknown request fields", () => {
    const request = assistantRequestFixture({ recentConversation: Array.from({ length: 12 }, (_, index) => ({ turnId: `turn-${index}`, role: index % 2 === 0 ? "user" as const : "assistant" as const, content: "x".repeat(501) })) });
    expect(() => parseDecisionAssistantRequest(request)).toThrow(DecisionAssistantValidationError);
    expect(() => parseDecisionAssistantRequest({ ...assistantRequestFixture(), row: 1 })).toThrow(DecisionAssistantValidationError);
  });

  it("strictly rejects implementation fields and unknown evidence", () => {
    expect(() => parseAssistantDecisionResponse({ type: "answer", message: "说明", evidenceRefs: [], claims: [], row: 3 })).toThrow(DecisionAssistantValidationError);
    const response = parseAssistantDecisionResponse({ type: "answer", message: "说明", evidenceRefs: ["invented"], claims: [] });
    expect(() => validateAssistantDecisionSemantics(response, assistantRequestFixture())).toThrow(/unknown catalog data/);
  });

  it("accepts a catalog-grounded non-executable intent", () => {
    const response = parseAssistantDecisionResponse({
      type: "intent",
      message: "我将中间理解为中央区域。",
      executableRequested: false,
      evidenceRefs: ["ev_dimension_spatial"],
      claims: [{ evidenceId: "ev_dimension_spatial", claimType: "weakness" }],
      assumptions: [{ description: "中间指中央区域", requiresConfirmation: false }],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "spatial-efficiency", direction: "increase", priority: "primary", regionId: "central" }],
        regionIds: ["central"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: ["A3"],
        forbiddenOperations: ["remove"],
        preferredOperations: ["move"],
        maxOverallScoreDecrease: 3,
        spaceUnitReferences: []
      }
    });
    expect(validateAssistantDecisionSemantics(response, assistantRequestFixture())).toEqual(response);
  });
});
