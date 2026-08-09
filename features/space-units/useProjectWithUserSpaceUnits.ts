"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Project, ProjectSpaceUnitCodeRegistry, SpaceUnit } from "@/domain/types";
import {
  LocalStorageDesignRepository,
  LocalStorageProjectSpaceUnitCodeRepository,
  LocalStorageUserSpaceUnitRepository,
  ProjectSpaceUnitCodeRegistryError
} from "@/repositories";

function mergeSpaceUnits(builtInUnits: SpaceUnit[], userUnits: SpaceUnit[]) {
  const seen = new Set(builtInUnits.map((unit) => unit.id));
  return [...builtInUnits, ...userUnits.filter((unit) => !seen.has(unit.id))];
}

export type ProjectRegistryLoadStatus = "loading" | "ready" | "error";

export function useProjectWithUserSpaceUnits(project: Project) {
  const [userSpaceUnits, setUserSpaceUnits] = useState<SpaceUnit[]>([]);
  const [spaceUnitCodeRegistry, setSpaceUnitCodeRegistry] = useState<ProjectSpaceUnitCodeRegistry>(project.spaceUnitCodeRegistry);
  const [registryStatus, setRegistryStatus] = useState<ProjectRegistryLoadStatus>("loading");
  const [registryError, setRegistryError] = useState<ProjectSpaceUnitCodeRegistryError>();

  const reloadUserSpaceUnits = useCallback(() => {
    try {
      const records = new LocalStorageUserSpaceUnitRepository().listRecords(project.id);
      const persistedDesigns = new LocalStorageDesignRepository().listDesigns(project.id);
      const referencedUnits = [...project.designLayouts, ...persistedDesigns]
        .flatMap((layout) => layout.placedUnits.map((placed) => ({ id: placed.spaceUnitId })));
      const allUnits = [
        ...project.spaceUnits.map((unit) => ({ id: unit.id })),
        ...records.map((record) => ({ id: record.unit.id, createdAt: record.createdAt })),
        ...referencedUnits
      ];
      const registry = new LocalStorageProjectSpaceUnitCodeRepository().resolve(
        project.spaceUnitCodeRegistry,
        allUnits,
        referencedUnits
      );
      setUserSpaceUnits(records.map((record) => record.unit));
      setSpaceUnitCodeRegistry(registry);
      setRegistryError(undefined);
      setRegistryStatus("ready");
    } catch (error) {
      const recoverable = error instanceof ProjectSpaceUnitCodeRegistryError
        ? error
        : new ProjectSpaceUnitCodeRegistryError(project.id, error);
      setRegistryError(recoverable);
      setRegistryStatus("error");
    }
  }, [project.id, project.spaceUnitCodeRegistry, project.designLayouts, project.spaceUnits]);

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

  return {
    project: mergedProject,
    userSpaceUnits,
    saveUserSpaceUnit,
    deleteUserSpaceUnit,
    reloadUserSpaceUnits,
    registryStatus,
    registryError
  };
}
