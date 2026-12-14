// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import { DECISION_INTENT_PROMPT_VERSION } from "@/domain/decision-assistant";
import { runtimeError } from "@/engines/decision-engine/runtime-error";
import type { DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { DecisionAssistantPanel } from "@/features/studio/DecisionAssistantPanel";
import { CandidateReview } from "@/features/studio/CandidateReview";
import { setCandidateOperationStatus } from "@/engines/candidate-layout-engine";
import { recoveryActionsForFailure, useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useRuntimeFailureStore } from "@/features/studio/runtime-failure-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { JsonProjectRepository } from "@/repositories";
import { activateAgent, commitAssistantLifecycleTurn, getCurrentGoalSetVersion, resetAgentBridgeForTest } from "@/features/studio/agent-runtime-bridge";
import { decisionContextFixture } from "../fixtures/decision-context";
import type { AssistantDecisionResponse } from "@/domain/decision-assistant";

const originalAcceptCandidateOperationAsync = useStudioStore.getState().acceptCandidateOperationAsync;
const originalRefreshCandidateOptionsAsync = useStudioStore.getState().refreshCandidateOptionsAsync;

function failedTurn(turnId: string, requestId: string, message: string, error: ReturnType<typeof runtimeError>, recoveryState: "failed" | "retrying" | "local_fallback_running" | "stale") {
  return { turnId, requestId, message, failureKey: `assistant_turn:${turnId}`, runtimeError: error.snapshot(), recoveryState };
}

describe("DecisionAssistantPanel", () => {
  let project: Project;
  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
    resetAgentBridgeForTest();
    useRuntimeFailureStore.getState().clearAll();
    useStudioStore.setState({ placedUnits: [], activeLayoutId: undefined, workingRevisionId: undefined, candidate: undefined, candidatePreviewOpen: false, candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined, candidatePlanningGate: undefined, hoveredCandidateOperationId: undefined, acceptCandidateOperationAsync: originalAcceptCandidateOperationAsync, refreshCandidateOptionsAsync: originalRefreshCandidateOptionsAsync, visibilityProbes: [], activeProbeId: undefined, spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } } });
    useDecisionAssistantStore.setState({
      insights: [], insightStatus: "idle", insightError: undefined,
      proposalInput: "", proposal: undefined, proposalStatus: "idle", proposalError: undefined,
      interactionStatus: "idle", assistantResponse: undefined,
      assistantEvidenceCatalog: [], conversation: [], timeline: [], retainedIntent: undefined,
      retainedIntentBaseline: undefined, retainedIntentRequirement: undefined,
      planningContinuation: undefined, planningContinuationBaseline: undefined,
      failedTurn: undefined, recoveryState: "idle", contextualPrompt: undefined,
      destructiveIntentState: undefined, modelUnavailable: false
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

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

  function goalIntentResponse(): AssistantDecisionResponse {
    return {
      type: "intent",
      message: "优化",
      executableRequested: false,
      evidenceRefs: [],
      claims: [],
      assumptions: [],
      intent: {
        mode: "optimize",
        goals: [{ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary" }],
        regionIds: [],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: [],
        preferredOperations: [],
        spaceUnitReferences: []
      }
    };
  }

  async function seedActiveGoal(designId?: string) {
    activateAgent(project.id, designId);
    const context = decisionContextFixture();
    return commitAssistantLifecycleTurn({
      turnId: "seed-turn",
      message: "优化",
      response: goalIntentResponse(),
      context,
      contextFingerprint: "fp-1"
    });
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

  it("does not let an older completed Candidate hide a newer Proposal with the same requirement", () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const completed = useStudioStore.getState().candidate;
    if (!completed) throw new Error("Expected a Candidate");
    const older = { ...proposal([{ issueId: "old", kind: "clarification", message: "旧建议" }]), proposalId: "proposal-old", userRequirement: "同一需求" };
    const newer = { ...proposal([{ issueId: "new", kind: "infeasible", message: "新规划没有满足全部目标的安全方案" }]), proposalId: "proposal-new", userRequirement: "同一需求" };
    useStudioStore.setState({
      candidate: { ...completed, status: "rejected", source: "ai", decisionProposalSnapshot: older }
    });

    render(<LocaleProvider><CandidateReview project={project} proposal={newer} /></LocaleProvider>);

    expect(screen.getByTestId("proposal-issues")).toHaveTextContent("新规划没有满足全部目标的安全方案");
    expect(screen.queryByTestId("candidate-completion-summary")).not.toBeInTheDocument();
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
          goalSetId: "grounded-test", primaryGoals: [], secondaryGoals: [], hardConstraints: [], softConstraints: [], protectedDisplayCodes: [], allowedOperations: ["move"], preferredOperations: ["move"], forbiddenOperations: ["remove"], assumptions: [], planningCoverage: [{ goalId: "goal-open", sourceMeaning: "中间有点挤", metricId: "target-open-cell-ratio", label: "开敞度", priority: "primary", scope: "global", support: "drives-planning" }], coverageCompleteness: "complete", sourceRequirement: "中间有点挤", metricCatalogRevision: "a".repeat(64)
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

  it("renders an active Candidate as read-only while a new Assistant turn is pending", () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidateId = useStudioStore.getState().candidate?.id;
    expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-ui")).toBeTruthy();
    render(<LocaleProvider><CandidateReview project={project} /></LocaleProvider>);
    expect(screen.getByTestId("candidate-planning-lock")).toHaveTextContent("当前建议已暂时锁定");
    screen.getAllByRole("button", { name: /接受此项|接受全部|放弃剩余|放弃这些方案/ }).forEach((button) => expect(button).toBeDisabled());
    expect(useStudioStore.getState().candidate?.id).toBe(candidateId);
  });

  it("closes the canvas preview overlay when chatting over a partially-consumed candidate", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const demo = useStudioStore.getState().candidate;
    if (!demo) throw new Error("demo candidate missing");
    const acceptedOperationId = demo.operations[0]?.operation.id;
    if (!acceptedOperationId) throw new Error("demo candidate has no operations");
    const partiallyAccepted = setCandidateOperationStatus(demo, acceptedOperationId, "accepted");
    useStudioStore.setState({ candidate: { ...partiallyAccepted, status: "partially_accepted" }, candidatePreviewOpen: true, canvasInteractionMode: "candidate_review" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { requestId: string };
      return new Response(JSON.stringify({
        requestId: request.requestId,
        promptVersion: DECISION_INTENT_PROMPT_VERSION,
        response: { type: "answer", message: "好的。", evidenceRefs: [], claims: [] }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(useStudioStore.getState().candidatePreviewOpen).toBe(true);

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "视觉通透性现在是多少分？" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(useStudioStore.getState().candidatePreviewOpen).toBe(false), { timeout: 20_000 });
    // Let the in-flight turn settle inside this test so its completion cannot
    // leak a failedTurn into the next test after fetch is unstubbed.
    await waitFor(() => expect(useDecisionAssistantStore.getState().interactionStatus).toBe("ready"), { timeout: 20_000 });
    expect(useStudioStore.getState().candidate).toBeDefined();
  }, 30_000);

  it("renders a stale replacement as regenerate-or-cancel and never exposes the obsolete confirm action", () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate!;
    const snapshot = { ...proposal(), schemaVersion: "1.3.0" as const, proposalId: "stale-replacement", summary: "Latest goal snapshot" };
    useStudioStore.setState({
      candidatePlanningGate: {
        phase: "replacement_stale",
        gateId: "replacement-stale-ui",
        replacementGeneration: 7,
        candidateId: candidate.id,
        expectedCandidateUpdatedAt: candidate.updatedAt,
        expectedCandidateBaseRevisionId: candidate.baseRevisionId,
        expectedCandidateContextFingerprint: candidate.baseContextFingerprint ?? "b".repeat(64),
        workingRevisionId: candidate.baseRevisionId,
        contextFingerprint: candidate.baseContextFingerprint ?? "b".repeat(64),
        proposalSnapshot: snapshot
      }
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("candidate-replacement-choice")).toHaveAttribute("data-gate-phase", "replacement_stale");
    expect(screen.getByRole("button", { name: "基于最新方案重新生成" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "继续当前建议" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "按最新目标替换建议" })).not.toBeInTheDocument();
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
    useDecisionAssistantStore.setState({
      modelUnavailable: true,
      proposalError: "自然语言助手暂时不可用。",
      failedTurn: failedTurn("turn-1", "request-1", "改善绿化", runtimeError("transport", "network", { requestId: "request-1", turnId: "turn-1" }), "failed"),
      recoveryState: "failed"
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: "查看AI数据说明" }));
    expect(screen.getByTestId("assistant-data-notice")).toHaveTextContent("仅发送理解需求所需的方案摘要");
    expect(screen.getByTestId("assistant-use-basic")).toHaveTextContent("使用基础解析");
    expect(screen.getByTestId("assistant-retry")).toHaveTextContent("重试");
    expect(screen.queryByText("基础模式")).not.toBeInTheDocument();
  });

  it("uses local parsing for only the failed turn and returns the next turn to the model without duplicating the user bubble", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    let remoteCalls = 0;
    const remoteFetch = vi.fn<typeof fetch>(async (_url, init) => {
      remoteCalls += 1;
      const request = JSON.parse(String(init?.body));
      if (remoteCalls === 1) {
        return new Response(JSON.stringify({ error: { code: "network", message: "自然语言助手暂时不可用。" } }), { status: 503, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        requestId: request.requestId,
        promptVersion: DECISION_INTENT_PROMPT_VERSION,
        response: { type: "answer", message: "建议先检查中央区域的可用空地。", evidenceRefs: [], claims: [] }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", remoteFetch);
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "帮我改善中央区域绿化" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(screen.getByTestId("assistant-use-basic")).toBeInTheDocument(), { timeout: 10_000 });
    expect(remoteFetch).toHaveBeenCalledTimes(1);
    expect(useDecisionAssistantStore.getState().failedTurn).toMatchObject({
      message: "帮我改善中央区域绿化",
      recoveryState: "failed"
    });
    expect(useDecisionAssistantStore.getState().conversation).toEqual([]);
    expect(screen.getAllByTestId("assistant-user-message")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("assistant-use-basic"));
    await waitFor(() => expect(useDecisionAssistantStore.getState().conversation).toHaveLength(2), { timeout: 20_000 });
    expect(screen.getAllByTestId("assistant-user-message")).toHaveLength(1);
    expect(remoteFetch).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "接下来先看哪些地方？" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(remoteFetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("建议先检查中央区域的可用空地。")).toBeInTheDocument());
    expect(screen.getAllByTestId("assistant-user-message")).toHaveLength(2);
    expect(useDecisionAssistantStore.getState().conversation.map((message) => message.content)).toEqual(expect.arrayContaining([
      "帮我改善中央区域绿化",
      "接下来先看哪些地方？"
    ]));
    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "但是别动A3" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(screen.getByTestId("assistant-response-clarification")).toHaveTextContent("找不到单元 A3"));
    expect(remoteFetch).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId("assistant-user-message")).toHaveLength(3);
  }, 20_000);

  it("keeps an infeasible planner outcome as local provenance for the next question without creating failure state", async () => {
    useStudioStore.getState().setInitialLayout(project, [{ id: "locked-central-building", spaceUnitId: "arch-study-knowledge", row: 5, col: 5, rotationDeg: 0, locked: true, instanceNumber: 1 }]);
    const requests: Array<Record<string, unknown>> = [];
    const providerIntent = {
      type: "intent" as const,
      message: "我会优化中央区域的开敞度并生成方案。",
      executableRequested: true,
      evidenceRefs: [],
      claims: [],
      assumptions: [],
      intent: {
        mode: "optimize" as const,
        goals: [{ metricId: "target-open-cell-ratio", direction: "increase" as const, priority: "primary" as const, regionId: "central" }],
        regionIds: ["central"],
        referencedDisplayCodes: [],
        protectedDisplayCodes: [],
        forbiddenOperations: ["remove" as const],
        preferredOperations: ["move" as const],
        spaceUnitReferences: []
      }
    };
    const remoteFetch = vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push(request);
      const response = requests.length === 1
        ? providerIntent
        : requests.length === 2
          ? { type: "answer", message: "因为本地规划器没有找到能真实改善主要目标的安全候选。", evidenceRefs: [], claims: [] }
          : {
              type: "intent",
              message: "这次只优化中央区域绿化。",
              executableRequested: true,
              evidenceRefs: [],
              claims: [],
              assumptions: [],
              intent: {
                mode: "optimize",
                goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "central" }],
                regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [],
                forbiddenOperations: ["remove"], preferredOperations: ["add"], spaceUnitReferences: []
              }
            };
      return new Response(JSON.stringify({
        requestId: request.requestId,
        promptVersion: DECISION_INTENT_PROMPT_VERSION,
        response
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", remoteFetch);
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "优化中央区域开敞度并给我方案" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(useDecisionAssistantStore.getState().proposal?.issues.some((issue) => issue.issueId === "no-goal-satisfying-option")).toBe(true), { timeout: 20_000 });

    const infeasibleState = useDecisionAssistantStore.getState();
    expect(infeasibleState.assistantResponse).toEqual(providerIntent);
    expect(infeasibleState.proposal?.operations).toEqual([]);
    expect(infeasibleState.failedTurn).toBeUndefined();
    expect(Object.keys(useRuntimeFailureStore.getState().failures)).toHaveLength(0);
    expect(infeasibleState.conversation.at(-1)).toMatchObject({ role: "assistant", source: "planner_outcome", content: expect.stringContaining("本地规划结果") });
    const outcomeEntry = infeasibleState.timeline.find((entry) => entry.source === "planner_outcome");
    expect(outcomeEntry).toMatchObject({ content: expect.stringContaining("主要目标"), providerResponse: providerIntent });
    expect(screen.getByTestId("proposal-issues")).toHaveTextContent("当前合法候选没有真实改善全部主要目标");

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "为什么没有方案？" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(screen.getByText("因为本地规划器没有找到能真实改善主要目标的安全候选。")).toBeInTheDocument(), { timeout: 20_000 });

    expect(remoteFetch).toHaveBeenCalledTimes(2);
    expect(requests[1]?.recentConversation).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "assistant", source: "planner_outcome", content: expect.stringContaining("本地规划结果") })
    ]));
    expect(useDecisionAssistantStore.getState().proposal).toBeUndefined();
    expect(useDecisionAssistantStore.getState().timeline.some((entry) => entry.source === "planner_outcome")).toBe(true);

    fireEvent.change(screen.getByTestId("decision-requirement"), { target: { value: "那只优化绿化" } });
    fireEvent.click(screen.getByTestId("decision-generate"));
    await waitFor(() => expect(useDecisionAssistantStore.getState().proposal?.operations.length).toBeGreaterThan(0), { timeout: 20_000 });
    const revisedState = useDecisionAssistantStore.getState();
    expect(remoteFetch).toHaveBeenCalledTimes(3);
    expect(new Set(requests.map((request) => request.requestId)).size).toBe(3);
    expect(revisedState.proposal?.groundedGoalSet?.planningCoverage.filter((coverage) => coverage.priority === "primary").map((coverage) => coverage.metricId)).toEqual(["green-ratio"]);
    expect(revisedState.failedTurn).toBeUndefined();
    expect(revisedState.proposal?.proposalId).not.toBe(infeasibleState.proposal?.proposalId);
  }, 30_000);

  it("offers current-layout regeneration but no local fallback for stale context", () => {
    useDecisionAssistantStore.setState({
      failedTurn: failedTurn("turn-stale", "request-stale", "改善绿化", runtimeError("stale", "stale_context", { requestId: "request-stale", turnId: "turn-stale" }), "stale"),
      recoveryState: "stale",
      proposalError: "方案已更新，请重新生成建议。"
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-regenerate-current")).toBeInTheDocument();
    expect(screen.queryByTestId("assistant-use-basic")).not.toBeInTheDocument();
  });

  it("uses one recovery policy and disables both actions while the same Turn is recovering", () => {
    expect(recoveryActionsForFailure(failedTurn("turn-network", "request-network", "改善绿化", runtimeError("transport", "network", { requestId: "request-network", turnId: "turn-network" }), "failed"))).toEqual(["retry", "local_fallback"]);
    expect(recoveryActionsForFailure(failedTurn("turn-stale", "request-stale", "改善绿化", runtimeError("stale", "stale_context", { requestId: "request-stale", turnId: "turn-stale" }), "stale"))).toEqual(["regenerate_current"]);
    expect(recoveryActionsForFailure(failedTurn("turn-invalid", "request-invalid", "改善绿化", runtimeError("request_validation", "invalid_request", { requestId: "request-invalid", turnId: "turn-invalid" }, { recoverability: "none" }), "failed"))).toEqual([]);

    useDecisionAssistantStore.setState({
      failedTurn: failedTurn("turn-running", "request-running", "改善绿化", runtimeError("transport", "network", { requestId: "request-running", turnId: "turn-running" }), "retrying"),
      recoveryState: "retrying",
      proposalStatus: "calculating",
      interactionStatus: "interpreting"
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-retry")).toBeDisabled();
    expect(screen.getByTestId("assistant-use-basic")).toBeDisabled();
  });

  it("surfaces an automatic DecisionInsight failure instead of silently hiding it", () => {
    useDecisionAssistantStore.setState({
      insightStatus: "error",
      insightError: "当前布局的反馈暂时不可用，请稍后重试。"
    });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const alert = screen.queryByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(alert?.textContent).toContain("布局分析暂时未能完成");
    expect(alert?.textContent).toContain("下一次布局调整会自动重试");
  });

  it("does not append a late error from a superseded request", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project);
    if (!revisionId) throw new Error("Expected a working revision");
    let releaseFirst: (() => void) | undefined;
    let call = 0;
    const remoteFetch = vi.fn<typeof fetch>(async (_url, init) => {
      call += 1;
      const request = JSON.parse(String(init?.body));
      if (call === 1) {
        await new Promise<void>((resolve) => { releaseFirst = resolve; });
        return new Response(JSON.stringify({ error: { code: "network", message: "自然语言助手暂时不可用。" } }), { status: 503, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ requestId: request.requestId, promptVersion: DECISION_INTENT_PROMPT_VERSION, response: { type: "answer", message: "第二个请求成功。", evidenceRefs: [], claims: [] } }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", remoteFetch);
    const input = { project, placedUnits: [], workingRevisionId: revisionId, analysisState: undefined, isCurrent: () => true };
    useDecisionAssistantStore.getState().setProposalInput("第一个请求");
    const first = useDecisionAssistantStore.getState().requestAssistant(input);
    await waitFor(() => expect(remoteFetch).toHaveBeenCalledTimes(1));
    useDecisionAssistantStore.getState().setProposalInput("第二个请求");
    const second = useDecisionAssistantStore.getState().requestAssistant(input);
    await waitFor(() => expect(remoteFetch).toHaveBeenCalledTimes(2));
    await second;
    releaseFirst?.();
    await first;
    expect(useDecisionAssistantStore.getState().timeline.filter((entry) => entry.kind === "error")).toHaveLength(0);
    expect(useDecisionAssistantStore.getState().timeline.some((entry) => entry.content === "第二个请求成功。")).toBe(true);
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
          goalSatisfaction: [{ goalId: "green", metricId: "green-ratio", label: "绿化率", valueBasis: "raw", scope: "global", priority: "primary", support: "drives-planning", unit: "%", before: 20, after: 30, delta: 10, normalizedDelta: 0.1, satisfied: true, tradeoff: false }],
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

  it("renders the current Agent goal summary from a committed GoalSet", async () => {
    await seedActiveGoal();
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-current-goal-summary")).toHaveTextContent("当前目标：");
  });

  it("renders visible new/refine transitions from committed facts", async () => {
    activateAgent(project.id);
    const context = decisionContextFixture();
    await commitAssistantLifecycleTurn({ turnId: "t1", message: "优化", response: goalIntentResponse(), context, contextFingerprint: "fp-1" });
    await commitAssistantLifecycleTurn({ turnId: "t2", message: "优化", response: goalIntentResponse(), context, contextFingerprint: "fp-1" });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const transitions = screen.getByTestId("assistant-goal-transitions");
    expect(transitions).toHaveTextContent("已设定目标");
    expect(transitions).toHaveTextContent("目标已更新");
  });

  it("shows the End Current Goal button only when an active goal exists", async () => {
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.queryByTestId("assistant-end-current-goal")).not.toBeInTheDocument();

    cleanup();
    await seedActiveGoal();
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-end-current-goal")).toBeInTheDocument();
  });

  it("P3 I revalidates the current goal after accepting a candidate, undoing and redoing", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    await seedActiveGoal();
    const previous = getCurrentGoalSetVersion();
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate;
    if (!candidate) throw new Error("Expected a candidate");
    const accepted = useStudioStore.getState().acceptCandidateOperation(project, candidate.operations[0].operation.id);
    expect(accepted).toBe("valid");
    const expectCurrentRevision = async () => {
      const revision = useStudioStore.getState().workingRevisionId;
      expect(revision).toBeDefined();
      await waitFor(() => expect(getCurrentGoalSetVersion()).toMatchObject({
        transition: "system_revalidate", baselineRevisionId: revision
      }), { timeout: 5000 });
      expect(getCurrentGoalSetVersion()?.goals[0].agentGoalId).toBe(previous?.goals[0].agentGoalId);
    };
    await expectCurrentRevision();
    const acceptedVersion = getCurrentGoalSetVersion()?.versionId;
    useStudioStore.getState().undo(project);
    await expectCurrentRevision();
    expect(getCurrentGoalSetVersion()?.versionId).not.toBe(acceptedVersion);
    useStudioStore.getState().redo(project);
    await expectCurrentRevision();
  }, 20000);

  it("ends the current goal through the button without rejecting Candidate, clearing gate, or clearing conversation", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    await seedActiveGoal();
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidateId = useStudioStore.getState().candidate!.id;
    expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-end-goal")).toBeTruthy();
    useDecisionAssistantStore.setState({ conversation: [{ turnId: "c1", role: "user", content: "优化" }] });

    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("assistant-end-current-goal"));
    await waitFor(() => expect(screen.getByTestId("assistant-current-goal-summary")).toHaveTextContent("当前无进行中的目标"), { timeout: 20_000 });

    expect(useDecisionAssistantStore.getState().conversation).toHaveLength(1);
    expect(useStudioStore.getState().candidate?.id).toBe(candidateId);
    expect(useStudioStore.getState().candidatePlanningGate).toBeDefined();
  });

  it("shows the old-goal marker only for a different Candidate", async () => {
    await seedActiveGoal();
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const demo = useStudioStore.getState().candidate!;
    useStudioStore.setState({ candidate: { ...demo, generatedAgainstGoalSetVersionId: "other-version" } });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-candidate-old-goal")).toHaveTextContent("基于旧目标生成");
  });

  it("shows no old-goal marker for an aligned Candidate", async () => {
    await seedActiveGoal();
    const currentVersionId = getCurrentGoalSetVersion()!.versionId;
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const demo = useStudioStore.getState().candidate!;
    useStudioStore.setState({ candidate: { ...demo, generatedAgainstGoalSetVersionId: currentVersionId } });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.queryByTestId("assistant-candidate-old-goal")).not.toBeInTheDocument();
  });

  it("shows no old-goal marker for unknown or unresolved Candidate provenance", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.queryByTestId("assistant-candidate-old-goal")).not.toBeInTheDocument();

    cleanup();
    resetAgentBridgeForTest();
    useStudioStore.setState({ candidate: { ...useStudioStore.getState().candidate!, generatedAgainstGoalSetVersionId: "orphan-version" } });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.queryByTestId("assistant-candidate-old-goal")).not.toBeInTheDocument();
  });

  it("Clear removes conversation presentation but preserves goal summary, transitions, and Candidate", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    await seedActiveGoal();
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidateId = useStudioStore.getState().candidate!.id;
    useDecisionAssistantStore.setState({
      conversation: [{ turnId: "c1", role: "user", content: "优化" }],
      timeline: [{ entryId: "t1", kind: "user", role: "user", content: "优化", createdAt: "c" }]
    });

    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const clearButton = screen.getByRole("button", { name: "清空对话" });
    expect(clearButton).toBeEnabled();
    fireEvent.click(clearButton);

    expect(useDecisionAssistantStore.getState().conversation).toEqual([]);
    expect(useDecisionAssistantStore.getState().timeline.some((entry) => entry.kind === "user")).toBe(false);
    expect(screen.getByTestId("assistant-current-goal-summary")).toHaveTextContent("当前目标：");
    expect(screen.getByTestId("assistant-goal-transitions")).toHaveTextContent("已设定目标");
    expect(useStudioStore.getState().candidate?.id).toBe(candidateId);
  });

  it("disables Clear while interpreting, planning, or calculating", async () => {
    useDecisionAssistantStore.setState({ conversation: [{ turnId: "c1", role: "user", content: "优化" }] });
    const cases = [
      { interactionStatus: "interpreting" as const },
      { interactionStatus: "planning" as const },
      { proposalStatus: "calculating" as const }
    ];
    for (const state of cases) {
      useDecisionAssistantStore.setState(state);
      const view = render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
      expect(screen.getByRole("button", { name: "清空对话" })).toBeDisabled();
      view.unmount();
    }
  });

  it("disables Clear while a Candidate gate is mutation-blocked and a click is inert", async () => {
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidateId = useStudioStore.getState().candidate!.id;
    expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-clear-block")).toBeTruthy();
    useDecisionAssistantStore.setState({ conversation: [{ turnId: "c1", role: "user", content: "优化" }] });

    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const clearButton = screen.getByRole("button", { name: "清空对话" });
    expect(clearButton).toBeDisabled();
    fireEvent.click(clearButton);

    expect(useDecisionAssistantStore.getState().conversation).toHaveLength(1);
    expect(useStudioStore.getState().candidate?.id).toBe(candidateId);
    expect(useStudioStore.getState().candidatePlanningGate).toBeDefined();
  });
});
