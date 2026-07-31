"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Project, SpaceUnit } from "@/domain/types";
import { LocalStorageUserSpaceUnitRepository } from "@/repositories";

function mergeSpaceUnits(builtInUnits: SpaceUnit[], userUnits: SpaceUnit[]) {
  const seen = new Set(builtInUnits.map((unit) => unit.id));
  return [...builtInUnits, ...userUnits.filter((unit) => !seen.has(unit.id))];
}

export function useProjectWithUserSpaceUnits(project: Project) {
  const [userSpaceUnits, setUserSpaceUnits] = useState<SpaceUnit[]>([]);

  const reloadUserSpaceUnits = useCallback(() => {
    setUserSpaceUnits(new LocalStorageUserSpaceUnitRepository().listUnits(project.id));
  }, [project.id]);

  useEffect(() => {
    reloadUserSpaceUnits();
  }, [reloadUserSpaceUnits]);

  const saveUserSpaceUnit = useCallback((unit: SpaceUnit) => {
    const saved = new LocalStorageUserSpaceUnitRepository().saveUnit(project.id, unit);
    setUserSpaceUnits(new LocalStorageUserSpaceUnitRepository().listUnits(project.id));
    return saved;
  }, [project.id]);

  const deleteUserSpaceUnit = useCallback((unitId: string) => {
    new LocalStorageUserSpaceUnitRepository().deleteUnit(project.id, unitId);
    setUserSpaceUnits(new LocalStorageUserSpaceUnitRepository().listUnits(project.id));
  }, [project.id]);

  const mergedProject = useMemo<Project>(() => ({
    ...project,
    spaceUnits: mergeSpaceUnits(project.spaceUnits, userSpaceUnits)
  }), [project, userSpaceUnits]);

  return { project: mergedProject, userSpaceUnits, saveUserSpaceUnit, deleteUserSpaceUnit, reloadUserSpaceUnits };
}
