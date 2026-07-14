"use client";

import Image from "next/image";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Project, SpaceUnit, UnitCategory } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitDisplayColor, formatUnitHeight } from "../unit-presentation";
import { useStudioStore } from "../studio-store";
import { ThreeModelCanvas, type ThreeModelInstance } from "../Viewport/ThreeModelCanvas";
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
  const capacity = unit.metrics.activityCapacity;
  const floorArea = unit.metrics.floorAreaM2;
  const occupied = new Set(unit.simulationGeometry.footprintCells.map((cell) => `${cell.row}:${cell.col}`));
  const model = useMemo<ThreeModelInstance[]>(() => [{
    id: unit.id,
    url: unit.visualModel,
    x: unit.footprint.w / 2,
    z: unit.footprint.h / 2,
    footprint: unit.footprint,
    rotationDeg: 0,
    heightM: unit.heightM,
    fallbackColor: getUnitDisplayColor(unit)
  }], [unit]);
  const detailRows = [
    [locale === "zh" ? "单元类型" : "Type", categoryLabel(unit.category, locale)],
    [locale === "zh" ? "占用格" : "Occupied cells", `${occupied.size}`],
    [locale === "zh" ? "外包尺寸" : "Bounds", `${unit.footprint.w} x ${unit.footprint.h} ${locale === "zh" ? "格" : "cells"}`],
    [locale === "zh" ? "占地面积" : "Site area", `${unit.metrics.siteAreaM2}m2`],
    [locale === "zh" ? "建筑面积" : "Floor area", floorArea === undefined ? (locale === "zh" ? "不适用" : "N/A") : `${floorArea}m2`],
    [locale === "zh" ? "高度" : "Height", formatUnitHeight(unit.heightM, locale)],
    [locale === "zh" ? "层数" : "Floors", unit.floors === undefined ? (locale === "zh" ? "不适用" : "N/A") : `${unit.floors}`],
    [locale === "zh" ? "活动承载" : "Capacity", capacity === undefined ? (locale === "zh" ? "未提供" : "Not provided") : `${capacity} ${locale === "zh" ? "人" : "people"}`],
    [locale === "zh" ? "绿化率" : "Green ratio", `${Math.round((unit.metrics.greenRatio ?? 0) * 100)}%`],
    [locale === "zh" ? "公共空间占比" : "Public ratio", `${Math.round((unit.metrics.publicRatio ?? 0) * 100)}%`],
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={locale === "zh" ? "空间单元详情" : "SpaceUnit details"} className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-white p-5 shadow-panel">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "真实空间单元" : "Real SpaceUnit"}</div>
            <h2 className="mt-1 text-xl font-bold text-slate-950">{t(unit.name)}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t(unit.description)}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={locale === "zh" ? "关闭详情" : "Close details"}><X size={18} /></button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {detailRows.map(([label, value]) => (
            <div key={label} className="rounded-md bg-slate-50 p-3 text-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</div>
              <div className="mt-1 font-semibold text-slate-800">{value}</div>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-3 lg:grid-cols-3">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "真实预览图" : "Preview image"}</div>
            <div className="relative mt-3 aspect-square overflow-hidden rounded-md bg-white">
              <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 1024px) 100vw, 280px" className="object-contain" />
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "不规则占格" : "Footprint cells"}</div>
            <div className="mt-3 grid w-max gap-1" style={{ gridTemplateColumns: `repeat(${unit.footprint.w}, 28px)` }}>
              {Array.from({ length: unit.footprint.w * unit.footprint.h }).map((_, index) => {
                const row = Math.floor(index / unit.footprint.w);
                const col = index % unit.footprint.w;
                const active = occupied.has(`${row}:${col}`);
                return <div key={index} className={`h-7 w-7 border ${active ? "border-white" : "border-dashed border-slate-300 bg-white"}`} style={active ? { backgroundColor: getUnitDisplayColor(unit) } : undefined} />;
              })}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "GLB 模型" : "GLB model"}</div>
            <ThreeModelCanvas models={model} grid={{ rows: Math.max(2, unit.footprint.h), cols: Math.max(2, unit.footprint.w) }} className="mt-3 h-56 rounded-md border border-slate-200" />
            <p className="mt-2 truncate text-xs text-slate-500">{unit.visualModel}</p>
          </div>
        </div>

        <div className="mt-5 rounded-md bg-blue-50 p-3 text-xs leading-5 text-blue-800">
          {locale === "zh" ? "模型和模块参数来自本次真实数据导入；真实评分公式尚未接入，当前评分仅用于开发测试。" : "Models and unit parameters come from the real-data import. Real scoring formulas are not connected; current scores are for development testing only."}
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

  const units = useMemo(() => project.spaceUnits.filter((unit) => {
    const matchesQuery = `${unit.name.zh} ${unit.name.en}`.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === "all" || filter === "recent" || filter === "favorite" ? true : unit.category === filter;
    return matchesQuery && matchesFilter;
  }), [filter, project.spaceUnits, query]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-3 py-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-slate-500">{locale === "zh" ? `可用单元 ${project.spaceUnits.length} 个` : `${project.spaceUnits.length} units available`}</span>
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">real assets</span>
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <Search size={15} className="text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="w-full bg-transparent text-xs outline-none" placeholder={locale === "zh" ? "搜索空间单元" : "Search units"} />
        </div>
        <div className="mt-2 flex gap-1 overflow-x-auto pb-1 text-[11px] [scrollbar-width:thin]">
          {filters.map((item) => <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-2 py-0.5 font-bold ${filter === item.id ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}>{t(item.label)}</button>)}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {units.map((unit) => <UnitCard key={unit.id} unit={unit} active={selectedSpaceUnitId === unit.id} onOpenDetails={setDetailUnit} />)}
      </div>
      {detailUnit ? <UnitDetailDialog unit={detailUnit} onClose={() => setDetailUnit(undefined)} /> : null}
    </div>
  );
}