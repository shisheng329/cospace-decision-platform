import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ScoringRulesPage({ project }: { project: Project }) {
  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle eyebrow="Scoring" title="评分规则" description="五维十二指标来自 mock scoring-rules.json；真实公式全部保留 TODO。" />
        <div className="grid gap-4">
          {project.scoringRuleSet.dimensions.map((dimension) => (
            <Card key={dimension.id} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-bold">{dimension.name.zh}</h2>
                  <p className="mt-1 text-sm text-slate-500">{dimension.description.zh}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold text-slate-500">weight {dimension.weight}</span>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {dimension.indicators.map((indicator) => <div key={indicator.id} className="rounded-lg bg-slate-50 p-3 text-sm">{indicator.name.zh} / {indicator.formulaTemplateId}</div>)}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}