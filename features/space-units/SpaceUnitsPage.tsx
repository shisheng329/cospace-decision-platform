"use client";

import Image from "next/image";
import { useState } from "react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project, SpaceUnit } from "@/domain/types";
import { categoryLabel, formatGridCells, formatLengthM } from "./unit-formatters";
import { SpaceUnitDetailDialog } from "./SpaceUnitDetailDialog";
import { useProjectWithUserSpaceUnits } from "./useProjectWithUserSpaceUnits";

export function SpaceUnitsPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const { project: activeProject } = useProjectWithUserSpaceUnits(project);
  const [detailUnit, setDetailUnit] = useState<SpaceUnit>();

  return (
    <>
      <ProjectNav project={activeProject} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "真实空间单元" : "Real units"}
          title={locale === "zh" ? "空间单元管理" : "SpaceUnit management"}
          description={locale === "zh" ? "SpaceUnit 是 Studio 中直接放置的对象；BaseUnit 用于 Unit Builder 组合。" : "SpaceUnits are placed in Studio; BaseUnits are composed in Unit Builder."}
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {activeProject.spaceUnits.map((unit) => (
            <Card key={unit.id} className="overflow-hidden p-0">
              <div className="relative aspect-[4/3] border-b border-slate-200 bg-slate-50">
                <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw" className="object-contain p-3" loading="lazy" />
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-bold">{t(unit.name)}</h2>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">real assets</span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-slate-500">{t(unit.description)}</p>
                <div className="mt-3 text-xs text-slate-500">{categoryLabel(unit.category, locale)} / {formatGridCells(unit.simulationGeometry.footprintCells.length, locale)} / {formatLengthM(unit.heightM, locale)}</div>
                <button type="button" onClick={() => setDetailUnit(unit)} className="mt-4 rounded-md bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100">
                  {locale === "zh" ? "查看详情" : "View details"}
                </button>
              </div>
            </Card>
          ))}
        </div>
      </div>
      {detailUnit ? <SpaceUnitDetailDialog project={activeProject} unit={detailUnit} onClose={() => setDetailUnit(undefined)} /> : null}
    </>
  );
}
