"use client";

import { useEffect, useState } from "react";
import { formatRatio } from "@/features/space-units/unit-formatters";
import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatEvaluationMessage } from "../evaluation-messages";
import { getAvailableEvaluationLayers } from "../Layers/layer-availability";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import { formatUnitHeight } from "../unit-presentation";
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

  const zh = locale === "zh";
  const layoutId = useStudioStore((state) => state.activeLayoutId);
  const scope = `${project.id}:${layoutId ?? "draft"}`;
  const [history, setHistory] = useState<{ scope: string; score: number; generatedAt: string; delta?: number }>();

  useEffect(() => {
    if (evaluationStatus === "idle" || !placedUnits.length) {
      setHistory(undefined);
      return;
    }
    if (evaluationStatus !== "complete" || evaluationResult?.overallScore == null) return;
    const score = Number(evaluationResult.overallScore.toFixed(1));
    const { generatedAt } = evaluationResult;
    setHistory((last) => {
      if (last?.scope !== scope) return { scope, score, generatedAt };
      if (last.generatedAt === generatedAt) return last;
      return { scope, score, generatedAt, delta: Number((score - last.score).toFixed(1)) };
    });
  }, [evaluationResult, evaluationStatus, placedUnits.length, scope]);

  if (evaluationStatus === "idle") {
    const steps = zh
      ? ["从单元库选择建筑或景观", "点击白色空地，放下第一个单元", "查看评分，再保存到方案库"]
      : ["Choose a building or landscape", "Place it on open ground", "Check the score, then save to the gallery"];
    return (
      <div className="p-4">
        <h3 className="text-sm font-semibold text-slate-900">{zh ? "设计你的第一个方案" : "Create your first design"}</h3>
        <ol className="mt-3 space-y-3 text-xs">
          {steps.map((step, index) => {
            const active = index === (selectedSpaceUnitId ? 1 : 0);
            return (
              <li key={step} className={`flex items-center gap-2.5 ${active ? "font-semibold text-blue-800" : "text-slate-600"}`} aria-current={active ? "step" : undefined}>
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full font-medium ${active ? "bg-blue-600 text-white" : "bg-slate-100"}`}>{index + 1}</span>
                {step}
              </li>
            );
          })}
        </ol>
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
  const delta = history?.scope === scope && history.generatedAt === evaluationResult?.generatedAt ? history.delta : undefined;

  return (
    <div className="p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1" role="status">
        <span className="text-xs font-medium text-slate-600">{zh ? "综合评分" : "Overall"}</span>
        <strong className="text-2xl font-semibold tabular-nums text-blue-700">{overall?.toFixed(1) ?? "—"}</strong>
        {complete && delta != null && (
          <span className={`ml-auto text-xs font-medium ${delta > 0 ? "text-emerald-700" : delta < 0 ? "text-amber-800" : "text-slate-500"}`}>
            {zh ? "较上次评分 " : "Since last score "}{delta > 0 ? "+" : ""}{delta.toFixed(1)}
          </span>
        )}
      </div>
      {!complete && <p className="mt-1 text-xs leading-5 text-amber-800">
        {zh ? `已完成 ${evaluationResult?.completion.completedIndicators ?? 0}/12 项，缺失指标不计为零分。` : `${evaluationResult?.completion.completedIndicators ?? 0}/12 indicators available. Missing results do not count as zero.`}
      </p>}
      <p className="mb-2 mt-1 text-xs leading-5 text-slate-500">
        {zh ? `已放置 ${placedUnits.length} 个单元 · ${availableLayerCount} 个可用图层` : `${placedUnits.length} units · ${availableLayerCount} layers available`}
      </p>
      {evaluationResult && <RadarPanel project={project} evaluationResult={evaluationResult} />}
      <p className="my-2 text-xs leading-5 text-slate-500">{zh ? "日照和风环境为估算，供比较布局时参考。" : "Sunlight and wind are estimates for comparing designs."}</p>
      {selectedUnit ? (
        <div className="mb-3 border-l-2 border-blue-500 bg-blue-50/60 px-3 py-2 text-xs text-slate-700">
          <div className="font-bold text-blue-800">{locale === "zh" ? "当前选中单元" : "Selected unit"}: {t(selectedUnit.name)}</div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <span>{locale === "zh" ? "尺寸" : "Size"}: {selectedUnit.footprint.w} x {selectedUnit.footprint.h}</span>
            <span>{locale === "zh" ? "高度" : "Height"}: {formatUnitHeight(selectedUnit.heightM, locale)}</span>
            <span>{locale === "zh" ? "绿化" : "Green"}: {formatRatio(selectedUnit.metrics.greenRatio, locale)}</span>
            <span>{locale === "zh" ? "开放" : "Public"}: {formatRatio(selectedUnit.metrics.publicRatio, locale)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
