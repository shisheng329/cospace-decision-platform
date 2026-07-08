"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function SimulationSettingsPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "模拟" : "Simulation"}
          title={locale === "zh" ? "模拟规则" : "Simulation rules"}
          description={locale === "zh" ? "Prototype 0.1 使用 mock 图层规则，不做高精度 CFD。" : "Prototype 0.1 uses mock layer rules and does not run high-fidelity CFD."}
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {project.simulationRuleSet.layers.map((layer) => (
            <Card key={layer.id} className="p-4">
              <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{layer.id}</div>
              <h2 className="mt-2 font-bold">{t(layer.name)}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">{t(layer.description)}</p>
              <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">{t(layer.legend)}</p>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
