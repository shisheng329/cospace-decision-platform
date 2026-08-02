// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";
import { DecisionAssistantPanel } from "@/features/studio/DecisionAssistantPanel";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { JsonProjectRepository } from "@/repositories";

describe("DecisionAssistantPanel", () => {
  let project: Project;
  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.setState({ placedUnits: [], activeLayoutId: undefined, workingRevisionId: undefined, visibilityProbes: [], activeProbeId: undefined, spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } } });
    useDecisionAssistantStore.setState({ insights: [], insightStatus: "idle", insightError: undefined, proposalInput: "", proposal: undefined, proposalStatus: "idle", proposalError: undefined });
  });
  afterEach(cleanup);

  it("keeps request draft in the assistant and displays feedback in the panel", () => {
    useDecisionAssistantStore.setState({ insights: [{ insightId: "i1", severity: "info", title: "布局已更新", description: "已刷新", evidence: [], relatedPlacementIds: [] }] });
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    const input = screen.getByTestId("decision-requirement");
    fireEvent.change(input, { target: { value: "提高中央区域绿化" } });
    expect(useDecisionAssistantStore.getState().proposalInput).toBe("提高中央区域绿化");
    expect(screen.getByTestId("decision-insights")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成建议" })).toBeEnabled();
  });
});