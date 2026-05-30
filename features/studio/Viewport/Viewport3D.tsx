"use client";

import type { Project } from "@/domain/types";
import { getRotatedFootprint } from "@/engines/geometry-engine";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

export function Viewport3D({ project }: { project: Project }) {
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  return (
    <div className={`flex h-full items-center justify-center bg-slate-100 p-8 ${rotationMode ? "cursor-grab" : ""}`}>
      <div className="relative h-[520px] w-[760px] rounded-lg border border-slate-300 bg-white shadow-panel" style={{ perspective: 900 }}>
        <div className="absolute left-1/2 top-1/2 h-[360px] w-[520px] -translate-x-1/2 -translate-y-1/2 rotate-x-[62deg] rotate-z-[-38deg] border border-slate-300 bg-slate-50">
          {placedUnits.map((placed) => {
            const unit = getUnitByPlacement(project, placed);
            if (!unit) return null;
            const footprint = getRotatedFootprint(unit, placed.rotationDeg);
            return (
              <div key={placed.id} className="absolute rounded-sm shadow-lg" style={{ left: placed.col * 22, top: placed.row * 22, width: footprint.w * 22, height: footprint.h * 22, backgroundColor: unit.color, transform: `translateZ(${Math.max(unit.heightM, 2)}px)` }}>
                <div className="flex h-full items-center justify-center text-[9px] font-bold text-white">{unit.heightM}m</div>
              </div>
            );
          })}
        </div>
        <div className="absolute left-4 top-4 rounded-lg bg-white/90 px-3 py-2 text-xs font-semibold text-slate-600">3D 简化体块占位 / GLB 后续接入</div>
      </div>
    </div>
  );
}
