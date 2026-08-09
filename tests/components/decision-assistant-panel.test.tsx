// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { DecisionProposal } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { DecisionAssistantPanel } from "@/features/studio/DecisionAssistantPanel";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { JsonProjectRepository } from "@/repositories";

const originalAcceptCandidateOperationAsync = useStudioStore.getState().acceptCandidateOperationAsync;

describe("DecisionAssistantPanel", () => {
  let project: Project;
  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
    useStudioStore.setState({ placedUnits: [], activeLayoutId: undefined, workingRevisionId: undefined, candidate: undefined, candidatePreviewOpen: false, hoveredCandidateOperationId: undefined, acceptCandidateOperationAsync: originalAcceptCandidateOperationAsync, visibilityProbes: [], activeProbeId: undefined, spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } } });
    useDecisionAssistantStore.setState({
      insights: [], insightStatus: "idle", insightError: undefined,
      proposalInput: "", proposal: undefined, proposalStatus: "idle", proposalError: undefined,
      interpreterMode: "natural", interactionStatus: "idle", assistantResponse: undefined,
      assistantEvidenceCatalog: [], conversation: [], retainedIntent: undefined,
      retainedIntentBaseline: undefined, retainedIntentRequirement: undefined,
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
    expect(screen.getByRole("button", { name: "发送给助手" })).toBeEnabled();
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

  it("uses the insight intent mode for the call-to-action label", () => {
    useDecisionAssistantStore.setState({ insights: [{ insightId: "analysis-insight", severity: "info", title: "布局已更新", description: "已刷新", evidence: [], suggestedIntent: "检查新增单元影响", suggestedIntentMode: "analysis", relatedPlacementIds: [] }] });
    const view = render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByRole("button", { name: "查看当前分析" })).toBeInTheDocument();
    view.unmount();
    useDecisionAssistantStore.setState({ insights: [{ insightId: "adjustment-insight", severity: "attention", title: "布局已移动", description: "已刷新", evidence: [], suggestedIntent: "改善移动后位置", suggestedIntentMode: "adjustment", relatedPlacementIds: [] }] });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByRole("button", { name: "查看调整建议" })).toBeInTheDocument();
  });

  it("renders natural-language answer, clarification, retained-intent CTA, evidence, and local examples", () => {
    useDecisionAssistantStore.setState({
      assistantResponse: { type: "answer", message: "环境品质是当前较弱的维度。", evidenceRefs: ["ev_dimension_environment"], claims: [{ evidenceId: "ev_dimension_environment", claimType: "weakness" }] },
      assistantEvidenceCatalog: [{ evidenceId: "ev_dimension_environment", kind: "dimension", label: "环境品质", value: 61.2 }]
    });
    const view = render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-response-answer")).toHaveTextContent("环境品质是当前较弱的维度");
    expect(screen.getByTestId("assistant-evidence")).toHaveTextContent("61.2");
    expect(screen.getByTestId("assistant-local-examples").querySelectorAll("button")).toHaveLength(4);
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
      retainedIntent: { mode: "optimize", goals: [], regionIds: ["central"], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove"], preferredOperations: ["move"], spaceUnitReferences: [] }
    });
    view.rerender(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("assistant-response-intent")).toHaveTextContent("中央区域");
    expect(screen.getByTestId("assistant-plan-intent")).toBeEnabled();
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
});
