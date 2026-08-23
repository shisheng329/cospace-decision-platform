import { describe, expect, it, vi } from "vitest";
import type { DecisionContext } from "@/domain/decision";
import { LocalDecisionProvider } from "@/engines/decision-engine/local-provider";
import { classifyLocalDecisionIntent } from "@/engines/decision-engine/intent-classifier";
import { canonicalSerialize, fingerprintDecisionContext } from "@/engines/decision-engine/fingerprint";
import { JsonProjectRepository } from "@/repositories";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { buildDecisionAssistantSemanticContext } from "@/engines/decision-engine/semantic-context";
import { LocalDecisionLanguageInterpreter } from "@/engines/decision-engine/local-language-interpreter";
import { assistantRequestFixture } from "./fixtures/decision-assistant";
import { decisionContextFixture as context } from "./fixtures/decision-context";
import { routeLocalConversationTurn } from "@/engines/decision-engine/conversation-router";
import { resolveExplicitSpatialAnchor, resolveNegatedSpatialAnchorRegionIds } from "@/engines/decision-engine/spatial-direction";
import { parseDecisionAssistantRequest } from "@/engines/decision-engine/assistant-schema";

describe("decision engine", () => {
  it("uses canonical serialization and async SHA-256 consistently", async () => {
    const first = await fingerprintDecisionContext(context());
    const second = await fingerprintDecisionContext({ ...context(), placements: [...context().placements] });
    expect(first).toBe(second);
    expect(canonicalSerialize({ b: 2, a: 1 })).toBe(canonicalSerialize({ a: 1, b: 2 }));
  });

  it("changes fingerprint for every decision-relevant context field", async () => {
    const base = context();
    const changes: Partial<DecisionContext>[] = [
      { selectedPlacementId: undefined },
      { selectedSpaceUnitId: undefined },
      { spatialAnalysisParameters: { ...base.spatialAnalysisParameters, sunlight: { azimuthDeg: 180, elevationDeg: 42 } } },
      { spatialAnalysisParameters: { ...base.spatialAnalysisParameters, wind: { directionDeg: 90, referenceSpeed: 4 } } },
      { activeVisibilityProbe: { ...base.activeVisibilityProbe!, headingDeg: 180 } },
      { allowedOperations: ["add"] },
      { analysisResults: [{ ...base.analysisResults[0], inputFingerprint: "analysis-input-2" }] }
    ];
    const original = await fingerprintDecisionContext(base);
    for (const change of changes) expect(await fingerprintDecisionContext({ ...base, ...change })).not.toBe(original);
  });

  it("canonicalizes set-like context collections while preserving semantic sequences", async () => {
    const base = context();
    const targetRegions = base.targetRegions?.slice().reverse().map((region) => ({ ...region, aliases: [...region.aliases].reverse(), cells: [...region.cells].reverse() }));
    const metricCatalog = [...base.metricCatalog].reverse().map((metric) => ({ ...metric, aliases: [...metric.aliases].reverse() }));
    const evaluation = base.evaluation ? { ...base.evaluation, dimensions: [...base.evaluation.dimensions].reverse().map((dimension) => ({ ...dimension, indicators: [...dimension.indicators].reverse() })) } : undefined;
    const analysisResults = [...base.analysisResults].reverse().map((result) => ({ ...result, cells: result.cells ? [...result.cells].reverse() : undefined }));
    const reversedSets: DecisionContext = {
      ...base,
      targetRegions,
      metricCatalog,
      evaluation,
      analysisResults
    };
    const baselineHash = await fingerprintDecisionContext(base);
    expect(await fingerprintDecisionContext({ ...base, targetRegions })).toBe(baselineHash);
    expect(await fingerprintDecisionContext({ ...base, metricCatalog })).toBe(baselineHash);
    expect(await fingerprintDecisionContext({ ...base, evaluation })).toBe(baselineHash);
    expect(await fingerprintDecisionContext({ ...base, analysisResults })).toBe(baselineHash);
    expect(await fingerprintDecisionContext(reversedSets)).toBe(await fingerprintDecisionContext(base));

    const reversedOperations = [...base.allowedOperations].reverse();
    expect(await fingerprintDecisionContext({ ...base, allowedOperations: reversedOperations })).toBe(await fingerprintDecisionContext(base));
  });

  it("does not use request metadata in deterministic proposal content", async () => {
    const provider = new LocalDecisionProvider();
    const make = (requestId: string, requestedAt: string) => provider.generate({
      requestId,
      requestedAt,
      signal: new AbortController().signal,
      input: { context: context(), normalizedRequirement: "提高绿化" }
    });
    const first = await make("request-a", "2026-01-01T00:00:00.000Z");
    const second = await make("request-b", "2027-01-01T00:00:00.000Z");
    expect(first.operations.map((item) => item.operation)).toEqual(second.operations.map((item) => item.operation));
    expect(first.summary).toBe(second.summary);
  });

  it("only generates remove for explicit removal intent", async () => {
    const provider = new LocalDecisionProvider();
    const generic = await provider.generate({ requestId: "1", requestedAt: "now", signal: new AbortController().signal, input: { context: context(), normalizedRequirement: "优化绿化" } });
    expect(generic.operations.some((item) => item.operation.kind === "remove")).toBe(false);
    const explicit = await provider.generate({ requestId: "2", requestedAt: "now", signal: new AbortController().signal, input: { context: context(), normalizedRequirement: "删除 A1" } });
    expect(explicit.operations[0]?.operation.kind).toBe("remove");
  });

  it("routes analysis, explicit operations, green optimization and unknown input without a generic move fallback", async () => {
    expect(classifyLocalDecisionIntent("假设删除 A1，分析日照影响").kind).toBe("analysis");
    expect(classifyLocalDecisionIntent("移动 A1 到中央区域").kind).toBe("move");
    expect(classifyLocalDecisionIntent("提高中央区域绿化").kind).toBe("green-optimize");
    expect(classifyLocalDecisionIntent("让这里更舒服").kind).toBe("clarification");

    const provider = new LocalDecisionProvider();
    const generate = (requirement: string) => provider.generate({
      requestId: requirement,
      requestedAt: "now",
      signal: new AbortController().signal,
      input: { context: context(), normalizedRequirement: requirement }
    });

    const analysis = await generate("检查新增单元对绿化、日照和通行空间的影响");
    expect(analysis.operations).toEqual([]);
    expect(analysis.issues).toEqual([]);
    expect(analysis.rationale).toContain("绿化率");

    const hypotheticalRemoval = await generate("假设删除 A1，分析影响");
    expect(hypotheticalRemoval.operations).toEqual([]);
    expect(hypotheticalRemoval.issues).toEqual([]);

    const unknown = await generate("让这里更舒服");
    expect(unknown.operations).toEqual([]);
    expect(unknown.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "clarification" })]));
    expect(unknown.issues[0]?.message).toContain("提高中央区域绿化");

    const incompleteMove = await generate("移动 A1");
    expect(incompleteMove.operations).toEqual([]);
    expect(incompleteMove.issues).toEqual(expect.arrayContaining([expect.objectContaining({ issueId: "move-destination" })]));

    const move = await generate("移动 A1 到中央区域");
    expect(move.operations[0]?.operation.kind).toBe("move");
    const rotate = await generate("旋转 A1");
    expect(rotate.operations[0]?.operation.kind).toBe("rotate");
    const remove = await generate("删除 A1");
    expect(remove.operations[0]?.operation.kind).toBe("remove");

    const green = await generate("提高中央区域绿化");
    expect(green.operations[0]?.operation.kind).toBe("add");
    expect(green.operations.some((item) => item.operation.kind === "move")).toBe(false);

    const building = { id: "building-1", name: { zh: "教学楼", en: "Teaching building" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 12, rotatable: true, metrics: { greenRatio: 0 }, supportedSimulationLayers: ["sunlight"] };
    const greenWithBuildingSelected = await provider.generate({ requestId: "green-building-selected", requestedAt: "now", signal: new AbortController().signal, input: { context: context({ availableSpaceUnits: [...context().availableSpaceUnits, building], selectedSpaceUnitId: building.id }), normalizedRequirement: "提高中央区域绿化" } });
    const greenOperation = greenWithBuildingSelected.operations[0]?.operation;
    expect(greenOperation?.kind).toBe("add");
    if (greenOperation?.kind === "add") expect(greenOperation.placement.spaceUnitId).toBe("landscape-1");
  });

  it("stops before producing a result when cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(new LocalDecisionProvider().generate({
      requestId: "cancelled",
      requestedAt: "now",
      signal: controller.signal,
      input: { context: context(), normalizedRequirement: "提高绿化" }
    })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("builds context from real project data and waits for a fingerprint", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-test" });
    expect(result.context.projectId).toBe(project.id);
    expect(result.context.grid.surfaceRevision).toMatch(/^[0-9a-f]{64}$/);
    expect(result.contextFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.context.spatialAnalysisParameters.visibility.defaultEyeHeightM).toBe(1.6);
    expect(result.context.metricCatalog).toEqual(expect.arrayContaining([
      expect.objectContaining({ metricId: "public-open-space-ratio", objectiveKind: "toward-target", valueBasis: "raw" })
    ]));
    const semanticContext = buildDecisionAssistantSemanticContext({ project, context: result.context, locale: "zh" });
    expect(semanticContext.placementCapacity).toBe(project.grid.rows * project.grid.cols);
    expect(() => parseDecisionAssistantRequest({
      projectId: project.id,
      workingRevisionId: "revision-test",
      contextFingerprint: result.contextFingerprint,
      turnId: "assistant-turn-real-project",
      requestId: "assistant-request-real-project",
      message: "请帮我优化服务可达性，不要移动、删除或旋转任何景观单元，也不要新增景观单元。",
      recentConversation: [],
      semanticContext
    })).not.toThrow();
    expect(semanticContext.metricCatalog).toEqual(expect.arrayContaining([
      expect.objectContaining({ metricId: "public-open-space-ratio", aliases: expect.arrayContaining(["公共空间比例"]), verifiedCalculationBasis: expect.any(String), definitionEvidenceId: "ev_definition_public-open-space-ratio" })
    ]));
    expect(semanticContext.metricCatalog.filter((metric) => metric.formulaId)).toHaveLength(12);
    const grounded = routeLocalConversationTurn({ message: "视觉通透性是怎么计算的？", semanticContext });
    expect(grounded).toMatchObject({ resolved: true, response: { type: "answer", evidenceRefs: expect.arrayContaining(["ev_definition_visual-permeability"]) } });
    if (!grounded.resolved) throw new Error("grounded route missing");
    expect(grounded.response.message).toContain("72条射线");
  });

  it("does not hijack change or trade-off questions into repeated metric definitions", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-route-change" });
    const semanticContext = buildDecisionAssistantSemanticContext({ project, context: result.context, locale: "zh" });

    const changeAnswer = routeLocalConversationTurn({
      message: "为什么我提升了视觉通透性但是整体布局方案的综合得分降低了，哪个参数需要提升",
      semanticContext
    });
    expect(changeAnswer).toMatchObject({ resolved: true, turnIntent: "explanation_question" });
    if (!changeAnswer.resolved) throw new Error("change route missing");
    expect(changeAnswer.response.message).toContain("按规则权重汇总");
    expect(changeAnswer.response.message).not.toContain("72条射线");

    const firstDefinition = routeLocalConversationTurn({ message: "视觉通透性是怎么计算的？", semanticContext });
    if (!firstDefinition.resolved) throw new Error("definition route missing");
    const repeatedAgain = routeLocalConversationTurn({ message: "视觉通透性是怎么计算的？", semanticContext });
    if (!repeatedAgain.resolved) throw new Error("definition route missing");
    expect(repeatedAgain.response.message).toContain("与上一次说明相同");
    expect(repeatedAgain.response.message).not.toContain("72条射线");

    const hijackAttempt = routeLocalConversationTurn({
      message: "为什么你移动的是正下方即正南方向，但是当前我感觉我的视点位置视线才是真正受阻的，我希望调整我视点处的视觉通透性",
      semanticContext
    });
    expect(hijackAttempt.resolved).toBe(false);
  });

  it("answers candidate decision questions with local observations before metric definitions", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-route-candidate" });
    const semanticContext = buildDecisionAssistantSemanticContext({ project, context: result.context, locale: "zh" });
    const routed = routeLocalConversationTurn({
      message: "为什么方案 A 更好？",
      semanticContext,
      activeCandidate: {
        options: [{
          optionId: "option-a", title: "方案 A", recommended: true,
          primaryGoalLabels: ["改善视觉通透性"], overallScoreDelta: -1.2,
          observations: [{ metricId: "visual-permeability", label: "视觉通透性", before: 16.5, after: 18.4, delta: 1.9, unit: "分" }]
        }]
      }
    });
    expect(routed).toMatchObject({ resolved: true, turnIntent: "explanation_question" });
    if (!routed.resolved) throw new Error("candidate route missing");
    expect(routed.response.message).toContain("方案 A");
    expect(routed.response.message).toContain("16.5");
    expect(routed.response.message).toContain("18.4");
    expect(routed.response.message).not.toContain("72条射线");
  });

  it("fails closed when Web Crypto is unavailable", async () => {
    vi.stubGlobal("crypto", { subtle: undefined });
    await expect(fingerprintDecisionContext(context())).rejects.toThrow("DECISION_FINGERPRINT_UNAVAILABLE");
    vi.unstubAllGlobals();
  });

  it("anchors affirmative directions and ignores negated direction mentions", () => {
    expect(resolveExplicitSpatialAnchor("我要提高正东方向区域的公共空间比例。而不是东南区域")?.regionId).toBe("east");
    expect(resolveExplicitSpatialAnchor("我说的是正东区域不是东南区域")?.regionId).toBe("east");
    expect(resolveExplicitSpatialAnchor("提高西南区域绿化")?.regionId).toBe("southwest");
    expect(resolveExplicitSpatialAnchor("不要东南区域，其他地方都行")).toBeUndefined();
    expect(resolveNegatedSpatialAnchorRegionIds("我要提高正东方向区域的公共空间比例。而不是东南区域")).toEqual(["southeast"]);
    expect(resolveNegatedSpatialAnchorRegionIds("我说的是正东区域不是东南区域")).toEqual(["southeast"]);
    expect(resolveNegatedSpatialAnchorRegionIds("提高西南区域绿化")).toEqual([]);
  });

  it("routes metric definitions by the actually matched alias and blocks single-character aliases", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-match-metric" });
    const semanticContext = buildDecisionAssistantSemanticContext({ project, context: result.context, locale: "zh" });
    const openness = routeLocalConversationTurn({ message: "开敞程度是什么意思？", semanticContext });
    expect(openness.resolved).toBe(true);
    if (!openness.resolved) throw new Error("openness route missing");
    expect(openness.response.type).toBe("answer");
    if (openness.response.type === "answer") expect(openness.response.message).toContain("空间效率");
    const risk = routeLocalConversationTurn({ message: "什么是风险？", semanticContext });
    expect(risk.resolved).toBe(false);
  });

  it("answers composite metric definitions with real structure and localized units", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-composite-defs" });
    const semanticContext = buildDecisionAssistantSemanticContext({ project, context: result.context, locale: "zh" });

    const overall = routeLocalConversationTurn({ message: "综合评分是什么", semanticContext });
    expect(overall.resolved).toBe(true);
    if (!overall.resolved || overall.response.type !== "answer") throw new Error("overall route missing");
    expect(overall.response.message).toContain("加权");
    expect(overall.response.message).not.toContain("尚无已验证的详细定义");

    const openness = routeLocalConversationTurn({ message: "目标区域开敞度是什么", semanticContext });
    expect(openness.resolved).toBe(true);
    if (!openness.resolved || openness.response.type !== "answer") throw new Error("openness route missing");
    expect(openness.response.message).toContain("比例");

    const wind = routeLocalConversationTurn({ message: "通风条件是什么", semanticContext });
    expect(wind.resolved).toBe(true);
    if (!wind.resolved || wind.response.type !== "answer") throw new Error("wind route missing");
    expect(wind.response.message).toContain("通风条件");
    expect(wind.response.message).not.toContain("relative");

    const indicatorAsk = routeLocalConversationTurn({ message: "哪个指标目前最低？", semanticContext });
    expect(indicatorAsk.resolved).toBe(true);
    if (!indicatorAsk.resolved || indicatorAsk.response.type !== "answer") throw new Error("indicator route missing");
    expect(indicatorAsk.response.message).toContain("指标");
  });

  it("uses the shared local answer, clarification and intent contract", async () => {
    const interpreter = new LocalDecisionLanguageInterpreter();
    const signal = new AbortController().signal;
    await expect(interpreter.interpret(assistantRequestFixture({ message: "你能帮我做什么？" }), signal)).resolves.toMatchObject({ type: "answer" });
    await expect(interpreter.interpret(assistantRequestFixture({ message: "移动 Z99 到中央区域" }), signal)).resolves.toMatchObject({ type: "clarification" });
    await expect(interpreter.interpret(assistantRequestFixture({ message: "帮我改善绿化" }), signal)).resolves.toMatchObject({
      type: "intent",
      intent: { mode: "optimize", goals: [expect.objectContaining({ metricId: "green-ratio" })] }
    });
    const protectedLandscape = await interpreter.interpret(assistantRequestFixture({
      message: "帮我改善绿化，不要动任何景观单元",
      semanticContext: {
        ...assistantRequestFixture().semanticContext,
        references: [
          { displayCode: "A3", name: "学习与活动空间", category: "building" },
          { displayCode: "G1", name: "绿地", category: "landscape" }
        ]
      }
    }), signal);
    expect(protectedLandscape).toMatchObject({
      type: "intent",
      intent: { protectedDisplayCodes: ["G1"] }
    });
  });

  it("handles vague local requests with concrete guidance instead of generic rejections", async () => {
    const interpreter = new LocalDecisionLanguageInterpreter();
    const signal = new AbortController().signal;
    await expect(interpreter.interpret(assistantRequestFixture({ message: "帮我看看" }), signal)).resolves.toMatchObject({ type: "answer" });
    const vague = await interpreter.interpret(assistantRequestFixture({ message: "呃……" }), signal);
    expect(vague).toMatchObject({ type: "clarification" });
    if (vague.type === "clarification") expect(vague.message).toContain("例如");
    await expect(interpreter.interpret(assistantRequestFixture({ message: "移动 A3 到中央区域" }), signal)).resolves.toMatchObject({ type: "intent", executableRequested: true });
    await expect(interpreter.interpret(assistantRequestFixture({ message: "提高绿化率" }), signal)).resolves.toMatchObject({
      type: "intent",
      executableRequested: true,
      intent: { mode: "optimize", goals: [expect.objectContaining({ metricId: "green-ratio" })] }
    });
  });
});
