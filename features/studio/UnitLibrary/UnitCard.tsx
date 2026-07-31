"use client";

import Image from "next/image";
import { RotateCw } from "lucide-react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { SpaceUnit } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { categoryLabel, formatBounds, formatGridCells, formatLengthM } from "@/features/space-units/unit-formatters";
import { useStudioStore } from "../studio-store";

export function UnitCard({ unit, active, onOpenDetails }: { unit: SpaceUnit; active: boolean; onOpenDetails: (unit: SpaceUnit) => void }) {
  const { locale, t } = useLocale();
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);

  function openDetails(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    onOpenDetails(unit);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectSpaceUnit(unit.id);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => selectSpaceUnit(unit.id)}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onOpenDetails(unit)}
      className={`rounded-lg border p-2.5 text-left transition ${active ? "border-blue-300 bg-blue-50 shadow-sm" : "border-slate-200 bg-white hover:border-blue-200 hover:bg-slate-50 hover:shadow-sm"}`}
    >
      <div className="flex gap-2.5">
        <div className="relative h-[52px] w-[52px] shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
          <Image unoptimized={unit.previewImage.startsWith("data:")} src={unit.previewImage} alt={t(unit.name)} fill sizes="52px" className="object-contain p-1" loading="lazy" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-2">
            <div className="min-w-0 flex-1 truncate text-sm font-bold leading-5 text-slate-900">{t(unit.name)}</div>
            <button type="button" onClick={openDetails} className="shrink-0 rounded-md px-2 py-1 text-[11px] font-bold leading-none text-blue-700 hover:bg-blue-100">
              {locale === "zh" ? "详情" : "Details"}
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-slate-500">
            <span>{categoryLabel(unit.category, locale)}</span>
            <span>·</span>
            <span>{formatGridCells(unit.simulationGeometry.footprintCells.length, locale)}</span>
            <span>·</span>
            <span>{formatBounds(unit.footprint.w, unit.footprint.h, locale)}</span>
            <span>·</span>
            <span>{formatLengthM(unit.heightM, locale)}</span>
            {unit.rotatable ? <RotateCw size={12} className="shrink-0" /> : null}
          </div>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{t(unit.description)}</p>
        </div>
      </div>
    </div>
  );
}
