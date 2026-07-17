"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Project, SpaceUnit, UnitCategory } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { SpaceUnitDetailDialog } from "@/features/space-units/SpaceUnitDetailDialog";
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
      {detailUnit ? <SpaceUnitDetailDialog project={project} unit={detailUnit} onClose={() => setDetailUnit(undefined)} /> : null}
    </div>
  );
}
