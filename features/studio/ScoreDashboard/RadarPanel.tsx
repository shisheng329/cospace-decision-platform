"use client";

import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from "recharts";
import type { EvaluationResult, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";

export function RadarPanel({ project, evaluationResult }: { project: Project; evaluationResult?: EvaluationResult }) {
  const { t } = useLocale();
  const data = project.scoringRuleSet.dimensions.map((dimension) => ({
    dimension: t(dimension.name),
    score: evaluationResult?.dimensions.find((item) => item.dimensionId === dimension.id)?.score ?? null
  }));

  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data}>
          <PolarGrid />
          <PolarAngleAxis dataKey="dimension" tick={{ fontSize: 10 }} />
          <Radar dataKey="score" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.25} connectNulls={false} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}