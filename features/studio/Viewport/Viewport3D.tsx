"use client";

import { useMemo } from "react";
import type { BaseUnit, Project, SpaceUnitComposition } from "@/domain/types";
import { getRotatedFootprint } from "@/engines/geometry-engine";
import { gridPlacementCenterToWorld } from "@/engines/grid-coordinate-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { getUnitDisplayColor } from "../unit-presentation";
import { ThreeModelCanvas, type ThreeModelInstance } from "./ThreeModelCanvas";

function baseUnitById(project: Project, baseUnitId: string): BaseUnit | undefined {
  return project.baseUnits.find((unit) => unit.id === baseUnitId);
}

function componentModel(project: Project, placed: { id: string; row: number; col: number; rotationDeg: number }, component: SpaceUnitComposition): ThreeModelInstance | undefined {
  const baseUnit = baseUnitById(project, component.baseUnitId);
  if (!baseUnit) return undefined;
  const rotationDeg = (placed.rotationDeg + component.rotationDeg) % 360;
  const position = gridPlacementCenterToWorld({
    row: placed.row + component.offset.y,
    col: placed.col + component.offset.x,
    footprint: baseUnit.footprint,
    rotationDeg
  });
  return {
    id: `${placed.id}-${component.instanceId}`,
    url: baseUnit.visualModel,
    x: position.x,
    z: position.z,
    footprint: rotationDeg % 180 === 0 ? baseUnit.footprint : { w: baseUnit.footprint.h, h: baseUnit.footprint.w },
    rotationDeg,
    heightM: baseUnit.heightM,
    fallbackColor: getUnitDisplayColor(baseUnit)
  };
}

export function Viewport3D({ project }: { project: Project }) {
  const { locale } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);

  const models = useMemo<ThreeModelInstance[]>(() => {
    return placedUnits.flatMap((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (!unit) return [];
      if (unit.source === "custom" && unit.composition.length > 0) {
        return unit.composition.flatMap((component) => componentModel(project, placed, component) ?? []);
      }
      const footprint = getRotatedFootprint(unit, placed.rotationDeg);
      const position = gridPlacementCenterToWorld({
        row: placed.row,
        col: placed.col,
        footprint: unit.footprint,
        footprintCells: unit.simulationGeometry.footprintCells,
        rotationDeg: placed.rotationDeg
      });
      return [{
        id: placed.id,
        url: unit.visualModel,
        x: position.x,
        z: position.z,
        footprint,
        rotationDeg: placed.rotationDeg,
        heightM: unit.heightM,
        fallbackColor: getUnitDisplayColor(unit)
      }];
    });
  }, [placedUnits, project]);

  return (
    <div className="relative h-full min-h-[320px] bg-slate-100 pt-14">
      <ThreeModelCanvas models={models} grid={{ rows: project.grid.rows, cols: project.grid.cols }} className="h-full w-full" />
      <div className="pointer-events-none absolute left-4 top-16 z-10 max-w-sm rounded-md border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-600 shadow-sm">
        <div className="font-bold text-blue-700">DTwin GLB Preview</div>
        <div className="mt-1 leading-5">
          {locale === "zh" ? "模型资源为真实导入数据；环境分析与评分仍为测试结果。" : "Models are imported real assets; environmental analysis and scoring remain test results."}
        </div>
      </div>
      {models.length === 0 ? (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border border-dashed border-slate-300 bg-white/90 px-4 py-3 text-center text-xs text-slate-500">
          {locale === "zh" ? "暂无已放置空间单元，请先在 2D 视图放置。" : "No units placed. Place SpaceUnits in 2D first."}
        </div>
      ) : null}
    </div>
  );
}
