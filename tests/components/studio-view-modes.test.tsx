// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
});
