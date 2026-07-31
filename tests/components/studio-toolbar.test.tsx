import React from "react";
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { StudioToolbar } from "@/features/studio/Toolbar/StudioToolbar";
import { useStudioStore } from "@/features/studio/studio-store";

describe("StudioToolbar history", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it("exposes undo and redo state", () => {
    const unit = project.spaceUnits[0];
    useStudioStore.getState().setInitialLayout(project, []);
    render(
      <LocaleProvider>
        <StudioToolbar project={project} onSave={() => undefined} onResetLayout={() => undefined} />
      </LocaleProvider>
    );

    const undo = screen.getByRole("button", { name: "撤销布局操作" });
    const redo = screen.getByRole("button", { name: "重做布局操作" });
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();

    act(() => {
      useStudioStore.getState().selectSpaceUnit(unit.id);
      useStudioStore.getState().placeSpaceUnit(project, 5, 5);
    });
    expect(undo).not.toBeDisabled();
    fireEvent.click(undo);
    expect(useStudioStore.getState().placedUnits).toEqual([]);
    expect(redo).not.toBeDisabled();
  });
});
