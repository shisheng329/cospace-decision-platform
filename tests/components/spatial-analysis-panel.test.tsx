// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateEnvironment } from "@/engines/environment-engine";
import { ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import { resolveVisibilityAllowedCells } from "@/engines/visibility-analysis-engine";
import { LayerPanel } from "@/features/studio/Layers/LayerPanel";
import { useStudioStore } from "@/features/studio/studio-store";
import { Viewport2D } from "@/features/studio/Viewport/Viewport2D";
import { JsonProjectRepository } from "@/repositories";

describe("P1 spatial analysis UI", () => {
  let project: Project;
  let placedUnits: PlacedSpaceUnit[];

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    placedUnits = [{ id: "placed-building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }];
    const context = buildEvaluationContext(project, { placedUnits });
    const environmentLayers = evaluateEnvironment(context, new ScoringParameterResolver(project.scoringTargets)).layers;
    window.localStorage.clear();
    useStudioStore.setState({
      placedUnits,
      selectedPlacedId: undefined,
      selectedSpaceUnitId: undefined,
      activeAnalysisLayer: undefined,
      analysisOpacity: 0.55,
      analysisAuxiliary: { grid: true, unitOutlines: true, unitNames: true },
      visibilityProbe: undefined,
      visibilityProbeDraft: undefined,
      visibilityProbeMode: "idle",
      probeError: undefined,
      environmentLayers,
      evaluationStatus: "complete",
      evaluationError: undefined
    });
  });

  afterEach(cleanup);

  function renderWorkspace() {
    return render(<LocaleProvider><div><LayerPanel project={project} /><Viewport2D project={project} /></div></LocaleProvider>);
  }

  it("keeps the primary layer single-select without duplicate score-only content", () => {
    render(<LocaleProvider><LayerPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("radio", { name: /日照/ }));
    expect(useStudioStore.getState().activeAnalysisLayer).toBe("sunlight");
    fireEvent.click(screen.getByRole("radio", { name: /风环境/ }));
    expect(useStudioStore.getState().activeAnalysisLayer).toBe("wind");
    expect(screen.getByRole("radio", { name: /日照/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /风环境/ })).toBeChecked();
    expect(screen.queryByTestId("score-only-notice")).not.toBeInTheDocument();
  });

  it("shows legend and opacity while keeping SpaceUnit outlines and names readable", () => {
    useStudioStore.setState({ activeAnalysisLayer: "sunlight" });
    renderWorkspace();
    expect(screen.getByTestId("analysis-legend")).toBeVisible();
    expect(screen.queryByTestId("analysis-layer-legend")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("覆盖层透明度"), { target: { value: "0.7" } });
    expect(useStudioStore.getState().analysisOpacity).toBe(0.7);
    expect(screen.getAllByTestId("space-unit-code").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("space-unit-fill")[0]).toHaveStyle({ opacity: "0.12" });
  });

  it("formats optional landscape height and preserves a visible project display code", () => {
    useStudioStore.setState({
      placedUnits: [{ id: "placed-landscape", spaceUnitId: "land-study-knowledge", row: 5, col: 8, rotationDeg: 0, instanceNumber: 1 }],
      analysisAuxiliary: { grid: true, unitOutlines: true, unitNames: true }
    });
    render(<LocaleProvider><Viewport2D project={project} /></LocaleProvider>);
    const label = screen.getByTestId("space-unit-code");
    expect(label).toHaveTextContent(/^[A-Z]+1$/);
    expect(label).toHaveAccessibleName(/不适用/);
    expect(label.getAttribute("aria-label")).not.toContain("undefinedm");
  });

  it("renders downsampled wind vector arrows", () => {
    useStudioStore.setState({ activeAnalysisLayer: "wind" });
    renderWorkspace();
    expect(screen.getAllByTestId("wind-vector-arrow").length).toBeGreaterThan(0);
  });

  it("selects a legal probe cell, exposes parameters, and confirms the 2D fan", () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole("radio", { name: /视线分析/ }));
    expect(screen.getAllByText(/点击合法空白网格/)[0]).toBeVisible();

    const occupied = new Set(buildEvaluationContext(project, { placedUnits }).cells.occupied.map((cell) => `${cell.row}:${cell.col}`));
    const cell = resolveVisibilityAllowedCells(project).find((candidate) => !occupied.has(`${candidate.row}:${candidate.col}`));
    if (!cell) throw new Error("No legal probe test cell.");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${cell.row + 1}-${cell.col + 1}$`) }));

    const parameters = screen.getByRole("region", { name: "视点参数" });
    expect(within(parameters).getByLabelText("视点高度 (m)")).toHaveValue(1.6);
    expect(screen.getByTestId("probe-heading-handle")).toBeVisible();
    fireEvent.change(within(parameters).getByLabelText("朝向 (°)"), { target: { value: "90" } });
    fireEvent.click(within(parameters).getByRole("button", { name: "保存修改" }));

    expect(useStudioStore.getState().visibilityProbe?.headingDeg).toBe(90);
    expect(screen.getByTestId("visibility-fan")).toBeVisible();
    expect(within(parameters).getByRole("button", { name: "修改视点" })).toBeVisible();
    expect(within(parameters).queryByRole("button", { name: /进入视点|Enter viewpoint/ })).toBeNull();
  });

  it("presents loading, empty, and error states", () => {
    useStudioStore.setState({ activeAnalysisLayer: "sunlight", environmentLayers: [], evaluationStatus: "calculating" });
    const { rerender } = render(<LocaleProvider><LayerPanel project={project} /></LocaleProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("正在更新空间分析");

    useStudioStore.setState({ evaluationStatus: "complete" });
    rerender(<LocaleProvider><LayerPanel project={project} /></LocaleProvider>);
    expect(screen.getByText("当前布局没有可显示的空间结果。")).toBeVisible();

    useStudioStore.setState({ evaluationStatus: "failed", evaluationError: "test failure" });
    rerender(<LocaleProvider><LayerPanel project={project} /></LocaleProvider>);
    expect(screen.getByRole("alert")).toHaveTextContent("test failure");
  });
});
