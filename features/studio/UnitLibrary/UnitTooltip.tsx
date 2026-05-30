"use client";

import type { SpaceUnit } from "@/domain/types";

export function UnitTooltip({ unit }: { unit: SpaceUnit }) {
  return (
    <div className="pointer-events-none absolute left-full top-0 z-20 ml-2 hidden w-72 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600 shadow-panel group-hover:block">
      <div className="font-bold text-slate-900">{unit.name.zh} / {unit.name.en}</div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <span>类型：{unit.category}</span>
        <span>占用：{unit.footprint.w} x {unit.footprint.h}</span>
        <span>建筑面积：{unit.metrics.floorAreaM2 ?? 0}m2</span>
        <span>高度：{unit.heightM}m</span>
        <span>绿化率：{Math.round((unit.metrics.greenRatio ?? 0) * 100)}%</span>
        <span>公共空间：{Math.round((unit.metrics.publicRatio ?? 0) * 100)}%</span>
      </div>
      <div className="mt-2">模拟图层：{unit.supportedSimulationLayers.join(", ")}</div>
      <div className="mt-2">composition：{unit.composition.length ? unit.composition.map((item) => item.baseUnitId).join(", ") : "empty"}</div>
    </div>
  );
}
