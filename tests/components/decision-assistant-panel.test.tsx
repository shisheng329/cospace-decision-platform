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
    useDecisionAssistantStore.setState({ insights: [], insightStatus: "idle", insightError: undefined, proposalInput: "", proposal: undefined, proposalStatus: "idle", proposalError: undefined });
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
    expect(screen.getByRole("button", { name: "生成建议" })).toBeEnabled();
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
