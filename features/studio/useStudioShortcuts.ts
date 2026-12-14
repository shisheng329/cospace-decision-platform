"use client";

import { useEffect } from "react";
import type { Project } from "@/domain/types";
import { isEditableShortcutTarget } from "@/engines/grid-edit-engine";
import { useStudioStore } from "./studio-store";

export function useStudioShortcuts(project: Project) {
  const copySelectedSpaceUnit = useStudioStore((state) => state.copySelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const pasteCopiedSpaceUnit = useStudioStore((state) => state.pasteCopiedSpaceUnit);
  const redo = useStudioStore((state) => state.redo);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const undo = useStudioStore((state) => state.undo);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || isEditableShortcutTarget(event.target) || document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (command && key === "c") {
        event.preventDefault();
        copySelectedSpaceUnit();
        return;
      }
      if (command && key === "v") {
        event.preventDefault();
        pasteCopiedSpaceUnit(project);
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(project);
        else undo(project);
        return;
      }
      if (command && key === "y") {
        event.preventDefault();
        redo(project);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        selectPlacedUnit(undefined);
        selectSpaceUnit(undefined);
        setContextMenu({ visible: false });
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelectedSpaceUnit(project);
        return;
      }
      if (key === "r") {
        event.preventDefault();
        rotateSelectedSpaceUnit(project);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    copySelectedSpaceUnit,
    deleteSelectedSpaceUnit,
    pasteCopiedSpaceUnit,
    project,
    redo,
    rotateSelectedSpaceUnit,
    selectPlacedUnit,
    selectSpaceUnit,
    setContextMenu,
    undo
  ]);
}
