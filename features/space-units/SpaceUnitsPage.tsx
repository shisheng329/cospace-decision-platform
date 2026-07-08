"use client";

import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project, UnitCategory } from "@/domain/types";

const categoryLabels: Record<UnitCategory, { zh: string; en: string }> = {
  building: { zh: "建筑", en: "Building" },
  landscape: { zh: "景观", en: "Landscape" },
  custom: { zh: "自定义", en: "Custom" }
};

export function SpaceUnitsPage({ project }: { project: Project }) {
  const { locale, t, ui } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "空间单元" : "Units"}
          title={locale === "zh" ? "空间单元管理" : "SpaceUnit management"}
          description={locale === "zh" ? "SpaceUnit 是 Studio 中真实放置的对象；BaseUnit 是可选组合机制。" : "SpaceUnits are the objects placed in Studio; BaseUnits are optional composition primitives."}
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {project.spaceUnits.map((unit) => (
            <Card key={unit.id} className="p-4">
              <div className="mb-3 h-10 w-10 rounded-lg" style={{ backgroundColor: unit.color }} />
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-bold">{t(unit.name)}</h2>
                {unit.mock ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{ui("mock")}</span> : null}
              </div>
              <p className="mt-2 text-sm text-slate-500">{t(unit.description)}</p>
              <div className="mt-3 text-xs text-slate-500">{t(categoryLabels[unit.category])} / {unit.footprint.w}x{unit.footprint.h} / {unit.heightM}m</div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
