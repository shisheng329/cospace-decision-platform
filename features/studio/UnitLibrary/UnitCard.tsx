"use client";

import { RotateCw } from "lucide-react";
import type { SpaceUnit } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { UnitTooltip } from "./UnitTooltip";

export function UnitCard({ unit, active }: { unit: SpaceUnit; active: boolean }) {
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  return (
    <button onClick={() => selectSpaceUnit(unit.id)} className={`group relative w-full rounded-lg border p-3 text-left transition ${active ? "border-blue-300 bg-blue-50 shadow-sm" : "border-slate-200 bg-white hover:border-blue-200 hover:shadow-sm"}`}>
      <div className="flex gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white" style={{ backgroundColor: unit.color }}>
          {unit.footprint.w}x{unit.footprint.h}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold text-slate-900">{unit.name.zh}</div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
            <span>{unit.category}</span>
            <span>{unit.heightM}m</span>
            {unit.rotatable ? <RotateCw size={12} /> : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {unit.tags.slice(0, 2).map((tag) => (
              <span key={tag.en} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{tag.zh}</span>
            ))}
          </div>
        </div>
      </div>
      <UnitTooltip unit={unit} />
    </button>
  );
}
