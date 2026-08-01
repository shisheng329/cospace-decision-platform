import React from "react";
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { useStudioStore } from "@/features/studio/studio-store";
import { useStudioShortcuts } from "@/features/studio/useStudioShortcuts";
import { Viewport2D } from "@/features/studio/Viewport/Viewport2D";

function StudioShortcutHarness({ project }: { project: Project }) {
  useStudioShortcuts(project);
  return <Viewport2D project={project} />;
}

describe("Studio shortcuts", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("returns the canvas to select mode with Escape", () => {
    useStudioStore.getState().setInitialLayout(project, []);
    useStudioStore.getState().selectSpaceUnit(project.spaceUnits[0].id);
    render(<LocaleProvider><StudioShortcutHarness project={project} /></LocaleProvider>);
    expect(useStudioStore.getState().canvasInteractionMode).toBe("place_unit");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(useStudioStore.getState().canvasInteractionMode).toBe("select");
  });

  it("executes rotate exactly once and ignores editable targets", () => {
    const unit = project.spaceUnits.find((candidate) => candidate.rotatable) ?? project.spaceUnits[0];
    const placement = { id: "shortcut-a", spaceUnitId: unit.id, row: 5, col: 5, rotationDeg: 0 };
    useStudioStore.getState().setInitialLayout(project, [placement]);
    useStudioStore.getState().selectPlacedUnit(placement.id);

    const view = render(
      <LocaleProvider>
        <StudioShortcutHarness project={project} />
      </LocaleProvider>
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(useStudioStore.getState().placedUnits[0].rotationDeg).toBe(90);
    expect(useStudioStore.getState().historyDepth).toBe(1);

    const input = document.createElement("input");
    view.container.appendChild(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(useStudioStore.getState().placedUnits[0].rotationDeg).toBe(90);
    expect(useStudioStore.getState().historyDepth).toBe(1);
  });
});
