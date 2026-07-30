"use client";

import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { getAvailableEvaluationLayers } from "../Layers/layer-availability";
import { formatUnitHeight } from "../unit-presentation";
import { IndicatorAccordion } from "./IndicatorAccordion";
import { RadarPanel } from "./RadarPanel";

export function ScoreDashboard({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const evaluationResult = useStudioStore((state) => state.evaluationResult);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const evaluationError = useStudioStore((state) => state.evaluationError);
  const selectedPlaced = placedUnits.find((placed) => placed.id === selectedPlacedId);
  const selectedUnit = selectedPlaced ? getUnitByPlacement(project, selectedPlaced) : project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const overall = evaluationResult?.overallScore;
  const availableLayerCount = getAvailableEvaluationLayers(environmentLayers).length;

  const statusText = evaluationStatus === "calculating"
    ? (locale === "zh" ? "正在重新评估当前方案…" : "Re-evaluating the current layout...")
    : evaluationStatus === "failed"
      ? (locale === "zh" ? `评估失败：${evaluationError ?? "未知错误"}` : `Evaluation failed: ${evaluationError ?? "unknown error"}`)
      : evaluationResult?.overallScore === null
        ? (locale === "zh"
            ? `已完成 ${evaluationResult.completion.completedIndicators}/12 项；缺失指标不会折算为 0 分。`
            : `${evaluationResult.completion.completedIndicators}/12 indicators complete; missing results are not shown as zero.`)
        : (locale === "zh" ? "platform_v2 五维十二指标评估" : "platform_v2 evaluation: 5 dimensions, 12 indicators");

  return (
    <div className="p-3">
      <div className="mb-3">
        <div className="text-4xl font-extrabold text-blue-600">{overall === null || overall === undefined ? "--" : Number(overall.toFixed(1))}</div>
        <p className={`mt-0.5 text-xs ${evaluationStatus === "failed" || overall === null ? "text-amber-700" : "text-slate-500"}`}>{statusText}</p>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-400">{locale === "zh" ? "已放置" : "Placed"}</div><div className="text-lg font-bold">{placedUnits.length}</div></div>
        <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-400">{locale === "zh" ? "可用图层" : "Available layers"}</div><div className="text-lg font-bold">{availableLayerCount}</div></div>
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
      <RadarPanel project={project} evaluationResult={evaluationResult} />
      <IndicatorAccordion project={project} evaluationResult={evaluationResult} />
    </div>
  );
}