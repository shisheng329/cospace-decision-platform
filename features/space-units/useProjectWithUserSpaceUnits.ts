"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Project, ProjectSpaceUnitCodeRegistry, SpaceUnit } from "@/domain/types";
import {
  LocalStorageProjectSpaceUnitCodeRepository,
  LocalStorageUserSpaceUnitRepository
} from "@/repositories";

function mergeSpaceUnits(builtInUnits: SpaceUnit[], userUnits: SpaceUnit[]) {
  const seen = new Set(builtInUnits.map((unit) => unit.id));
  return [...builtInUnits, ...userUnits.filter((unit) => !seen.has(unit.id))];
}

export function useProjectWithUserSpaceUnits(project: Project) {
  const [userSpaceUnits, setUserSpaceUnits] = useState<SpaceUnit[]>([]);
  const [spaceUnitCodeRegistry, setSpaceUnitCodeRegistry] = useState<ProjectSpaceUnitCodeRegistry>(
    project.spaceUnitCodeRegistry
  );

  const reloadUserSpaceUnits = useCallback(() => {
    const records = new LocalStorageUserSpaceUnitRepository().listRecords(project.id);
    setUserSpaceUnits(records.map((record) => record.unit));
    setSpaceUnitCodeRegistry(new LocalStorageProjectSpaceUnitCodeRepository().resolve(
      project.spaceUnitCodeRegistry,
      records.map((record) => ({ id: record.unit.id, createdAt: record.createdAt }))
    ));
  }, [project.id, project.spaceUnitCodeRegistry]);

  useEffect(() => {
    reloadUserSpaceUnits();
  }, [reloadUserSpaceUnits]);

  const saveUserSpaceUnit = useCallback((unit: SpaceUnit) => {
    const saved = new LocalStorageUserSpaceUnitRepository().saveUnit(project.id, unit);
    reloadUserSpaceUnits();
    return saved;
  }, [project.id, reloadUserSpaceUnits]);

  const deleteUserSpaceUnit = useCallback((unitId: string) => {
    new LocalStorageUserSpaceUnitRepository().deleteUnit(project.id, unitId);
    reloadUserSpaceUnits();
  }, [project.id, reloadUserSpaceUnits]);

  const mergedProject = useMemo<Project>(() => ({
    ...project,
    spaceUnits: mergeSpaceUnits(project.spaceUnits, userSpaceUnits),
    spaceUnitCodeRegistry
  }), [project, spaceUnitCodeRegistry, userSpaceUnits]);

  return { project: mergedProject, userSpaceUnits, saveUserSpaceUnit, deleteUserSpaceUnit, reloadUserSpaceUnits };
}
