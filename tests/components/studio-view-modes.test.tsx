// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { ViewportContainer } from "@/features/studio/Viewport/ViewportContainer";
import { useStudioStore } from "@/features/studio/studio-store";

vi.mock("@/features/studio/Viewport/LazyThreeModelCanvas", () => ({
  LazyThreeModelCanvas: ({ cameraProjection, onWebglUnavailable }: { cameraProjection?: string; onWebglUnavailable?: () => void }) => <button type="button" data-testid="lazy-three-canvas" data-projection={cameraProjection} onClick={onWebglUnavailable}>three</button>
}));

describe("Studio 2D/3D/axonometric viewport switching", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
    useStudioStore.getState().setInitialLayout(project, []);
  });

  afterEach(cleanup);

  it("mounts orthographic axonometric from 2D, returns to perspective 3D, and falls back to 2D when WebGL is unavailable", () => {
    render(<LocaleProvider><ViewportContainer project={project} /></LocaleProvider>);
    expect(screen.getByTestId("viewport-compass")).toHaveAttribute("data-north-angle", "0");
    expect(screen.getByTestId("viewport-bottom-right-overlays")).toContainElement(screen.getByTestId("viewport-compass"));
    act(() => useStudioStore.getState().setViewMode("axonometric"));
    expect(screen.getByTestId("lazy-three-canvas")).toHaveAttribute("data-projection", "orthographic");
    expect(screen.queryByTestId("viewport-compass")).not.toBeInTheDocument();
    expect(document.querySelector('[data-three-viewport="orthographic"]')).not.toBeNull();

    act(() => useStudioStore.getState().setViewMode("3d"));
    expect(screen.getByTestId("lazy-three-canvas")).toHaveAttribute("data-projection", "perspective");
    expect(screen.queryByTestId("viewport-compass")).not.toBeInTheDocument();

    act(() => useStudioStore.getState().setViewMode("axonometric"));
    fireEvent.click(screen.getByTestId("lazy-three-canvas"));
    expect(useStudioStore.getState().viewMode).toBe("2d");
    expect(screen.getByRole("alert")).toHaveTextContent("已返回 2D 工作区");
  });

  it("leaves stale candidate review through the centralized preview exit without changing formal design state", () => {
    const placement = { id: "review-baseline", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0, instanceNumber: 3 };
    useStudioStore.getState().setInitialLayout(project, [placement], "review-design", "review-revision", undefined, { "arch-study-knowledge": 4 });
    useStudioStore.setState({
      canvasInteractionMode: "candidate_review",
      candidatePreviewOpen: false,
      candidate: undefined,
      hoveredCandidateOperationId: "stale-hover",
      focusedCandidateOptionId: "stale-focus"
    });
    const before = useStudioStore.getState();

    render(<LocaleProvider><ViewportContainer project={project} /></LocaleProvider>);

    const after = useStudioStore.getState();
    expect(after).toMatchObject({
      canvasInteractionMode: "select",
      candidatePreviewOpen: false,
      hoveredCandidateOperationId: undefined,
      focusedCandidateOptionId: undefined,
      workingRevisionId: before.workingRevisionId,
      candidate: before.candidate,
      historyDepth: before.historyDepth,
      nextInstanceNumberBySpaceUnitId: before.nextInstanceNumberBySpaceUnitId,
      placedUnits: before.placedUnits
    });
  });

  it("leaves candidate review when the preview points at a terminal candidate", () => {
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const terminalCandidate = { ...useStudioStore.getState().candidate!, status: "completed" as const };
    useStudioStore.setState({ candidate: terminalCandidate, candidatePreviewOpen: true, canvasInteractionMode: "candidate_review" });

    render(<LocaleProvider><ViewportContainer project={project} /></LocaleProvider>);

    expect(useStudioStore.getState()).toMatchObject({
      canvasInteractionMode: "select",
      candidatePreviewOpen: false,
      candidate: terminalCandidate
    });
  });

  it("keeps an active candidate review read-only for ordinary grid clicks and placement drags", () => {
    const placement = { id: "review-active", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0, instanceNumber: 1 };
    useStudioStore.getState().setInitialLayout(project, [placement], "active-review-design", "active-review-revision", undefined, { "arch-study-knowledge": 2 });
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    useStudioStore.setState({ selectedPlacedId: placement.id });
    const before = useStudioStore.getState();

    render(<LocaleProvider><ViewportContainer project={project} /></LocaleProvider>);
    const grid = screen.getByTestId("studio-2d-grid");
    Object.defineProperty(grid, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ left: 0, top: 0, right: project.grid.cols * 34, bottom: project.grid.rows * 34, width: project.grid.cols * 34, height: project.grid.rows * 34, x: 0, y: 0, toJSON: () => ({}) })
    });

    fireEvent.click(within(grid).getAllByRole("button")[0]);
    const placedButton = grid.querySelector<HTMLButtonElement>('[data-placement-root="review-active"]');
    expect(placedButton).not.toBeNull();
    fireEvent.mouseDown(placedButton!, { button: 0, clientX: 153, clientY: 153 });
    fireEvent.mouseMove(grid, { clientX: 357, clientY: 357 });
    fireEvent.mouseUp(grid, { clientX: 357, clientY: 357 });

    const after = useStudioStore.getState();
    expect(after).toMatchObject({
      canvasInteractionMode: "candidate_review",
      candidatePreviewOpen: true,
      selectedPlacedId: placement.id,
      workingRevisionId: before.workingRevisionId,
      candidate: before.candidate,
      historyDepth: before.historyDepth,
      nextInstanceNumberBySpaceUnitId: before.nextInstanceNumberBySpaceUnitId,
      placedUnits: before.placedUnits
    });
  });
});
