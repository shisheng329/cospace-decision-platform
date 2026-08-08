"use client";

import { useEffect, useMemo, useState } from "react";
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from "recharts";
import type { EvaluationResult, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useDecisionAssistantStore } from "../decision-assistant-store";

export function RadarPanel({ project, evaluationResult }: { project: Project; evaluationResult?: EvaluationResult }) {
  const { locale, t } = useLocale();
  const [selectedDimensionId, setSelectedDimensionId] = useState<string>();
  const setProposalInput = useDecisionAssistantStore((state) => state.setProposalInput);
  const dimensions = useMemo(() => project.scoringRuleSet.dimensions.map((dimension) => ({
    ...dimension,
    score: evaluationResult?.dimensions.find((item) => item.dimensionId === dimension.id)?.score ?? null
  })), [evaluationResult, project.scoringRuleSet.dimensions]);
  const data = dimensions.map((dimension) => ({ dimension: t(dimension.name), score: dimension.score }));
  const selected = dimensions.find((dimension) => dimension.id === selectedDimensionId);

  useEffect(() => {
    if (!selectedDimensionId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setSelectedDimensionId(undefined);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDimensionId]);

  function toggleDimension(dimensionId: string) {
    setSelectedDimensionId((current) => current === dimensionId ? undefined : dimensionId);
  }

  function viewSuggestions() {
    const intent = locale === "zh" ? `改善${selected ? t(selected.name) : "当前维度"}` : `Improve ${selected ? t(selected.name) : "this dimension"}`;
    setProposalInput(intent);
    window.setTimeout(() => document.getElementById("decision-requirement")?.focus(), 0);
  }

  return (
    <section aria-label={locale === "zh" ? "五个评价维度" : "Five evaluation dimensions"} data-testid="radar-dimension-navigator">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data}>
            <PolarGrid />
            <PolarAngleAxis dataKey="dimension" tick={{ fontSize: 10 }} />
            <Radar dataKey="score" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.25} connectNulls={false} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <div className="grid grid-cols-2 gap-1.5" role="list" aria-label={locale === "zh" ? "选择评价维度" : "Choose an evaluation dimension"}>
        {dimensions.map((dimension) => {
          const active = selectedDimensionId === dimension.id;
          return <button key={dimension.id} type="button" data-testid={`radar-dimension-${dimension.id}`} aria-pressed={active} aria-label={`${t(dimension.name)} ${dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}`} onClick={() => toggleDimension(dimension.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleDimension(dimension.id); } }} className={`min-h-10 rounded-md border px-2 py-1 text-left text-[10px] font-bold focus:outline-none focus:ring-2 focus:ring-blue-400 ${active ? "border-blue-400 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-blue-50"}`}><span className="block truncate">{t(dimension.name)}</span><span className="text-blue-600">{dimension.score === null ? "--" : Number(dimension.score.toFixed(1))}</span></button>;
        })}
      </div>
      {selected ? <div role="dialog" aria-label={`${t(selected.name)} ${locale === "zh" ? "详情" : "details"}`} data-testid="radar-dimension-details" tabIndex={-1} className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs">
        <div className="flex items-start justify-between gap-2"><div><h4 className="font-extrabold text-blue-900">{t(selected.name)}</h4><p className="mt-0.5 text-lg font-extrabold text-blue-700">{selected.score === null ? "--" : Number(selected.score.toFixed(1))}</p></div><button type="button" aria-label={locale === "zh" ? "关闭维度详情" : "Close dimension details"} onClick={() => setSelectedDimensionId(undefined)} className="rounded px-2 py-1 font-bold text-blue-700 hover:bg-white">×</button></div>
        <p className="mt-2 leading-4 text-slate-700">{t(selected.description)}</p>
        <div className="mt-2 space-y-1">{selected.indicators.map((indicator) => { const result = evaluationResult?.dimensions.find((item) => item.dimensionId === selected.id)?.indicators.find((item) => item.indicatorId === indicator.id); return <div key={indicator.id} className="flex items-center justify-between rounded bg-white/80 px-2 py-1"><span>{t(indicator.name)}</span><span className="font-bold text-blue-700">{result?.score === null || result?.score === undefined ? "--" : Number(result.score.toFixed(1))}</span></div>; })}</div>
        <button type="button" data-testid="radar-view-suggestions" onClick={viewSuggestions} className="mt-2 w-full rounded-md bg-blue-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700">{locale === "zh" ? "查看改善建议" : "View improvement suggestions"}</button>
      </div> : null}
    </section>
  );
}
