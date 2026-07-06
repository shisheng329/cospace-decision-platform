"use client";

import { useState } from "react";
import type { Project, ScoreResult } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";

export function IndicatorAccordion({ project, scoreResult }: { project: Project; scoreResult?: ScoreResult }) {
  const { locale, t } = useLocale();
  const [openDimensionId, setOpenDimensionId] = useState<string | undefined>(project.scoringRuleSet.dimensions[0]?.id);
  return (
    <div className="space-y-2">
      {project.scoringRuleSet.dimensions.map((dimension) => {
        const dimensionScore = scoreResult?.dimensions.find((item) => item.dimensionId === dimension.id);
        const open = openDimensionId === dimension.id;
        return (
          <div key={dimension.id} className="rounded-lg border border-slate-200">
            <button onClick={() => setOpenDimensionId(open ? undefined : dimension.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-bold">
              <span>{t(dimension.name)}</span>
              <span className="text-blue-600">{dimensionScore?.score ?? 0}</span>
            </button>
            {open ? (
              <div className="space-y-2 border-t border-slate-200 p-3">
                {dimension.indicators.map((indicator) => {
                  const indicatorScore = dimensionScore?.indicators.find((item) => item.indicatorId === indicator.id);
                  const tooltip = `${t(indicator.helpText)} ${locale === "zh" ? "权重" : "Weight"} ${indicator.weight}. ${locale === "zh" ? "公式摘要" : "Formula"}: ${indicator.formulaTemplateId}. ${locale === "zh" ? "变量来源" : "Variable source"}: mock.`;
                  return (
                    <div key={indicator.id} title={tooltip} className="rounded-lg bg-slate-50 p-2 text-xs">
                      <div className="flex justify-between font-semibold"><span>{t(indicator.name)}</span><span>{indicatorScore?.score ?? 0}</span></div>
                      <p className="mt-1 text-slate-500">{t(indicator.description)}</p>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
