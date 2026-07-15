"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import type { SpaceUnit } from "@/domain/types";
import { formatAreaM2, formatCapacity, formatGridCells, formatLengthM, formatRatio } from "@/features/space-units/unit-formatters";

export function UnitTooltip({ unit }: { unit: SpaceUnit }) {
  const { locale, t, ui } = useLocale();
  const modelLabel = unit.visualModel.includes("placeholders") ? (locale === "zh" ? "占位模型" : "Placeholder model") : (locale === "zh" ? "模型资源" : "Model asset");
  return (
    <div className="pointer-events-none absolute left-3 top-3 z-30 hidden w-64 translate-x-8 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-panel group-hover:block">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-bold text-slate-900">{t(unit.name)}</div>
        </div>
        {unit.mock ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{ui("mock")}</span> : null}
      </div>
      <p className="mt-2 line-clamp-2 leading-5 text-slate-500">{t(unit.description)}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-slate-600">
        <span>{locale === "zh" ? "占用" : "Footprint"}: {formatGridCells(unit.simulationGeometry.footprintCells.length, locale)}</span>
        <span>{locale === "zh" ? "高度" : "Height"}: {formatLengthM(unit.heightM, locale)}</span>
        <span>{locale === "zh" ? "面积" : "Area"}: {formatAreaM2(unit.metrics.floorAreaM2, locale)}</span>
        <span>{locale === "zh" ? "容量" : "Capacity"}: {formatCapacity(unit.metrics.activityCapacity, locale)}</span>
        <span>{locale === "zh" ? "绿化率" : "Green"}: {formatRatio(unit.metrics.greenRatio, locale)}</span>
        <span>{locale === "zh" ? "开放性" : "Public"}: {formatRatio(unit.metrics.publicRatio, locale)}</span>
      </div>
      <div className="mt-3 rounded-md bg-slate-50 p-2 text-slate-500">
        <div>{locale === "zh" ? "模型" : "Model"}: {modelLabel}</div>
      </div>
    </div>
  );
}
