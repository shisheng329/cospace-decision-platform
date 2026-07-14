"use client";

import Image from "next/image";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project, UnitCategory } from "@/domain/types";
import { formatUnitHeight } from "@/features/studio/unit-presentation";

const categoryLabels: Record<UnitCategory, { zh: string; en: string }> = {
  building: { zh: "建筑", en: "Building" },
  landscape: { zh: "景观", en: "Landscape" },
  custom: { zh: "自定义", en: "Custom" }
};

export function SpaceUnitsPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "真实空间单元" : "Real units"}
          title={locale === "zh" ? "空间单元管理" : "SpaceUnit management"}
          description={locale === "zh" ? "SpaceUnit 是 Studio 中直接放置的对象；BaseUnit 用于 Unit Builder 组合。" : "SpaceUnits are placed in Studio; BaseUnits are composed in Unit Builder."}
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {project.spaceUnits.map((unit) => (
            <Card key={unit.id} className="overflow-hidden p-0">
              <div className="relative aspect-[4/3] border-b border-slate-200 bg-slate-50">
                <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw" className="object-contain p-3" loading="lazy" />
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-bold">{t(unit.name)}</h2>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">real assets</span>
                </div>
                <p className="mt-2 text-sm text-slate-500">{t(unit.description)}</p>
                <div className="mt-3 text-xs text-slate-500">{t(categoryLabels[unit.category])} / {unit.simulationGeometry.footprintCells.length} {locale === "zh" ? "格" : "cells"} / {formatUnitHeight(unit.heightM, locale)}</div>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}