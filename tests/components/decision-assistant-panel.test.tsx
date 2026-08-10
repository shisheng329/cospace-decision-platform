// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { DecisionAssistantPanel } from "@/features/studio/DecisionAssistantPanel";
import { CandidateReview } from "@/features/studio/CandidateReview";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { JsonProjectRepository } from "@/repositories";

const originalAcceptCandidateOperationAsync = useStudioStore.getState().acceptCandidateOperationAsync;
const originalRefreshCandidateOptionsAsync = useStudioStore.getState().refreshCandidateOptionsAsync;

describe("DecisionAssistantPanel", () => {
  let project: Project;
  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
    useStudioStore.setState({ placedUnits: [], activeLayoutId: undefined, workingRevisionId: undefined, candidate: undefined, candidatePreviewOpen: false, candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined, hoveredCandidateOperationId: undefined, acceptCandidateOperationAsync: originalAcceptCandidateOperationAsync, refreshCandidateOptionsAsync: originalRefreshCandidateOptionsAsync, visibilityProbes: [], activeProbeId: undefined, spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } } });
    useDecisionAssistantStore.setState({
      insights: [], insightStatus: "idle", insightError: undefined,
      proposalInput: "", proposal: undefined, proposalStatus: "idle", proposalError: undefined,
      interpreterMode: "natural", interactionStatus: "idle", assistantResponse: undefined,
      assistantEvidenceCatalog: [], conversation: [], timeline: [], retainedIntent: undefined,
      retainedIntentBaseline: undefined, retainedIntentRequirement: undefined,
      planningContinuation: undefined, planningContinuationBaseline: undefined,
      lastSubmittedInput: undefined, contextualPrompt: undefined,
      destructiveIntentState: undefined, modelUnavailable: false
    });
  });
  afterEach(cleanup);

  function proposal(issues: DecisionProposal["issues"] = []): DecisionProposal {
    return {
      proposalId: issues.length ? "clarification" : "analysis",
      projectId: project.id,
      baseRevisionId: "revision",
      baseLayoutFingerprint: "a".repeat(64),
      baseContextFingerprint: "b".repeat(64),
      userRequirement: issues.length ? "让这里更舒服" : "检查新增单元的影响",
      summary: issues.length ? "需要补充信息后才能形成调整建议。" : "已完成当前布局分析。",
      rationale: "当前布局分析：绿化率 55%。",
      expectedImpacts: [], warnings: [], assumptions: [],
      unresolvedConstraints: issues.map((issue) => issue.message),
      issues,
      operations: [],
      schemaVersion: "1.1.0",
      requestBaseline: { contextFingerprint: "b".repeat(64), layoutFingerprint: "a".repeat(64), analysisSummary: [] }
    };
  }

  it("keeps request draft in the assistant and displays feedback in the panel", () => {
    useDecisionAssistantStore.setState({ insights: [{ insightId: "i1", severity: "info", title: "布局已更新", description: "已刷新", evidence: [], relatedPlacementIds: [] }] });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const input = screen.getByTestId("decision-requirement");
    fireEvent.change(input, { target: { value: "提高中央区域绿化" } });
    expect(useDecisionAssistantStore.getState().proposalInput).toBe("提高中央区域绿化");
    expect(screen.getByTestId("decision-insights")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
  });

  it("renders analysis and clarification as distinct non-Candidate states without duplicate fallback text", () => {
    useDecisionAssistantStore.setState({ proposal: proposal(), proposalStatus: "ready" });
    const { rerender } = render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("decision-assistant-panel")).toHaveAttribute("data-assistant-state", "analysis");
    expect(screen.getByTestId("proposal-analysis")).toHaveTextContent("当前布局分析：绿化率 55%");
    expect(screen.queryByText("未能形成可执行调整")).not.toBeInTheDocument();
    expect(screen.queryByTestId("candidate-review")).not.toBeInTheDocument();

    useDecisionAssistantStore.setState({ proposal: proposal([{ issueId: "intent", kind: "clarification", message: "请明确操作、对象和区域。" }]), proposalStatus: "ready" });
    rerender(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("decision-assistant-panel")).toHaveAttribute("data-assistant-state", "clarification");
    expect(screen.getByTestId("proposal-issues")).toHaveTextContent("请明确操作、对象和区域");
    expect(screen.queryByTestId("proposal-analysis")).not.toBeInTheDocument();
  });

  it("projects one transaction-linked contextual prompt beside the composer", () => {
    useDecisionAssistantStore.setState({
      insights: [{ insightId: "analysis-insight", severity: "info", title: "布局已更新", description: "已刷新", evidence: [], suggestedIntent: "检查新增单元影响", suggestedIntentMode: "analysis", relatedPlacementIds: [] }],
      contextualPrompt: { triggerTransactionId: "transaction-1", text: "检查新增单元影响" }
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByRole("button", { name: "检查新增单元影响" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "查看当前分析" })).not.toBeInTheDocument();
    expect(screen.getByTestId("assistant-local-examples").querySelectorAll("button")).toHaveLength(2);
  });

  it("renders natural-language answer, clarification, retained-intent CTA, evidence, and local examples", () => {
    useDecisionAssistantStore.setState({
      assistantResponse: { type: "answer", message: "环境品质是当前较弱的维度。", evidenceRefs: ["ev_dimension_environment"], claims: [{ evidenceId: "ev_dimension_environment", claimType: "weakness" }] },
      assistantEvidenceCatalog: [{ evidenceId: "ev_dimension_environment", kind: "dimension", label: "环境品质", value: 61.2 }]
    });
    const view = render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-response-answer")).toHaveTextContent("环境品质是当前较弱的维度");
    expect(screen.getByTestId("assistant-evidence")).toHaveTextContent("61.2");
    expect(screen.getByTestId("assistant-local-examples").querySelectorAll("button")).toHaveLength(2);
    fireEvent.click(screen.getAllByTestId("assistant-local-examples")[0].querySelectorAll("button")[0]);
    expect(useDecisionAssistantStore.getState().proposalInput).not.toBe("");

    useDecisionAssistantStore.setState({ assistantResponse: { type: "clarification", message: "你想移动哪个单元？", missingFields: ["displayCode"], assumptions: [] } });
    view.rerender(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-response-clarification")).toHaveTextContent("你想移动哪个单元");

    useDecisionAssistantStore.setState({
      assistantResponse: {
        type: "intent", message: "我将中间理解为中央区域。", executableRequested: false,
        evidenceRefs: [], claims: [], assumptions: [{ description: "中间指中央区域", requiresConfirmation: false }],
        intent: { mode: "optimize", goals: [], regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: [] }
      },
      planningContinuation: {
        continuationId: "planning-grounded-test",
        intent: { mode: "optimize", goals: [], regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: [] },
        sourceRequirement: "中间有点挤",
        goalSet: {
          goalSetId: "grounded-test", primaryGoals: [], secondaryGoals: [], hardConstraints: [], softConstraints: [], protectedDisplayCodes: [], allowedOperations: ["move"], preferredOperations: ["move"], forbiddenOperations: ["remove"], assumptions: [], planningCoverage: [{ metricId: "target-open-cell-ratio", priority: "primary", support: "actionable" }], sourceRequirement: "中间有点挤", metricCatalogRevision: "a".repeat(64)
        },
        feasibility: { feasible: true, allowedStrategies: ["move"], issues: [], alternatives: [] },
        ctaLabel: "生成调整方案"
      }
    });
    view.rerender(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-response-intent")).toHaveTextContent("中央区域");
    expect(screen.getByTestId("assistant-plan-intent")).toBeEnabled();
  });

  it("keeps a completed interpretation and its guarded CTA after an independent layout change", () => {
    const retainedIntent = { mode: "optimize" as const, goals: [], regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove" as const], preferredOperations: ["move" as const], spaceUnitReferences: [] };
    useDecisionAssistantStore.setState({
      interactionStatus: "ready",
      assistantResponse: { type: "intent", message: "我将中间理解为中央区域。", executableRequested: false, evidenceRefs: [], claims: [], assumptions: [], intent: retainedIntent },
      retainedIntent,
      retainedIntentBaseline: { projectId: project.id, workingRevisionId: "revision-before", contextFingerprint: "a".repeat(64), requestId: "request-1" },
      retainedIntentRequirement: "中间有点挤"
    });

    useDecisionAssistantStore.getState().invalidateForLayoutChange();

    expect(useDecisionAssistantStore.getState()).toMatchObject({
      interactionStatus: "idle",
      retainedIntent,
      retainedIntentRequirement: "中间有点挤"
    });
    expect(useDecisionAssistantStore.getState().assistantResponse).toMatchObject({ type: "intent" });
  });

  it("renders one assistant header, a chronological timeline, and a sticky composer", () => {
    useDecisionAssistantStore.setState({
      timeline: [
        { entryId: "user-1", kind: "user", role: "user", content: "中央区域有点挤", createdAt: "2026-08-09T00:00:00.000Z", requestId: "r1" },
        { entryId: "assistant-1", kind: "assistant", role: "assistant", content: "我将它理解为中央区域开敞度目标。", createdAt: "2026-08-09T00:00:01.000Z", requestId: "r1" }
      ]
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getAllByRole("heading", { name: "智能助手" })).toHaveLength(1);
    expect(screen.getByTestId("assistant-conversation-timeline")).toHaveTextContent("中央区域有点挤");
    expect(screen.getByTestId("assistant-conversation-timeline")).toHaveTextContent("我将它理解为中央区域开敞度目标");
    expect(screen.getByTestId("assistant-composer")).toBeInTheDocument();
    expect(screen.queryByTestId("assistant-local-examples")).not.toBeInTheDocument();
  });

  it("projects a persisted active Candidate into an empty new-session timeline without restoring old chat", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidateId = useStudioStore.getState().candidate?.id;
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    await waitFor(() => expect(useDecisionAssistantStore.getState().timeline).toEqual([
      expect.objectContaining({ kind: "resumed-candidate", candidateId })
    ]));
    expect(screen.getByText("你有一组尚未处理的调整方案。")).toBeInTheDocument();
    expect(screen.queryByTestId("assistant-user-message")).not.toBeInTheDocument();
  });

  it("bounds the visible session timeline independently from model history", () => {
    for (let index = 0; index < 105; index += 1) {
      useDecisionAssistantStore.getState().appendCandidateReference(`candidate-${index}`);
    }
    const timeline = useDecisionAssistantStore.getState().timeline;
    expect(timeline).toHaveLength(100);
    expect(timeline[0]?.candidateId).toBe("candidate-5");
  });

  it("shows the compact data notice and requires an explicit basic-parser action", () => {
    useDecisionAssistantStore.setState({ modelUnavailable: true, proposalError: "自然语言助手暂时不可用。" });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: "查看AI数据说明" }));
    expect(screen.getByTestId("assistant-data-notice")).toHaveTextContent("仅发送理解需求所需的方案摘要");
    expect(screen.getByTestId("assistant-use-basic")).toHaveTextContent("使用基础解析");
  });

  it("releases Candidate busy state after an unexpected rejection and links keyboard focus to its Ghost", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const operationId = useStudioStore.getState().candidate?.operations[0]?.operation.id;
    if (!operationId) throw new Error("Expected a Candidate operation");
    useStudioStore.setState({ acceptCandidateOperationAsync: async () => { throw new Error("persist failed"); } });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);

    const accept = screen.getAllByRole("button", { name: "接受此项" })[0];
    fireEvent.focus(accept);
    expect(useStudioStore.getState().hoveredCandidateOperationId).toBe(operationId);
    fireEvent.click(accept);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("本次调整未能保存"));
    expect(accept).toBeEnabled();
    fireEvent.blur(accept, { relatedTarget: null });
    expect(useStudioStore.getState().hoveredCandidateOperationId).toBeUndefined();
  });

  it("hides stale option metrics and adoption controls until remaining recommendations are refreshed", () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const current = useStudioStore.getState().candidate;
    const operation = current?.operations[0]?.operation;
    if (!current || !operation) throw new Error("Expected a Candidate operation");
    useStudioStore.setState({
      candidate: {
        ...current,
        baseContextFingerprint: "b".repeat(64),
        options: [{
          optionId: "option-stale",
          title: "方案 A",
          operationIds: [operation.id],
          rank: 1,
          recommended: true,
          evaluationRevisionId: "older-revision",
          evaluationContextFingerprint: "a".repeat(64),
          goalSatisfaction: [{ goalId: "green", metricId: "green-ratio", label: "绿化率", valueBasis: "raw", scope: "global", unit: "%", before: 20, after: 30, delta: 10, normalizedDelta: 0.1, satisfied: true, tradeoff: false }],
          overallScoreDelta: 1,
          summary: "绿化率提高 10 个百分点"
        }]
      },
      candidateRefreshStatus: "refreshing"
    });
    render(<LocaleProvider><CandidateReview project={project} /></LocaleProvider>);
    expect(screen.getByTestId("candidate-refresh-required")).toHaveTextContent("正在根据最新方案更新剩余建议");
    expect(screen.queryByText("绿化率提高 10 个百分点")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "等待重新计算" })).toBeDisabled();
  });
});
