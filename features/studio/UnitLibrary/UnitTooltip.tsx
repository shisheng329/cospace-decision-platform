"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import type { SpaceUnit } from "@/domain/types";

export function UnitTooltip({ unit }: { unit: SpaceUnit }) {
  const { locale, t, ui } = useLocale();
  const footprintLabel = `${unit.footprint.w} x ${unit.footprint.h} ${locale === "zh" ? "格" : "cells"}`;
  const modelLabel = unit.visualModel.includes("placeholders") ? (locale === "zh" ? "占位模型" : "Placeholder model") : (locale === "zh" ? "模型资源" : "Model asset");
  return (
    <div className="w-64 rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-bold text-slate-900">{t(unit.name)}</div>
        </div>
        {unit.mock ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{ui("mock")}</span> : null}
      </div>
      <p className="mt-2 leading-5 text-slate-500">{t(unit.description)}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-slate-600">
        <span>{locale === "zh" ? "占用" : "Footprint"}: {footprintLabel}</span>
        <span>{locale === "zh" ? "高度" : "Height"}: {unit.heightM}m</span>
        <span>{locale === "zh" ? "面积" : "Area"}: {unit.metrics.floorAreaM2 ?? 0}m2</span>
        <span>{locale === "zh" ? "绿化率" : "Green"}: {Math.round((unit.metrics.greenRatio ?? 0) * 100)}%</span>
        <span>{locale === "zh" ? "开放性" : "Public"}: {Math.round((unit.metrics.publicRatio ?? 0) * 100)}%</span>
        <span>{locale === "zh" ? "可旋转" : "Rotatable"}: {unit.rotatable ? (locale === "zh" ? "是" : "Yes") : (locale === "zh" ? "否" : "No")}</span>
      </div>
      <div className="mt-3 rounded-md bg-slate-50 p-2 text-slate-500">
        <div>{locale === "zh" ? "模型" : "Model"}: {modelLabel}</div>
      </div>
    </div>
  );
}
