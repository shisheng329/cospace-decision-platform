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
          description={locale === "zh" ? "五维十二指标来自 mock scoring-rules.json；真实公式全部保留 TODO。" : "The five dimensions and twelve indicators come from mock scoring-rules.json; real formulas remain TODO."}
        />
        <div className="grid gap-4">
          {project.scoringRuleSet.dimensions.map((dimension) => (
            <Card key={dimension.id} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-bold">{t(dimension.name)}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t(dimension.description)}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold text-slate-500">{locale === "zh" ? "权重" : "weight"} {dimension.weight}</span>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {dimension.indicators.map((indicator) => <div key={indicator.id} className="rounded-lg bg-slate-50 p-3 text-sm">{t(indicator.name)} / {indicator.formulaTemplateId}</div>)}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
