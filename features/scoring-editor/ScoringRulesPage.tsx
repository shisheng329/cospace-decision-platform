"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ScoringRulesPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "评分" : "Scoring"}
          title={locale === "zh" ? "评分规则" : "Scoring rules"}
          description={locale === "zh"
            ? "查看空间方案评估使用的维度、指标、权重、公式引用与参数。"
            : "Review the dimensions, indicators, weights, formula references, and parameters used to evaluate spatial layouts."}
        />
        <div className="mb-4 flex flex-wrap gap-2 text-xs text-slate-500">
          <span className="rounded-full bg-blue-50 px-3 py-1 font-bold text-blue-700">{project.scoringRuleSet.formulaVersion}</span>
          <span className="rounded-full bg-slate-100 px-3 py-1">{project.scoringRuleSet.version}</span>
          <span className="rounded-full bg-slate-100 px-3 py-1">{project.scoringTargets.parameters.length} {locale === "zh" ? "项参数" : "parameters"}</span>
        </div>
        <div className="grid gap-4">
          {project.scoringRuleSet.dimensions.map((dimension) => (
            <Card key={dimension.id} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-bold">{t(dimension.name)}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t(dimension.description)}</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs font-bold text-slate-500">{locale === "zh" ? "权重" : "Weight"} {dimension.weight}</span>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {dimension.indicators.map((indicator) => (
                  <div key={indicator.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold">{t(indicator.name)}</span>
                      <span className="text-xs font-semibold text-blue-700">{indicator.weight}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{t(indicator.description)}</p>
                    <dl className="mt-2 grid gap-1 text-[11px] text-slate-500">
                      <div><dt className="inline font-semibold">Formula:</dt> <dd className="inline">{indicator.formulaId}</dd></div>
                      <div><dt className="inline font-semibold">Raw unit:</dt> <dd className="inline">{indicator.rawUnit}</dd></div>
                      <div><dt className="inline font-semibold">Parameters:</dt> <dd className="inline">{indicator.targetRefs?.join(", ") || "--"}</dd></div>
                      <div><dt className="inline font-semibold">Status:</dt> <dd className="inline">{indicator.status ?? "--"}</dd></div>
                    </dl>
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