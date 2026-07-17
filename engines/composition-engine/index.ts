import type { BaseUnit, Project, SpaceUnit, SpaceUnitComposition } from "@/domain/types";

export type ResolvedBaseUnitInstance = {
  instanceId: string;
  baseUnitId: string;
  baseUnit: BaseUnit;
  modelAssetPath: string;
  localPosition: {
    x: number;
    y: number;
    z: number;
  };
  localRotationDeg: number;
  scale: number;
  required: boolean;
  role: string;
};

function normalizeRotationDeg(rotationDeg: number): 0 | 90 | 180 | 270 {
  const normalized = ((rotationDeg % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) return normalized;
  return 0;
}

function findBaseUnit(project: Project, baseUnitId: string): BaseUnit | undefined {
  return project.baseUnits.find((unit) => unit.id === baseUnitId);
}

function resolveComponent(project: Project, spaceUnit: SpaceUnit, component: SpaceUnitComposition): ResolvedBaseUnitInstance | undefined {
  const baseUnit = findBaseUnit(project, component.baseUnitId);
  if (!baseUnit) return undefined;
  const cellSizeM = project.grid.cellSizeM;
  const localX = (component.offset.x + baseUnit.footprint.w / 2 - spaceUnit.footprint.w / 2) * cellSizeM;
  const localZ = (component.offset.y + baseUnit.footprint.h / 2 - spaceUnit.footprint.h / 2) * cellSizeM;
  return {
    instanceId: component.instanceId,
    baseUnitId: component.baseUnitId,
    baseUnit,
    modelAssetPath: baseUnit.visualModel,
    localPosition: {
      x: localX,
      y: component.z ?? 0,
      z: localZ
    },
    localRotationDeg: normalizeRotationDeg(component.rotationDeg),
    scale: component.scale || 1,
    required: component.required,
    role: component.role
  };
}

export function resolveSpaceUnitComposition(project: Project, spaceUnit: SpaceUnit): ResolvedBaseUnitInstance[] {
  return spaceUnit.composition.flatMap((component) => resolveComponent(project, spaceUnit, component) ?? []);
}

export function rotateLocalXZ(point: { x: number; z: number }, rotationDeg: number): { x: number; z: number } {
  const radians = -normalizeRotationDeg(rotationDeg) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: point.x * cos - point.z * sin,
    z: point.x * sin + point.z * cos
  };
}

export function combineRotationDeg(parentRotationDeg: number, localRotationDeg: number): 0 | 90 | 180 | 270 {
  return normalizeRotationDeg(parentRotationDeg + localRotationDeg);
}
