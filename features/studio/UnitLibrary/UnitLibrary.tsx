"use client";

import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Project, SpaceUnit, UnitCategory } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";
import { UnitCard } from "./UnitCard";

const filters: Array<{ id: "all" | UnitCategory | "recent" | "favorite"; label: { zh: string; en: string } }> = [
  { id: "all", label: { zh: "全部", en: "All" } },
  { id: "building", label: { zh: "建筑", en: "Building" } },
  { id: "landscape", label: { zh: "景观", en: "Landscape" } },
  { id: "custom", label: { zh: "自定义", en: "Custom" } },
  { id: "recent", label: { zh: "最近", en: "Recent" } },
  { id: "favorite", label: { zh: "收藏", en: "Saved" } }
];

function categoryLabel(category: UnitCategory, locale: "zh" | "en") {
  if (category === "building") return locale === "zh" ? "建筑" : "Building";
  if (category === "landscape") return locale === "zh" ? "景观" : "Landscape";
  return locale === "zh" ? "自定义" : "Custom";
}

function UnitDetailDialog({ unit, onClose }: { unit: SpaceUnit; onClose: () => void }) {
  const { locale, t } = useLocale();
  const floorEstimate = Math.max(1, Math.round(unit.heightM / 3.6));
  const capacity = unit.metrics.floorAreaM2 ? Math.max(8, Math.round(unit.metrics.floorAreaM2 / 18)) : 0;
  const detailRows = [
    [locale === "zh" ? "单元类型" : "Type", categoryLabel(unit.category, locale)],
    [locale === "zh" ? "尺寸" : "Footprint", `${unit.footprint.w} x ${unit.footprint.h} ${locale === "zh" ? "格" : "cells"}`],
    [locale === "zh" ? "面积" : "Area", `${unit.metrics.floorAreaM2 ?? 0}m2`],
    [locale === "zh" ? "高度" : "Height", `${unit.heightM}m`],
    [locale === "zh" ? "层数估算" : "Floor estimate", unit.heightM > 0 ? `${floorEstimate}` : locale === "zh" ? "景观单元" : "Landscape unit"],
    [locale === "zh" ? "容量占位" : "Capacity placeholder", capacity ? `${capacity} ${locale === "zh" ? "人" : "people"}` : locale === "zh" ? "待接入真实数据" : "Pending real data"],
    [locale === "zh" ? "绿化率" : "Green ratio", `${Math.round((unit.metrics.greenRatio ?? 0) * 100)}%`],
    [locale === "zh" ? "开放性" : "Public ratio", `${Math.round((unit.metrics.publicRatio ?? 0) * 100)}%`],
    [locale === "zh" ? "当前可放置" : "Placeable", unit.rotatable ? (locale === "zh" ? "可放置，可旋转" : "Placeable, rotatable") : (locale === "zh" ? "可放置，不可旋转" : "Placeable, fixed rotation")]
  ];

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={locale === "zh" ? "空间单元详情" : "SpaceUnit details"} className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-panel">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "空间单元详情" : "SpaceUnit details"}</div>
            <h2 className="mt-1 text-xl font-bold text-slate-950">{t(unit.name)}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t(unit.description)}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={locale === "zh" ? "关闭详情" : "Close details"}>
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {detailRows.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-50 p-3 text-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</div>
              <div className="mt-1 font-semibold text-slate-800">{value}</div>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-sm font-bold">{locale === "zh" ? "平面示意图占位" : "Plan placeholder"}</div>
            <div className="mt-3 grid w-max gap-1" style={{ gridTemplateColumns: `repeat(${unit.footprint.w}, 28px)` }}>
              {Array.from({ length: unit.footprint.w * unit.footprint.h }).map((_, index) => <div key={index} className="h-7 w-7 rounded" style={{ backgroundColor: unit.color }} />)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-sm font-bold">{locale === "zh" ? "3D 模型占位" : "3D model placeholder"}</div>
            <div className="mt-3 flex h-24 items-end justify-center rounded-lg border border-dashed border-slate-300 bg-white">
              <div className="w-20 rounded-t-md" style={{ height: `${Math.max(18, Math.min(86, unit.heightM * 2.2))}px`, backgroundColor: unit.color }} />
            </div>
            <p className="mt-2 truncate text-xs text-slate-500">{unit.visualModel}</p>
          </div>
        </div>

        <div className="mt-5 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">
          {locale === "zh" ? "备注：当前字段来自 mock SpaceUnit 数据，容量、真实模型、真实评分影响等待后续真实数据接入。" : "Note: fields come from mock SpaceUnit data. Capacity, real model assets, and real scoring effects are pending future data integration."}
        </div>
      </div>
    </div>
  );
}

export function UnitLibrary({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [detailUnit, setDetailUnit] = useState<SpaceUnit>();
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);

  const units = useMemo(() => {
    return project.spaceUnits.filter((unit) => {
      const matchesQuery = `${unit.name.zh} ${unit.name.en}`.toLowerCase().includes(query.toLowerCase());
      const matchesFilter = filter === "all" || filter === "recent" || filter === "favorite" ? true : unit.category === filter;
      return matchesQuery && matchesFilter;
    });
  }, [filter, project.spaceUnits, query]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-3 py-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-slate-500">{locale === "zh" ? `可用单元 ${project.spaceUnits.length} 个` : `${project.spaceUnits.length} units available`}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">SpaceUnit</span>
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <Search size={15} className="text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="w-full bg-transparent text-xs outline-none" placeholder={locale === "zh" ? "搜索空间单元" : "Search units"} />
        </div>
        <div className="mt-2 flex gap-1 overflow-x-auto pb-1 text-[11px] [scrollbar-width:thin]">
          {filters.map((item) => (
            <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-2 py-0.5 font-bold ${filter === item.id ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}>{t(item.label)}</button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {units.map((unit) => (
          <UnitCard key={unit.id} unit={unit} active={selectedSpaceUnitId === unit.id} onOpenDetails={setDetailUnit} />
        ))}
      </div>
      {detailUnit ? <UnitDetailDialog unit={detailUnit} onClose={() => setDetailUnit(undefined)} /> : null}
    </div>
  );
}
