"use client";

import { LayoutGrid, List, Search, Star, X } from "lucide-react";
import { useState } from "react";
import type { Project, SpaceUnit, UnitCategory } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { SpaceUnitDetailDialog } from "@/features/space-units/SpaceUnitDetailDialog";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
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

export function UnitLibrary({ project, favorites, onFavorite, onPick }: {
  project: Project;
  favorites: string[];
  onPick: () => void;
  onFavorite: (id: string) => void;
}) {
  const { locale, t } = useLocale();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [detailUnit, setDetailUnit] = useState<SpaceUnit>();
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);

  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const [compact, setCompact] = useState(false);
  const recent = [...new Set([...placedUnits].reverse().map((placed) => placed.spaceUnitId))];
  const term = query.trim().toLowerCase();
  const matchedCodes = new Set(placedUnits
    .filter((item) => getPlacementDisplayCode(project, item)?.toLowerCase() === term)
    .map((item) => item.spaceUnitId));
  const matches = project.spaceUnits.filter((unit) => {
    const matchesQuery = matchedCodes.has(unit.id) || `${unit.name.zh} ${unit.name.en} ${unit.id}`.toLowerCase().includes(term);
    if (!matchesQuery) return false;
    if (filter === "favorite") return favorites.includes(unit.id);
    if (filter === "recent") return recent.includes(unit.id);
    return filter === "all" || unit.category === filter;
  });
  if (filter === "recent") matches.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
  const search = locale === "zh" ? "搜索空间单元" : "Search units";
  const toggle = compact ? (locale === "zh" ? "切换为模型网格" : "Show model grid") : (locale === "zh" ? "切换为详细列表" : "Show detailed list");

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-2 pt-2">
        <div className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-slate-300 px-2 py-1.5 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
            <Search size={15} className="shrink-0 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label={search} className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-500" placeholder={locale === "zh" ? "搜索名称或图上代号" : "Name or map code"} />
            <span className="text-xs text-slate-500">{matches.length}/{project.spaceUnits.length}</span>
            {query ? <button type="button" aria-label={locale === "zh" ? "清除搜索" : "Clear search"} onClick={() => setQuery("")}><X size={14} /></button> : null}
          </div>
          <button type="button" title={toggle} aria-label={toggle} onClick={() => setCompact(!compact)} className="rounded p-2 text-slate-600 hover:bg-slate-100">
            {compact ? <LayoutGrid size={16} /> : <List size={16} />}
          </button>
        </div>
        <div className="mt-1 flex justify-between gap-1 overflow-x-auto text-xs [scrollbar-width:thin]">
          {filters.map((item) => (
            <button key={item.id} type="button" onClick={() => setFilter(item.id)} aria-pressed={filter === item.id} className="shrink-0 border-b-2 border-transparent px-1 py-2 text-slate-600 hover:text-blue-700 focus-visible:-outline-offset-2 aria-pressed:border-blue-600 aria-pressed:font-semibold aria-pressed:text-blue-700">
              {t(item.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {filter === "favorite" || filter === "recent" ? (
          <p className="mb-2 flex items-center gap-1.5 text-xs leading-5 text-slate-500">
            {filter === "favorite" ? <><Star size={13} />{locale === "zh" ? "点星标，在本次工作台中收藏。" : "Star units for this Studio session."}</> : locale === "zh" ? "按当前方案中最近放置的顺序显示。" : "Most recently placed in this layout."}
          </p>
        ) : null}
        {matches.length ? (
          <div className={`grid gap-2 ${compact ? "grid-cols-1" : "grid-cols-2 sm:max-lg:grid-cols-4"}`}>
            {matches.map((unit) => (
              <UnitCard
                key={unit.id} unit={unit} active={selectedSpaceUnitId === unit.id}
                compact={compact} count={placedUnits.filter((placed) => placed.spaceUnitId === unit.id).length}
                favorite={favorites.includes(unit.id)} onFavorite={() => onFavorite(unit.id)}
                onPick={() => { selectSpaceUnit(unit.id); onPick(); }} onOpenDetails={setDetailUnit}
              />
            ))}
          </div>
        ) : (
          <div role="status" className="py-4 text-center text-xs text-slate-600">
            {locale === "zh" ? "没有符合条件的单元" : "No matching units"}
            <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="ml-2 text-blue-700 hover:underline">{locale === "zh" ? "显示全部" : "Show all"}</button>
          </div>
        )}
      </div>
      {detailUnit ? <SpaceUnitDetailDialog project={project} unit={detailUnit} onClose={() => setDetailUnit(undefined)} /> : null}
    </div>
  );
}
