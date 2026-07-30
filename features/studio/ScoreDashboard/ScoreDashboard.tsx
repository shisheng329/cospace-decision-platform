"use client";

import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatEvaluationMessage } from "../evaluation-messages";
import { getAvailableEvaluationLayers } from "../Layers/layer-availability";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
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
  const recompute = useStudioStore((state) => state.recompute);

  if (evaluationStatus === "idle") {
    return (
      <div className="p-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h3 className="text-sm font-bold text-slate-800">{locale === "zh" ? "尚未开始评价" : "Evaluation has not started"}</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">{locale === "zh" ? "请先在画布中放置空间单元，系统将自动计算当前方案。" : "Place a SpaceUnit on the canvas to evaluate the current layout."}</p>
        </div>
      </div>
    );
  }

  if (evaluationStatus === "calculating") {
    return (
      <div className="p-4">
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-4">
          <h3 className="text-sm font-bold text-blue-800">{locale === "zh" ? "正在计算评价" : "Calculating evaluation"}</h3>
          <p className="mt-1 text-xs text-blue-600">{locale === "zh" ? "正在基于最新布局重新计算五维十二项指标…" : "Recalculating all 12 indicators for the latest layout..."}</p>
        </div>
      </div>
    );
  }

  if (evaluationStatus === "failed") {
    return (
      <div className="p-4">
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
          <h3 className="text-sm font-bold text-rose-800">{locale === "zh" ? "评价失败" : "Evaluation failed"}</h3>
          <p className="mt-1 text-xs leading-5 text-rose-700">{formatEvaluationMessage(evaluationError, locale)}</p>
          <button type="button" onClick={() => recompute(project)} className="mt-3 rounded-md bg-white px-3 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
            {locale === "zh" ? "重新计算" : "Recalculate"}
          </button>
        </div>
      </div>
    );
  }

  const selectedPlaced = placedUnits.find((placed) => placed.id === selectedPlacedId);
  const selectedUnit = selectedPlaced ? getUnitByPlacement(project, selectedPlaced) : project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const complete = evaluationStatus === "complete";
  const overall = complete ? evaluationResult?.overallScore : null;
  const availableLayerCount = getAvailableEvaluationLayers(environmentLayers).length;
  const statusText = complete
    ? (locale === "zh" ? "platform_v2 五维十二指标评估" : "platform_v2 evaluation: 5 dimensions, 12 indicators")
    : (locale === "zh"
        ? `已完成 ${evaluationResult?.completion.completedIndicators ?? 0}/12 项；缺失指标不会折算为 0 分。`
        : `${evaluationResult?.completion.completedIndicators ?? 0}/12 indicators complete; missing results are not shown as zero.`);

  return (
    <div className="p-3">
      <div className="mb-3">
        <div className="text-4xl font-extrabold text-blue-600">{overall === null || overall === undefined ? "--" : Number(overall.toFixed(1))}</div>
        <p className={`mt-0.5 text-xs ${complete ? "text-slate-500" : "text-amber-700"}`}>{statusText}</p>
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
      {evaluationResult ? <RadarPanel project={project} evaluationResult={evaluationResult} /> : null}
      {evaluationResult ? <IndicatorAccordion project={project} evaluationResult={evaluationResult} /> : null}
    </div>
  );
}