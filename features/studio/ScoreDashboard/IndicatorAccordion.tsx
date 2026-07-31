"use client";

import { useState } from "react";
import type { EvaluationResult, IndicatorStatus, Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatEvaluationMessage } from "../evaluation-messages";

const statusLabels: Record<IndicatorStatus, { zh: string; en: string }> = {
  complete: { zh: "已完成", en: "Complete" },
  estimated: { zh: "简化评估", en: "Estimated" },
  incomplete: { zh: "数据不完整", en: "Incomplete" },
  invalid: { zh: "无效", en: "Invalid" }
};

function formatNumber(value: number | null, digits = 2) {
  return value === null ? "--" : Number(value.toFixed(digits)).toString();
}

export function IndicatorAccordion({ project, evaluationResult }: { project: Project; evaluationResult?: EvaluationResult }) {
  const { locale, t } = useLocale();
  const [openDimensionId, setOpenDimensionId] = useState<string | undefined>(project.scoringRuleSet.dimensions[0]?.id);
  return (
    <div className="space-y-2">
      {project.scoringRuleSet.dimensions.map((dimension) => {
        const dimensionResult = evaluationResult?.dimensions.find((item) => item.dimensionId === dimension.id);
        const open = openDimensionId === dimension.id;
        return (
          <div key={dimension.id} className="rounded-lg border border-slate-200">
            <button onClick={() => setOpenDimensionId(open ? undefined : dimension.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-bold">
              <span>{t(dimension.name)}</span>
              <span className={dimensionResult?.score === null ? "text-amber-600" : "text-blue-600"}>{formatNumber(dimensionResult?.score ?? null, 1)}</span>
            </button>
            {open ? (
              <div className="space-y-2 border-t border-slate-200 p-3">
                {dimension.indicators.map((indicator) => {
                  const result = dimensionResult?.indicators.find((item) => item.indicatorId === indicator.id);
                  const status = result?.status ?? "incomplete";
                  return (
                    <div key={indicator.id} className="rounded-lg bg-slate-50 p-2 text-xs">
                      <div className="flex items-start justify-between gap-2 font-semibold">
                        <span>{t(indicator.name)}</span>
                        <span className={result?.score === null ? "text-amber-600" : "text-blue-600"}>{formatNumber(result?.score ?? null, 1)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-slate-500">
                        <span>{t(statusLabels[status])}</span>
                        <span>{indicator.formulaId}</span>
                        <span>{locale === "zh" ? "权重" : "Weight"} {indicator.weight}</span>
                      </div>
                      <p className="mt-1 text-slate-500">{t(indicator.description)}</p>
                      {result ? <p className="mt-1 text-slate-500">{locale === "zh" ? "原始值" : "Raw"}: {formatNumber(result.rawValue)} {result.rawUnit}</p> : null}
                      {result?.warnings.length ? (
                        <div className="mt-1 space-y-1 text-amber-700">
                          {result.warnings.map((warning) => <p key={warning}>{formatEvaluationMessage(warning, locale)}</p>)}
                        </div>
                      ) : null}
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