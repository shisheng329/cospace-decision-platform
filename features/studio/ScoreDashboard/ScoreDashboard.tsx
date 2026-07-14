"use client";

import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { formatUnitHeight } from "../unit-presentation";
import { IndicatorAccordion } from "./IndicatorAccordion";
import { RadarPanel } from "./RadarPanel";

export function ScoreDashboard({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const scoreResult = useStudioStore((state) => state.scoreResult);
  const simulationResult = useStudioStore((state) => state.simulationResult);
  const selectedPlaced = placedUnits.find((placed) => placed.id === selectedPlacedId);
  const selectedUnit = selectedPlaced ? getUnitByPlacement(project, selectedPlaced) : project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);

  return (
    <div className="p-3">
      <div className="mb-3">
        <div className="text-4xl font-extrabold text-blue-600">{scoreResult?.overallScore ?? 0}</div>
        <p className="mt-0.5 text-xs text-slate-500">{locale === "zh" ? "真实评分公式待接入，当前评分仅为测试结果" : "Real scoring formulas are pending; current scores are test results only"}</p>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-400">{locale === "zh" ? "已放置" : "Placed"}</div><div className="text-lg font-bold">{placedUnits.length}</div></div>
        <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-400">{locale === "zh" ? "启用图层" : "Layers"}</div><div className="text-lg font-bold">{simulationResult?.layers.length ?? 0}</div></div>
      </div>
      {selectedUnit ? (
        <div className="mb-3 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-slate-700">
          <div className="font-bold text-blue-800">{locale === "zh" ? "当前选中单元" : "Selected unit"}: {t(selectedUnit.name)}</div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <span>{locale === "zh" ? "尺寸" : "Size"}: {selectedUnit.footprint.w} x {selectedUnit.footprint.h}</span>
            <span>{locale === "zh" ? "高度" : "Height"}: {formatUnitHeight(selectedUnit.heightM, locale)}</span>
            <span>{locale === "zh" ? "绿化" : "Green"}: {Math.round((selectedUnit.metrics.greenRatio ?? 0) * 100)}%</span>
            <span>{locale === "zh" ? "开放" : "Public"}: {Math.round((selectedUnit.metrics.publicRatio ?? 0) * 100)}%</span>
          </div>
        </div>
      ) : null}
      <RadarPanel project={project} scoreResult={scoreResult} />
      <IndicatorAccordion project={project} scoreResult={scoreResult} />
    </div>
  );
}
