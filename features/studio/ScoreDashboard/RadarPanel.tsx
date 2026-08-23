"use client";

import { useEffect, useMemo, useState } from "react";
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
    const activeDimensionId = selectedDimensionId;
    function close(event: KeyboardEvent) { if (event.key === "Escape") { closeEvidence(activeDimensionId); setSelectedDimensionId(undefined); } }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selectedDimensionId]);

  return <section aria-label={locale === "zh" ? "五个评价维度" : "Five evaluation dimensions"} data-testid="radar-dimension-navigator">
    <div className="relative mx-auto h-52 max-w-[300px]">
      <div className="absolute inset-5"><ResponsiveContainer width="100%" height="100%"><RadarChart data={data}><PolarGrid /><PolarAngleAxis dataKey="dimension" tick={false} /><Radar dataKey="score" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.25} connectNulls={false} /></RadarChart></ResponsiveContainer></div>
      {dimensions.map((dimension, index) => {
        const active = selectedDimensionId === dimension.id;
        return <button key={dimension.id} type="button" data-testid={`radar-dimension-${dimension.id}`} aria-pressed={active} aria-label={`${t(dimension.name)} ${dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}`} onClick={() => toggleDimension(dimension.id)} className={`absolute min-h-9 min-w-16 rounded-md px-1.5 py-1 text-center text-[9px] font-bold leading-3 focus:outline-none focus:ring-2 focus:ring-blue-400 ${labelPositions[index] ?? "left-1/2 top-1/2"} ${active ? "bg-blue-100 text-blue-800" : "bg-white/90 text-slate-600 hover:bg-blue-50"}`}><span className="block">{t(dimension.name)}</span><span className="text-blue-600">{dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}</span></button>;
      })}
    </div>
    {selected ? <div role="dialog" aria-label={`${t(selected.name)} ${locale === "zh" ? "详情" : "details"}`} data-testid="radar-dimension-details" className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-xs">
      <div className="flex items-start justify-between gap-2"><div><h4 className="font-extrabold text-blue-900">{t(selected.name)}</h4><p className="text-lg font-extrabold text-blue-700">{selected.score === null ? "--" : Number(selected.score.toFixed(1))}</p></div><button type="button" aria-label={locale === "zh" ? "关闭维度详情" : "Close dimension details"} onClick={() => { closeEvidence(selected.id); setSelectedDimensionId(undefined); }} className="rounded px-2 py-1 font-bold text-blue-700 hover:bg-white">×</button></div>
      <p className="mt-1 leading-4 text-slate-700">{t(selected.description)}</p>
      <div className="mt-2 space-y-1">{selected.indicators.map((indicator) => { const result = evaluationResult?.dimensions.find((item) => item.dimensionId === selected.id)?.indicators.find((item) => item.indicatorId === indicator.id); return <div key={indicator.id} className="flex items-center justify-between rounded bg-white/80 px-2 py-1"><span>{t(indicator.name)}</span><span className="font-bold text-blue-700">{result?.score === null || result?.score === undefined ? "--" : Number(result.score.toFixed(1))}</span></div>; })}</div>
    </div> : null}
  </section>;
}
