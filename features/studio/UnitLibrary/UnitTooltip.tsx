"use client";

import type { SpaceUnit } from "@/domain/types";

export function UnitTooltip({ unit }: { unit: SpaceUnit }) {
  const footprintLabel = `${unit.footprint.w} x ${unit.footprint.h} 格`;
  const geometryCells = unit.simulationGeometry.footprintCells.length;
  const modelLabel = unit.visualModel.includes("placeholders") ? "占位模型" : "模型资源";

  return (
    <div className="pointer-events-none absolute left-full top-0 z-20 ml-2 hidden w-80 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600 shadow-panel group-hover:block">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-bold text-slate-900">{unit.name.zh}</div>
          <div className="mt-0.5 text-slate-400">{unit.name.en}</div>
        </div>
        {unit.mock ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">mock</span> : null}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <span>类型：{unit.category}</span>
        <span>占用：{footprintLabel}</span>
        <span>高度：{unit.heightM}m</span>
        <span>建筑面积：{unit.metrics.floorAreaM2 ?? 0}m2</span>
        <span>绿化率：{Math.round((unit.metrics.greenRatio ?? 0) * 100)}%</span>
        <span>公共空间：{Math.round((unit.metrics.publicRatio ?? 0) * 100)}%</span>
        <span>平面格数：{geometryCells}</span>
        <span>可旋转：{unit.rotatable ? "是" : "否"}</span>
      </div>
      <div className="mt-3 rounded-md bg-slate-50 p-2">
        <div>模型：{modelLabel}</div>
        <div className="mt-1 truncate text-slate-400">{unit.visualModel}</div>
      </div>
      <div className="mt-2">支持图层：{unit.supportedSimulationLayers.join(", ")}</div>
      <div className="mt-2">组合：{unit.composition.length ? unit.composition.map((item) => `${item.baseUnitId} x${item.quantity}`).join(", ") : "未配置"}</div>
    </div>
  );
}
