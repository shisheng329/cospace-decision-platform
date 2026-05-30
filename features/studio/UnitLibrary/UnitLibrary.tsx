"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Project, UnitCategory } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { UnitCard } from "./UnitCard";

const filters: Array<{ id: "all" | UnitCategory | "recent" | "favorite"; label: string }> = [
  { id: "all", label: "全部" },
  { id: "building", label: "建筑空间单元" },
  { id: "landscape", label: "景观空间单元" },
  { id: "custom", label: "自定义空间单元" },
  { id: "recent", label: "最近使用" },
  { id: "favorite", label: "收藏" }
];

export function UnitLibrary({ project }: { project: Project }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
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
      <div className="border-b border-slate-200 p-4">
        <h2 className="text-sm font-bold">SpaceUnit 空间单元库</h2>
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <Search size={16} className="text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="w-full bg-transparent text-sm outline-none" placeholder="搜索空间单元" />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {filters.map((item) => (
            <button key={item.id} onClick={() => setFilter(item.id)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${filter === item.id ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}>{item.label}</button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {units.map((unit) => (
          <UnitCard key={unit.id} unit={unit} active={selectedSpaceUnitId === unit.id} />
        ))}
      </div>
    </div>
  );
}
