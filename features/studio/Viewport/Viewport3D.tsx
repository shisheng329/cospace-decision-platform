"use client";

import { useMemo } from "react";
import type { Project } from "@/domain/types";
import { getRotatedFootprint } from "@/engines/geometry-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { getUnitDisplayColor } from "../unit-presentation";
import { ThreeModelCanvas, type ThreeModelInstance } from "./ThreeModelCanvas";

export function Viewport3D({ project }: { project: Project }) {
  const { locale } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);

  const models = useMemo<ThreeModelInstance[]>(() => {
    return placedUnits.flatMap((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (!unit) return [];
      const footprint = getRotatedFootprint(unit, placed.rotationDeg);
      return [{
        id: placed.id,
        url: unit.visualModel,
        x: placed.col + footprint.w / 2,
        z: placed.row + footprint.h / 2,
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