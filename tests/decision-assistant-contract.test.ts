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
import { DecisionAssistantSession } from "@/engines/decision-engine/assistant-session";
import { applyMinimalClarificationPolicy } from "@/engines/decision-engine/semantic-policy";
import { decisionContextFixture } from "./fixtures/decision-context";

describe("decision assistant contract", () => {
  it("preserves every explicit openness and greenery goal instead of accepting a model substitution", () => {
    const request = assistantRequestFixture({ message: "左下角有点挤，绿化也不够。" });
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "改善空间效率和绿化。", executableRequested: false,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [
          { metricId: "space-utilization", direction: "increase", priority: "primary", regionId: "southwest" },
          { metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "southwest" }
        ],
        regionIds: ["southwest"], referencedDisplayCodes: [], protectedDisplayCodes: [],
        forbiddenOperations: ["remove"], preferredOperations: ["move", "add"], spaceUnitReferences: []
      }
    });

    const policy = applyMinimalClarificationPolicy(response, request);

    expect(policy.type).toBe("intent");
    if (policy.type !== "intent") throw new Error("Expected intent");
    expect(policy.intent.goals.map((goal) => goal.metricId)).toEqual(["target-open-cell-ratio", "green-ratio"]);
  });

  it("does not preserve a metric that the user explicitly negated", () => {
    const request = assistantRequestFixture({ message: "提高公共空间比例，不是绿化率" });
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "提高公共空间比例。", executableRequested: false,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "public-open-space-ratio", direction: "increase", priority: "primary", regionId: "central" }],
        regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [],
        forbiddenOperations: ["remove"], preferredOperations: ["add"], spaceUnitReferences: []
      }
    });

    const policy = applyMinimalClarificationPolicy(response, request);

    expect(policy.type).toBe("intent");
    if (policy.type !== "intent") throw new Error("Expected intent");
    expect(policy.intent.goals.map((goal) => goal.metricId)).toEqual(["public-open-space-ratio"]);
  });

  it("answers capability questions on the local fast path without model access or planning", async () => {
    const interpreter = { interpret: async () => { throw new Error("model must not be called"); } };
    const session = new DecisionAssistantSession(interpreter);
    const assistantRequest = assistantRequestFixture({ message: "你能帮我做什么？" });
    const identity = {
      projectId: assistantRequest.projectId,
      designId: assistantRequest.designId,
      workingRevisionId: assistantRequest.workingRevisionId,
      contextFingerprint: assistantRequest.contextFingerprint,
      requestId: assistantRequest.requestId
    };
    const result = await session.interpretAndMaybePlan({
      assistantRequest,
      plannerRequest: { requestId: "planner", requestedAt: "now", signal: new AbortController().signal, input: { context: decisionContextFixture(), normalizedRequirement: "capability" } },
      userTurnId: "user-capability",
      getCurrentIdentity: () => identity
    });
    expect(result.response).toMatchObject({ type: "answer" });
    expect(result.proposal).toBeUndefined();
  });

  it.each([
    "我可以输入什么？",
    "这个智能助手能干什么？",
    "我应该怎么跟你说？"
  ])("routes %s to the local capability answer", async (message) => {
    const interpreter = { interpret: async () => { throw new Error("model must not be called"); } };
    const session = new DecisionAssistantSession(interpreter);
    const assistantRequest = assistantRequestFixture({ message });
    const identity = {
      projectId: assistantRequest.projectId,
      designId: assistantRequest.designId,
      workingRevisionId: assistantRequest.workingRevisionId,
      contextFingerprint: assistantRequest.contextFingerprint,
      requestId: assistantRequest.requestId
    };
    const result = await session.interpretAndMaybePlan({
      assistantRequest,
      plannerRequest: { requestId: "planner", requestedAt: "now", signal: new AbortController().signal, input: { context: decisionContextFixture(), normalizedRequirement: "capability" } },
      userTurnId: "user-capability",
      getCurrentIdentity: () => identity
    });
    expect(result.response.type).toBe("answer");
    expect(result.proposal).toBeUndefined();
  });

  it("answers an active-option explanation locally without replacing the Candidate", async () => {
    const interpreter = { interpret: async () => { throw new Error("model must not be called"); } };
    const session = new DecisionAssistantSession(interpreter);
    const assistantRequest = assistantRequestFixture({ message: "为什么方案A更推荐？" });
    const identity = {
      projectId: assistantRequest.projectId,
      designId: assistantRequest.designId,
      workingRevisionId: assistantRequest.workingRevisionId,
      contextFingerprint: assistantRequest.contextFingerprint,
      requestId: assistantRequest.requestId
    };
    const result = await session.interpretAndMaybePlan({
      assistantRequest,
      plannerRequest: { requestId: "planner", requestedAt: "now", signal: new AbortController().signal, input: { context: decisionContextFixture(), normalizedRequirement: "explain option" } },
      userTurnId: "user-explain-option",
      activeCandidate: { options: [{ optionId: "option-a", title: "方案 A · 最推荐", recommended: true, primaryGoalLabels: ["公共开放空间比例"], overallScoreDelta: -0.4 }] },
      getCurrentIdentity: () => identity
    });
    expect(result.response).toMatchObject({ type: "answer" });
    expect(result.response.message).toContain("公共开放空间比例");
    expect(result.proposal).toBeUndefined();
  });

  it("uses a versioned JSON-only prompt with all response examples and forbidden implementation fields", () => {
    expect(DECISION_INTENT_PROMPT_VERSION).toBe("decision-intent-v2");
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

  it("serializes planner outcomes with explicit local provenance and keeps them inside the strict request contract", () => {
    const request = parseDecisionAssistantRequest(assistantRequestFixture({
      recentConversation: [{
        turnId: "turn-planner-outcome",
        role: "assistant",
        source: "planner_outcome",
        content: "本地规划结果：当前合法候选没有真实改善全部主要目标。"
      }]
    }));
    const messages = buildDecisionInterpreterMessages(request);
    expect(request.recentConversation[0]).toMatchObject({ source: "planner_outcome" });
    expect(messages[1]).toEqual({
      role: "assistant",
      content: "CoSpace local planner outcome (authoritative local computation, not a provider response): 本地规划结果：当前合法候选没有真实改善全部主要目标。"
    });
  });

  it("accepts a verified local explanation in history before the next provider turn", () => {
    const request = parseDecisionAssistantRequest(assistantRequestFixture({
      recentConversation: [{
        turnId: "turn-local-explanation",
        role: "assistant",
        source: "local_deterministic",
        content: "视觉通透性由本地确定性射线分析计算。"
      }]
    }));
    const messages = buildDecisionInterpreterMessages(request);
    expect(request.recentConversation[0]).toMatchObject({ source: "local_deterministic" });
    expect(messages[1]?.content).toContain("CoSpace verified local explanation");
  });

  it("rejects metric answers that provide no evidence reference", () => {
    const request = assistantRequestFixture();
    expect(() => validateAssistantDecisionSemantics({
      type: "answer",
      message: "当前绿化率为32%。",
      evidenceRefs: [],
      claims: []
    }, request)).toThrow("Decision assistant response references unknown catalog data");
  });

  it("allows every placed object to be protected up to the current canvas capacity", () => {
    const references = Array.from({ length: 80 }, (_, index) => ({
      displayCode: `A${index + 1}`,
      name: `单元${index + 1}`,
      category: "building"
    }));
    const request = assistantRequestFixture({
      semanticContext: { ...assistantRequestFixture().semanticContext, placementCapacity: 234, references }
    });
    const response = parseAssistantDecisionResponse({
      type: "intent",
      message: "保护当前全部单元。",
      executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize", goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary" }],
        regionIds: [], referencedDisplayCodes: [], protectedDisplayCodes: references.map((item) => item.displayCode),
        forbiddenOperations: [], preferredOperations: ["move"], spaceUnitReferences: []
      }
    });
    expect(() => validateAssistantDecisionSemantics(response, request)).not.toThrow();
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

  it("produces bounded schema diagnostics without exposing sensitive field names or values", () => {
    try {
      parseAssistantDecisionResponse({
        type: "answer",
        message: "private model text",
        evidenceRefs: "wrong type",
        claims: [],
        secretToken: "private secret value"
      });
      throw new Error("Expected strict validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      if (!(error instanceof DecisionAssistantValidationError)) throw error;
      expect(error.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ category: "wrong_type", path: "evidenceRefs", expectedType: "array", receivedType: "string" }),
        expect.objectContaining({ category: "unknown_field", path: "redacted", receivedType: "string" })
      ]));
      const serialized = JSON.stringify(error.diagnostics);
      expect(serialized).not.toContain("secretToken");
      expect(serialized).not.toContain("private secret value");
      expect(serialized).not.toContain("private model text");
      expect(error.diagnostics).toHaveLength(2);
    }

    try {
      parseAssistantDecisionResponse({
        type: "answer",
        evidenceRefs: [],
        claims: [{ evidenceId: "ev_dimension_spatial", claimType: "invented" }]
      });
      throw new Error("Expected missing and enum validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      if (!(error instanceof DecisionAssistantValidationError)) throw error;
      expect(error.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ category: "missing_required_field", path: "redacted", expectedType: "string", receivedType: "undefined" }),
        expect.objectContaining({ category: "invalid_enum", path: "claims.0.claimType", expectedType: "enum", receivedType: "string" })
      ]));
    }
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

  it("turns an unavailable formal object reference into a business clarification instead of a runtime validation failure", () => {
    const base = assistantRequestFixture();
    const request = assistantRequestFixture({
      message: "不要动A3。",
      semanticContext: {
        ...base.semanticContext,
        selection: undefined,
        references: base.semanticContext.references.filter((reference) => reference.displayCode !== "A3")
      }
    });
    const response = parseAssistantDecisionResponse({
      type: "intent",
      message: "我会保护A3。",
      executableRequested: false,
      evidenceRefs: [],
      claims: [],
      assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "relative-wind", direction: "increase", priority: "primary" }],
        regionIds: [],
        referencedDisplayCodes: [],
        protectedDisplayCodes: ["A3"],
        forbiddenOperations: ["remove"],
        preferredOperations: ["move"],
        spaceUnitReferences: []
      }
    });
    const clarified = applyMinimalClarificationPolicy(response, request);
    expect(clarified).toMatchObject({ type: "clarification", missingFields: ["displayCode"] });
    expect(validateAssistantDecisionSemantics(clarified, request)).toEqual(clarified);
  });

  it("rejects a model region that conflicts with an explicit viewport-relative anchor", () => {
    const request = assistantRequestFixture({
      message: "帮我优化左下角的绿化率",
      semanticContext: {
        ...assistantRequestFixture().semanticContext,
        regions: [
          ...assistantRequestFixture().semanticContext.regions,
          { regionId: "southwest", label: "西南侧", aliases: ["左下", "西南"] },
          { regionId: "south", label: "南侧", aliases: ["南侧"] }
        ]
      }
    });
    const response = parseAssistantDecisionResponse({
      type: "intent",
      message: "优化南侧绿化率。",
      executableRequested: true,
      evidenceRefs: [],
      claims: [],
      assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "south" }],
        regionIds: ["south"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["add"],
        spaceUnitReferences: []
      }
    });
    try {
      validateAssistantDecisionSemantics(response, request);
      throw new Error("expected spatial anchor validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      expect((error as DecisionAssistantValidationError).issues).toContain("explicit spatial anchor conflicts with model region: southwest");
    }
  });

  it("rejects intents that collapse an explicit unit-type anchor into a generic region", () => {
    const request = parseDecisionAssistantRequest(assistantRequestFixture({ message: "我想改善每个学习与活动空间附近的绿化" }));
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "我将优先改善绿化。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "central" }],
        regionIds: ["central"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["move"],
        spaceUnitReferences: []
      }
    });
    try {
      validateAssistantDecisionSemantics(response, request);
      throw new Error("expected unit-type anchor validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      expect((error as DecisionAssistantValidationError).issues.join(" ")).toContain("unit-type anchor collapsed into a generic region");
    }
    const referenced = parseAssistantDecisionResponse({
      type: "intent", message: "我将优先改善绿化。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary" }],
        regionIds: [],
        referencedDisplayCodes: ["A3"],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["move"],
        spaceUnitReferences: [{ projectCode: "A", name: "学习与活动空间" }]
      }
    });
    expect(() => validateAssistantDecisionSemantics(referenced, request)).not.toThrow();
  });

  it("rejects intents that anchor to a region the user explicitly negated", () => {
    const base = assistantRequestFixture();
    const request = parseDecisionAssistantRequest({
      ...base,
      message: "我要提高正东方向区域的公共空间比例。而不是东南区域",
      semanticContext: {
        ...base.semanticContext,
        regions: [
          ...base.semanticContext.regions,
          { regionId: "east", label: "东侧", aliases: ["东侧", "正东"] },
          { regionId: "southeast", label: "东南侧", aliases: ["东南"] }
        ],
        metricCatalog: [
          ...base.semanticContext.metricCatalog,
          {
            metricId: "public-open-space-ratio", label: "公共开放空间比例", aliases: ["公共空间", "开放空间"],
            valueBasis: "analysis", objectiveKind: "maximize", planningSupport: "actionable",
            verifiedDefinition: "公共开放空间占比。", verifiedCalculationBasis: "按开放网格计算。",
            precisionBoundary: "确定性比较估计。", definitionEvidenceId: "ev_definition_public-open-space-ratio"
          }
        ]
      }
    });
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "我将提高东南区域的公共空间比例。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "public-open-space-ratio", direction: "increase", priority: "primary", regionId: "southeast" }],
        regionIds: ["southeast"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["add"],
        spaceUnitReferences: []
      }
    });
    try {
      validateAssistantDecisionSemantics(response, request);
      throw new Error("expected negated-region validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      expect((error as DecisionAssistantValidationError).issues.join(" ")).toContain("explicitly negated region used: southeast");
    }
    const corrected = parseAssistantDecisionResponse({
      type: "intent", message: "我将提高正东区域的公共空间比例。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "public-open-space-ratio", direction: "increase", priority: "primary", regionId: "east" }],
        regionIds: ["east"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["add"],
        spaceUnitReferences: []
      }
    });
    expect(() => validateAssistantDecisionSemantics(corrected, request)).not.toThrow();
  });

  it("treats negated metric mentions as forbidden instead of required anchors", () => {
    const request = parseDecisionAssistantRequest(assistantRequestFixture({ message: "帮我优化空间效率，但不要绿化" }));
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "我将优先改善空间效率。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "spatial-efficiency", direction: "increase", priority: "primary" }],
        regionIds: [],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove"],
        preferredOperations: ["move"],
        spaceUnitReferences: []
      }
    });
    expect(() => validateAssistantDecisionSemantics(response, request)).not.toThrow();
  });

  it("disambiguates overlapping metric aliases with the longest matched anchor", () => {
    const base = assistantRequestFixture();
    const request = parseDecisionAssistantRequest({
      ...base,
      message: "提高开敞程度",
      semanticContext: {
        ...base.semanticContext,
        metricCatalog: [
          ...base.semanticContext.metricCatalog.map((metric) => metric.metricId === "spatial-efficiency"
            ? { ...metric, aliases: [...metric.aliases, "开敞程度"] }
            : metric),
          {
            metricId: "target-open-cell-ratio", label: "目标区域开敞度", aliases: ["开敞度", "开敞", "拥挤"],
            valueBasis: "geometry", objectiveKind: "maximize", planningSupport: "actionable",
            verifiedDefinition: "目标区域未被占用的网格比例。", verifiedCalculationBasis: "按目标区域空置网格计算。",
            precisionBoundary: "确定性比较估计。", definitionEvidenceId: "ev_definition_target-open-cell-ratio"
          }
        ]
      }
    });
    const compositeOnly = parseAssistantDecisionResponse({
      type: "intent", message: "我将优先改善开敞程度。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "spatial-efficiency", direction: "increase", priority: "primary" }],
        regionIds: [], referencedDisplayCodes: [], protectedDisplayCodes: [],
        forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: []
      }
    });
    expect(() => validateAssistantDecisionSemantics(compositeOnly, request)).not.toThrow();
    const actionableOnly = parseAssistantDecisionResponse({
      type: "intent", message: "我将优先改善目标区域开敞度。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary" }],
        regionIds: [], referencedDisplayCodes: [], protectedDisplayCodes: [],
        forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: []
      }
    });
    try {
      validateAssistantDecisionSemantics(actionableOnly, request);
      throw new Error("expected the longest alias anchor to be required");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      expect((error as DecisionAssistantValidationError).issues.join(" ")).toContain("explicit metric anchor omitted: spatial-efficiency");
    }
  });

  it("rejects intents that omit an explicit display code anchor", () => {
    const request = parseDecisionAssistantRequest(assistantRequestFixture({ message: "旋转 A3" }));
    const response = parseAssistantDecisionResponse({
      type: "intent", message: "我将旋转目标单元。", executableRequested: true,
      evidenceRefs: [], claims: [], assumptions: [],
      intent: {
        mode: "rotate",
        goals: [],
        regionIds: [],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: [],
        preferredOperations: ["rotate"],
        spaceUnitReferences: []
      }
    });
    try {
      validateAssistantDecisionSemantics(response, request);
      throw new Error("expected display code anchor validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DecisionAssistantValidationError);
      expect((error as DecisionAssistantValidationError).issues.join(" ")).toContain("explicit display code anchor omitted: A3");
    }
  });
});
