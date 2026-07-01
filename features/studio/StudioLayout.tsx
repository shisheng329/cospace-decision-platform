"use client";

import { useEffect } from "react";
import type { Project } from "@/domain/types";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { SpaceUnitContextMenu } from "./ContextMenu/SpaceUnitContextMenu";
import { LayerPanel } from "./Layers/LayerPanel";
import { ScoreDashboard } from "./ScoreDashboard/ScoreDashboard";
import { StudioToolbar } from "./Toolbar/StudioToolbar";
import { UnitLibrary } from "./UnitLibrary/UnitLibrary";
import { ViewportContainer } from "./Viewport/ViewportContainer";
import { useStudioStore } from "./studio-store";

export function StudioLayout({ project, onSave }: { project: Project; onSave: () => void }) {
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        selectPlacedUnit(undefined);
        selectSpaceUnit(undefined);
        setContextMenu({ visible: false });
      }
      if (event.key === "Delete") {
        deleteSelectedSpaceUnit(project);
      }
      if (event.key.toLowerCase() === "r") {
        rotateSelectedSpaceUnit(project);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteSelectedSpaceUnit, project, rotateSelectedSpaceUnit, selectPlacedUnit, selectSpaceUnit, setContextMenu]);

  return (
    <>
      <ProjectNav projectId={project.id} />
      <div className="flex h-[calc(100vh-104px)] flex-col overflow-hidden bg-slate-50">
        <StudioToolbar project={project} onSave={onSave} />
        <div className="grid min-h-0 flex-1 grid-cols-[300px_1fr_340px] overflow-hidden">
          <aside className="min-h-0 border-r border-slate-200 bg-white">
            <UnitLibrary project={project} />
          </aside>
          <section className="relative min-h-0 overflow-hidden bg-slate-100">
            <ViewportContainer project={project} />
            <LayerPanel project={project} />
            <SpaceUnitContextMenu project={project} />
          </section>
          <aside className="min-h-0 overflow-y-auto border-l border-slate-200 bg-white">
            <ScoreDashboard project={project} />
          </aside>
        </div>
      </div>
    </>
  );
}

