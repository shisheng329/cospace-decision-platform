"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from "recharts";
import type { EvaluationResult, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { closeStudyEvidence, openStudyEvidence } from "@/features/study/study-view-lifecycle";

const labelPositions = [
  "left-1/2 top-0 -translate-x-1/2",
  "right-0 top-[27%]",
  "right-[6%] bottom-[7%]",
  "left-[6%] bottom-[7%]",
  "left-0 top-[27%]"
];

export function RadarPanel({ project, evaluationResult }: { project: Project; evaluationResult?: EvaluationResult }) {
  const { locale, t } = useLocale();
  const detailsRef = useRef<HTMLDivElement>(null);
  const [radar, setRadar] = useState(false);
  const [selectedDimensionId, setSelectedDimensionId] = useState<string>();
  const dimensions = useMemo(() => project.scoringRuleSet.dimensions.map((dimension) => ({ ...dimension, score: evaluationResult?.dimensions.find((item) => item.dimensionId === dimension.id)?.score ?? null })), [evaluationResult, project.scoringRuleSet.dimensions]);
  const data = dimensions.map((dimension) => ({ dimension: t(dimension.name), score: dimension.score }));
  const selected = dimensions.find((dimension) => dimension.id === selectedDimensionId);

  function closeEvidence(id: string) {
    void closeStudyEvidence(`dimension:${id}`);
  }

  function toggleDimension(id: string) {
    if (selectedDimensionId) closeEvidence(selectedDimensionId);
    if (selectedDimensionId === id) { setSelectedDimensionId(undefined); return; }
    const dimension = dimensions.find((item) => item.id === id);
    openStudyEvidence(`dimension:${id}`, {
      evidenceKind: "evaluation_dimension",
      evidenceId: id,
      displayedScore: dimension?.score
    });
    setSelectedDimensionId(id);
  }

  useEffect(() => {
    if (!selectedDimensionId) return;
    detailsRef.current?.scrollIntoView?.({ block: "nearest" });
    const activeDimensionId = selectedDimensionId;
    function close(event: KeyboardEvent) { if (event.key === "Escape") { closeEvidence(activeDimensionId); setSelectedDimensionId(undefined); } }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selectedDimensionId]);

  return <section aria-label={locale === "zh" ? "五个评价维度" : "Five evaluation dimensions"} data-testid="radar-dimension-navigator">
    <div className="flex items-center justify-between gap-1 border-t border-slate-200 pt-1 text-xs text-slate-500">
      <span>{locale === "zh" ? "点击评分项查看明细" : "Select a score for details"}</span>
      <button type="button" className="shrink-0 rounded px-1.5 py-1 text-blue-700 hover:bg-blue-50" onClick={() => setRadar(!radar)}>
        {radar ? (locale === "zh" ? "条形图" : "Bars") : (locale === "zh" ? "雷达图" : "Radar")}
      </button>
    </div>
    <div className={radar ? "relative mx-auto h-52 max-w-[300px]" : "mt-1"}>
      {radar && <div className="absolute inset-5"><ResponsiveContainer width="100%" height="100%"><RadarChart data={data}><PolarGrid /><PolarAngleAxis dataKey="dimension" tick={false} /><Radar dataKey="score" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.25} connectNulls={false} /></RadarChart></ResponsiveContainer></div>}
      {dimensions.map((dimension, index) => {
        const active = selectedDimensionId === dimension.id;
        const score = dimension.score == null ? "—" : dimension.score.toFixed(1);
        if (!radar) return (
          <button type="button" key={dimension.id} data-testid={`radar-dimension-${dimension.id}`} aria-pressed={active}
            onClick={() => toggleDimension(dimension.id)}
            className="grid min-h-7 w-full grid-cols-[42%_1fr_36px] items-center gap-2 rounded px-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:text-blue-900">
            <span>{t(dimension.name)}</span>
            <span className="h-1.5 overflow-hidden rounded-sm bg-slate-100" aria-hidden="true">
              {dimension.score != null && <span className="block h-full bg-blue-500" style={{ width: `${dimension.score}%` }} />}
            </span>
            <span className="text-right font-semibold tabular-nums">{score}</span>
          </button>
        );
        return <button key={dimension.id} type="button" data-testid={`radar-dimension-${dimension.id}`} aria-pressed={active} aria-label={`${t(dimension.name)} ${dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}`} onClick={() => toggleDimension(dimension.id)} className={`absolute min-h-9 min-w-16 rounded-md px-1.5 py-1 text-center text-[9px] font-bold leading-3 focus:outline-none focus:ring-2 focus:ring-blue-400 ${labelPositions[index] ?? "left-1/2 top-1/2"} ${active ? "bg-blue-100 text-blue-800" : "bg-white/90 text-slate-600 hover:bg-blue-50"}`}><span className="block">{t(dimension.name)}</span><span className="text-blue-600">{dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}</span></button>;
      })}
    </div>
    {selected ? <div ref={detailsRef} role="dialog" aria-label={`${t(selected.name)} ${locale === "zh" ? "详情" : "details"}`} data-testid="radar-dimension-details" className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-xs">
      <div className="flex items-start justify-between gap-2"><div><h4 className="font-extrabold text-blue-900">{t(selected.name)}</h4><p className="text-lg font-extrabold text-blue-700">{selected.score === null ? "--" : Number(selected.score.toFixed(1))}</p></div><button type="button" aria-label={locale === "zh" ? "关闭维度详情" : "Close dimension details"} onClick={() => { closeEvidence(selected.id); setSelectedDimensionId(undefined); }} className="rounded px-2 py-1 font-bold text-blue-700 hover:bg-white">×</button></div>
      <p className="mt-1 leading-4 text-slate-700">{locale === "zh" ? "占总分" : "Overall weight"} {new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(selected.weight)} {t(selected.description)}</p>
      <div className="mt-2 space-y-1">
        {selected.indicators.map((indicator) => {
          const result = evaluationResult?.dimensions.find((item) => item.dimensionId === selected.id)?.indicators.find((item) => item.indicatorId === indicator.id);
          return (
            <div key={indicator.id} className="rounded bg-white/90 px-2 py-1.5">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>{t(indicator.name)}{result?.estimated && (locale === "zh" ? "（估算）" : " (estimate)")}</span>
                <span className="text-blue-700">{result?.score?.toFixed(1) ?? "—"}</span>
              </div>
              <p className="mt-1 leading-5 text-slate-600">{t(indicator.description)}</p>
            </div>
          );
        })}
      </div>
    </div> : null}
  </section>;
}
