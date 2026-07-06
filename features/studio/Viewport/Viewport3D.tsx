"use client";

import type { Project } from "@/domain/types";
import { getRotatedFootprint } from "@/engines/geometry-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

export function Viewport3D({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  return (
    <div className={`flex h-full items-center justify-center bg-slate-100 p-6 ${rotationMode ? "cursor-grab" : ""}`}>
      <div className="relative h-[520px] w-[760px] overflow-hidden rounded-lg border border-slate-300 bg-white shadow-panel" style={{ perspective: 900 }}>
        <div className="absolute left-4 top-4 z-10 max-w-md rounded-lg bg-white/95 px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm">
          <div className="font-bold text-blue-700">Mock 3D Preview</div>
          <div className="mt-1 font-normal leading-5">
            {locale === "zh" ? "当前为示意 3D Preview，真实模型数据接入后将替换为可交互三维模型。" : "This is a placeholder 3D Preview. Real model data will replace it with an interactive 3D scene later."}
          </div>
        </div>
        <div className="absolute bottom-4 right-4 z-10 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">mock / not CFD</div>
        <div className="absolute left-1/2 top-1/2 h-[360px] w-[520px] -translate-x-1/2 -translate-y-1/2 rotate-x-[62deg] rotate-z-[-38deg] border border-slate-300 bg-slate-50 shadow-inner">
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.18)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.18)_1px,transparent_1px)] bg-[size:22px_22px]" />
          {placedUnits.length === 0 ? (
            <div className="absolute left-1/2 top-1/2 w-48 -translate-x-1/2 -translate-y-1/2 rotate-z-[38deg] rotate-x-[-62deg] rounded-lg border border-dashed border-slate-300 bg-white/90 p-3 text-center text-xs text-slate-500">
              {locale === "zh" ? "暂无已放置空间单元，请回到 2D 视图放置。" : "No placed units yet. Place SpaceUnits in 2D first."}
            </div>
          ) : null}
          {placedUnits.map((placed) => {
            const unit = getUnitByPlacement(project, placed);
            if (!unit) return null;
            const footprint = getRotatedFootprint(unit, placed.rotationDeg);
            const height = Math.max(8, Math.min(86, unit.heightM * 2.2));
            return (
              <div
                key={placed.id}
                className="absolute rounded-sm border border-white/60 shadow-lg"
                style={{
                  left: placed.col * 22,
                  top: placed.row * 22,
                  width: footprint.w * 22,
                  height: footprint.h * 22,
                  backgroundColor: unit.color,
                  transform: `translateZ(${height}px)`,
                  boxShadow: `0 ${height / 3}px ${height / 2}px rgba(15, 23, 42, 0.22)`
                }}
                title={t(unit.name)}
              >
                <div className="flex h-full items-center justify-center text-[9px] font-bold text-white">{unit.heightM}m</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}