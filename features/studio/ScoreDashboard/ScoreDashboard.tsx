"use client";

import type { Project } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { IndicatorAccordion } from "./IndicatorAccordion";
import { RadarPanel } from "./RadarPanel";

export function ScoreDashboard({ project }: { project: Project }) {
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const scoreResult = useStudioStore((state) => state.scoreResult);
  const simulationResult = useStudioStore((state) => state.simulationResult);
  return (
    <div className="p-4">
      <div className="mb-4">
        <div className="text-xs font-bold uppercase tracking-widest text-slate-400">评分仪表盘</div>
        <div className="mt-2 text-4xl font-extrabold text-blue-600">{scoreResult?.overallScore ?? 0}</div>
        <p className="mt-1 text-xs text-slate-500">Mock score / formulas are TODO</p>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-3"><div className="text-slate-400">已放置</div><div className="text-lg font-bold">{placedUnits.length}</div></div>
        <div className="rounded-lg bg-slate-50 p-3"><div className="text-slate-400">图层结果</div><div className="text-lg font-bold">{simulationResult?.layers.length ?? 0}</div></div>
      </div>
      <RadarPanel project={project} scoreResult={scoreResult} />
      <IndicatorAccordion project={project} scoreResult={scoreResult} />
    </div>
  );
}
