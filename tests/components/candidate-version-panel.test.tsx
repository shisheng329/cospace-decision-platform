// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { DesignLayout, Project } from "@/domain/types";
import { candidateOperationStatus } from "@/engines/candidate-layout-engine";
import { CandidateVersionPanel } from "@/features/studio/CandidateVersionPanel";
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

describe("CandidateVersionPanel", () => {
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

  it("previews a candidate without mutating layout and accepts one operation", () => {
    render(<LocaleProvider><CandidateVersionPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: "生成候选方案" }));

    expect(screen.getByText("候选预览")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "接受" })).toHaveLength(2);
    expect(useStudioStore.getState().placedUnits).toEqual([]);

    fireEvent.click(screen.getAllByRole("button", { name: "接受" })[0]);
    expect(useStudioStore.getState().placedUnits).toHaveLength(1);
    expect(useStudioStore.getState().candidate?.status).toBe("partially_accepted");
  });

  it("rejects one candidate operation without changing the formal layout", () => {
    render(<LocaleProvider><CandidateVersionPanel project={project} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: "生成候选方案" }));
    fireEvent.click(screen.getAllByRole("button", { name: "拒绝" })[0]);
    expect(useStudioStore.getState().placedUnits).toEqual([]);
    { const current = useStudioStore.getState().candidate; expect(current && candidateOperationStatus(current, current.operations[0].operation.id)).toBe("rejected"); }
    expect(screen.getAllByRole("button", { name: "接受" })).toHaveLength(1);
  });

  it("restores an older version by creating a new restore version", () => {
    const repository = new LocalStorageDesignRepository();
    const firstLayout = [{ id: "first", spaceUnitId: project.spaceUnits[0].id, row: 5, col: 5, rotationDeg: 0 }];
    const secondLayout = [...firstLayout, { id: "second", spaceUnitId: project.spaceUnits[1].id, row: 10, col: 10, rotationDeg: 0 }];
    const v1 = repository.saveDesign(savedDesign(firstLayout, "2026-07-01T00:00:00.000Z"));
    const v2 = repository.saveDesign(savedDesign(secondLayout, "2026-07-02T00:00:00.000Z"));
    const revision = repository.saveWorkingRevision({
      projectId: project.id,
      designId: "component-design",
      baseVersionId: v2.id,
      placedUnits: secondLayout
    });
    useStudioStore.getState().setInitialLayout(project, secondLayout, "component-design", revision.id);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<LocaleProvider><CandidateVersionPanel project={project} /></LocaleProvider>);
    const restoreButtons = screen.getAllByRole("button", { name: "恢复" });
    act(() => fireEvent.click(restoreButtons[restoreButtons.length - 1]));

    const versions = new LocalStorageDesignRepository().listVersions("component-design");
    expect(versions).toHaveLength(3);
    expect(versions[0]).toMatchObject({ source: "restore", restoredFromVersionId: v1.id });
    expect(useStudioStore.getState().placedUnits).toMatchObject(firstLayout);
    expect(useStudioStore.getState().placedUnits[0].instanceNumber).toBe(1);
  });
});
