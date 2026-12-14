"use client";

import Image from "next/image";
import { Info, Star } from "lucide-react";
import type { SpaceUnit } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { categoryLabel, formatBounds, formatGridCells, formatLengthM } from "@/features/space-units/unit-formatters";

type UnitCardProps = {
  unit: SpaceUnit;
  active: boolean;
  compact: boolean;
  favorite: boolean;
  count: number;
  onPick: () => void;
  onFavorite: () => void;
  onOpenDetails: (unit: SpaceUnit) => void;
};

export function UnitCard({ unit, active, compact, favorite, count, onPick, onFavorite, onOpenDetails }: UnitCardProps) {
  const { locale, t } = useLocale();
  const name = t(unit.name);
  const summary = [categoryLabel(unit.category, locale), formatBounds(unit.footprint.w, unit.footprint.h, locale), formatLengthM(unit.heightM, locale)].join(" · ");
  const details = locale === "zh" ? "查看详情" : "Details";
  const star = favorite ? (locale === "zh" ? "取消收藏" : "Unfavorite") : (locale === "zh" ? "收藏单元" : "Favorite unit");

  return (
    <div className={`relative min-w-0 rounded-md border transition-colors ${active ? "border-blue-600 bg-blue-50 ring-1 ring-inset ring-blue-600" : "border-slate-200 bg-white hover:border-blue-300"}`}>
      <button
        type="button"
        aria-pressed={active}
        title={`${name} · ${summary}\n${t(unit.description)}`}
        onClick={onPick}
        onDoubleClick={() => onOpenDetails(unit)}
        className={`flex h-full w-full min-w-0 items-center rounded-md text-left focus-visible:-outline-offset-2 ${compact ? "gap-2 p-2 pr-9" : "flex-col px-1.5 pb-2 pt-1"}`}
      >
        <span className={`relative block shrink-0 ${compact ? "h-14 w-14" : "h-[68px] w-[74px]"}`}>
          <Image unoptimized={unit.previewImage.startsWith("data:")} src={unit.previewImage} alt="" fill sizes="80px" className="object-contain mix-blend-multiply" loading="lazy" />
        </span>
        <span className={`block min-w-0 max-w-full ${compact ? "flex-1" : "text-center"}`}>
          <span className={`block text-[13px] font-semibold leading-5 ${active ? "text-blue-800" : "text-slate-900"}`}>{name}</span>
          <span className="block text-[11px] leading-4 text-slate-600">{compact ? summary : `${formatGridCells(unit.simulationGeometry.footprintCells.length, locale)} · ${formatLengthM(unit.heightM, locale)}`}</span>
          {compact ? <span className="mt-1 line-clamp-2 text-xs text-slate-500">{t(unit.description)}</span> : null}
        </span>
        {count > 0 ? <span className={`absolute rounded bg-slate-700 px-1 text-[10px] font-medium text-white ${compact ? "left-1 top-1" : "bottom-auto left-1 top-8"}`}><span className="sr-only">{locale === "zh" ? "已放置" : "Placed"}</span>×{count}</span> : null}
      </button>
      <button type="button" title={star} aria-label={`${star} · ${name}`} aria-pressed={favorite} onClick={onFavorite} className={`absolute top-0 grid h-7 w-7 place-items-center rounded text-slate-400 hover:text-amber-600 aria-pressed:text-amber-600 ${compact ? "right-0" : "left-0"}`}>
        <Star size={14} fill={favorite ? "currentColor" : "none"} />
      </button>
      <button type="button" title={details} aria-label={`${details} · ${name}`} onClick={() => onOpenDetails(unit)} className={`absolute right-0 grid h-7 w-7 place-items-center rounded text-slate-500 hover:text-blue-700 ${compact ? "bottom-0" : "top-0"}`}>
        <Info size={15} />
      </button>
    </div>
  );
}
