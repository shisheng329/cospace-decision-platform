"use client";

import Image from "next/image";
import { RotateCw } from "lucide-react";
import type { SpaceUnit } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatUnitHeight } from "../unit-presentation";
import { useStudioStore } from "../studio-store";
import { UnitTooltip } from "./UnitTooltip";

export function UnitCard({ unit, active, onOpenDetails }: { unit: SpaceUnit; active: boolean; onOpenDetails: (unit: SpaceUnit) => void }) {
  const { locale, t } = useLocale();
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const categoryLabel = unit.category === "building" ? (locale === "zh" ? "建筑" : "Building") : unit.category === "landscape" ? (locale === "zh" ? "景观" : "Landscape") : (locale === "zh" ? "自定义" : "Custom");

  return (
    <div onDoubleClick={() => onOpenDetails(unit)} className={`group relative rounded-lg border p-3 transition ${active ? "border-blue-300 bg-blue-50 shadow-sm" : "border-slate-200 bg-white hover:border-blue-200 hover:shadow-sm"}`}>
      <button type="button" onClick={() => selectSpaceUnit(unit.id)} className="w-full text-left">
        <div className="flex gap-3">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
            <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="56px" className="object-contain p-1" loading="lazy" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-900">{t(unit.name)}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
              <span>{categoryLabel}</span>
              <span>{unit.simulationGeometry.footprintCells.length} {locale === "zh" ? "格" : "cells"}</span>
              <span>{formatUnitHeight(unit.heightM, locale)}</span>
              {unit.rotatable ? <RotateCw size={12} /> : null}
            </div>
            <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{t(unit.description)}</p>
          </div>
        </div>
      </button>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {unit.tags.slice(0, 2).map((tag) => (
            <span key={`${tag.zh}-${tag.en}`} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{t(tag)}</span>
          ))}
        </div>
        <button type="button" onClick={() => onOpenDetails(unit)} className="rounded-md px-2 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100">
          {locale === "zh" ? "详情" : "Details"}
        </button>
      </div>
      <UnitTooltip unit={unit} />
    </div>
  );
}