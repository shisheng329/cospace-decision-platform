"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ScoringRulesPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const weight = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });

  return (
    <>
      <ProjectNav project={project} />
      <div className="page-wrap py-9">
        <SectionTitle
          title={locale === "zh" ? "评分规则" : "Scoring rules"}
          description={locale === "zh"
            ? "每一项占总分的比例叫“权重”。占比越大，同样的分数变化对总分的影响就越大。展开计算细节可以查看公式和参数。"
            : "A higher weight means the same change in a score has a larger effect on the total. Expand the calculation details for formulas and parameters."}
        />
        <details className="mb-5 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium">{locale === "zh" ? "规则版本和参数" : "Rule versions and parameters"}</summary>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-2 text-[13px]">
            <span className="font-medium text-slate-900">{project.scoringRuleSet.formulaVersion}</span>
            <span className="border-l border-slate-300 pl-5">{project.scoringRuleSet.version}</span>
            <span className="border-l border-slate-300 pl-5">{project.scoringTargets.parameters.length} {locale === "zh" ? "项参数" : "parameters"}</span>
          </div>
        </details>
        <div className="grid gap-4">
          {project.scoringRuleSet.dimensions.map((dimension) => (
            <Card key={dimension.id} className="min-w-0 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">{t(dimension.name)}</h2>
                  {t(dimension.description) && <p className="mt-1 text-sm text-slate-500">{t(dimension.description)}</p>}
                </div>
                <span className="shrink-0 text-sm font-semibold text-blue-700">{locale === "zh" ? "占总分" : "Overall weight"} {weight.format(dimension.weight)}</span>
              </div>
              <div className="mt-5 grid gap-x-8 gap-y-5 md:grid-cols-[repeat(auto-fit,minmax(21rem,1fr))]">
                {dimension.indicators.map((indicator) => (
                  <div key={indicator.id} className="min-w-0 border-t border-slate-200 pt-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold">{t(indicator.name)}</span>
                      <span className="shrink-0 text-xs font-medium text-slate-600">{locale === "zh" ? "占本项" : "Within category"} {weight.format(indicator.weight)}</span>
                    </div>
                    <p className="mt-1 text-[13px] leading-5 text-slate-600">{t(indicator.description)}</p>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs font-medium text-blue-700">{locale === "zh" ? "计算细节" : "Calculation details"}</summary>
                      <dl className="mt-2 grid gap-1.5 text-xs text-slate-600 [&>div]:grid [&>div]:grid-cols-[5.5rem_minmax(0,1fr)] [&_dd]:break-words [&_dt]:text-slate-500">
                        <div><dt>{locale === "zh" ? "公式" : "Formula"}</dt><dd>{indicator.formulaId}</dd></div>
                        <div><dt>{locale === "zh" ? "原始单位" : "Raw unit"}</dt><dd>{indicator.rawUnit}</dd></div>
                        <div><dt>{locale === "zh" ? "参数" : "Parameters"}</dt><dd>{indicator.targetRefs?.join(", ") || "--"}</dd></div>
                        <div><dt>{locale === "zh" ? "状态" : "Status"}</dt><dd>{indicator.status ?? "--"}</dd></div>
                      </dl>
                    </details>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
