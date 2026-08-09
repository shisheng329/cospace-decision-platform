// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { DesignLayout, Project } from "@/domain/types";
import { VersionHistoryPanel } from "@/features/studio/VersionHistoryPanel";
import { useStudioStore } from "@/features/studio/studio-store";
import { JsonProjectRepository, LocalStorageDesignRepository } from "@/repositories";

function savedDesign(placedUnits: DesignLayout["placedUnits"], updatedAt: string): DesignLayout {
  return {
    designId: "component-design",
    projectId: "dtwin-student-community",
    title: "Component design",
    nickname: "Tester",
    placedUnits,
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt,
    schemaVersion: "1.0.0",
    projectVersion: "project-1",
    ruleSetVersion: "rules-1",
    simulationVersion: "simulation-1"
  };
}

describe("VersionHistoryPanel", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
    useStudioStore.getState().setInitialLayout(project, []);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("contains only formal version history and no Candidate controls", () => {
    render(<LocaleProvider><VersionHistoryPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("version-history-panel")).toBeVisible();
    expect(screen.queryByTestId("candidate-review")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /生成|Generate/ })).not.toBeInTheDocument();
  });

  it("restores an older version by creating a new restore version", () => {
    const repository = new LocalStorageDesignRepository();
    const firstLayout = [{ id: "first", spaceUnitId: project.spaceUnits[0].id, row: 5, col: 5, rotationDeg: 0 }];
    const secondLayout = [...firstLayout, { id: "second", spaceUnitId: project.spaceUnits[1].id, row: 10, col: 10, rotationDeg: 0 }];
    const v1 = repository.saveDesign(savedDesign(firstLayout, "2026-07-01T00:00:00.000Z"));
    const v2 = repository.saveDesign(savedDesign(secondLayout, "2026-07-02T00:00:00.000Z"));
    const revision = repository.saveWorkingRevision({ projectId: project.id, designId: "component-design", baseVersionId: v2.id, placedUnits: secondLayout });
    useStudioStore.getState().setInitialLayout(project, secondLayout, "component-design", revision.id);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<LocaleProvider><VersionHistoryPanel project={project} /></LocaleProvider>);
    const enabledButtons = screen.getAllByRole("button").filter((button) => !button.hasAttribute("disabled"));
    act(() => fireEvent.click(enabledButtons[enabledButtons.length - 1]));

    const versions = new LocalStorageDesignRepository().listVersions("component-design");
    expect(versions).toHaveLength(3);
    expect(versions[0]).toMatchObject({ source: "restore", restoredFromVersionId: v1.id });
    expect(useStudioStore.getState().placedUnits).toMatchObject(firstLayout);
    expect(useStudioStore.getState().placedUnits[0].instanceNumber).toBe(3);
  });
});
