"use client";

import Image from "next/image";
import { RotateCw } from "lucide-react";
import type { SpaceUnit } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { categoryLabel, formatBounds, formatGridCells, formatLengthM } from "@/features/space-units/unit-formatters";
import { useStudioStore } from "../studio-store";
import { UnitTooltip } from "./UnitTooltip";

export function UnitCard({ unit, active, onOpenDetails }: { unit: SpaceUnit; active: boolean; onOpenDetails: (unit: SpaceUnit) => void }) {
  const { locale, t } = useLocale();
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);

  return (
    <div onDoubleClick={() => onOpenDetails(unit)} className={`group relative rounded-lg border p-2.5 transition ${active ? "border-blue-300 bg-blue-50 shadow-sm" : "border-slate-200 bg-white hover:border-blue-200 hover:shadow-sm"}`}>
      <button type="button" onClick={() => selectSpaceUnit(unit.id)} className="w-full text-left">
        <div className="flex gap-3">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
            <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="56px" className="object-contain p-1" loading="lazy" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-900">{t(unit.name)}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
              <span>{categoryLabel(unit.category, locale)}</span>
              <span>{formatGridCells(unit.simulationGeometry.footprintCells.length, locale)}</span>
              <span>{formatBounds(unit.footprint.w, unit.footprint.h, locale)}</span>
              <span>{formatLengthM(unit.heightM, locale)}</span>
              {unit.rotatable ? <RotateCw size={12} /> : null}
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-slate-500">{t(unit.description)}</p>
          </div>
        </div>
      </button>
      <div className="mt-2 flex items-center justify-end">
        <button type="button" onClick={() => onOpenDetails(unit)} className="rounded-md px-2 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100">
          {locale === "zh" ? "详情" : "Details"}
        </button>
      </div>
      <UnitTooltip unit={unit} />
    </div>
  );
}
