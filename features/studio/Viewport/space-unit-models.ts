import type { Project, SpaceUnit } from "@/domain/types";
import { combineRotationDeg, resolveSpaceUnitComposition, rotateLocalXZ } from "@/engines/composition-engine";
import { getRotatedFootprint } from "@/engines/geometry-engine";
import { gridPlacementCenterToWorld } from "@/engines/grid-coordinate-engine";
import { getUnitDisplayColor } from "../unit-presentation";
import type { ThreeModelInstance } from "./ThreeModelCanvas";

export function createSpaceUnitModelInstances(
  project: Project,
  unit: SpaceUnit,
  placement: { id: string; row: number; col: number; rotationDeg: number }
): ThreeModelInstance[] {
  const cellSizeM = project.grid.cellSizeM;
  const spaceCenter = gridPlacementCenterToWorld({
    row: placement.row,
    col: placement.col,
    footprint: unit.footprint,
    footprintCells: unit.simulationGeometry.footprintCells,
    rotationDeg: placement.rotationDeg,
    cellSizeM
  });
  const resolved = resolveSpaceUnitComposition(project, unit);
  if (resolved.length > 0) {
    return resolved.map((component) => {
      const rotated = rotateLocalXZ(component.localPosition, placement.rotationDeg);
      const rotationDeg = combineRotationDeg(placement.rotationDeg, component.localRotationDeg);
      return {
        id: `${placement.id}-${component.instanceId}`,
        url: component.modelAssetPath,
        x: spaceCenter.x + rotated.x,
        y: component.localPosition.y,
        z: spaceCenter.z + rotated.z,
        footprint: rotationDeg % 180 === 0 ? component.baseUnit.footprint : { w: component.baseUnit.footprint.h, h: component.baseUnit.footprint.w },
        rotationDeg,
        scale: component.scale,
        cellSizeM,
        heightM: component.baseUnit.heightM,
        fallbackColor: getUnitDisplayColor(component.baseUnit)
      };
    });
  }

  if (!unit.visualModel) return [];
  return [{
    id: placement.id,
    url: unit.visualModel,
    x: spaceCenter.x,
    z: spaceCenter.z,
    footprint: getRotatedFootprint(unit, placement.rotationDeg),
    rotationDeg: placement.rotationDeg,
    cellSizeM,
    heightM: unit.heightM,
    fallbackColor: getUnitDisplayColor(unit)
  }];
}
