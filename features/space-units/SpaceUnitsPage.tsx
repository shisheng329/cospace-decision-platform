"use client";

import Image from "next/image";
import { Trash2, X } from "lucide-react";
import { useState } from "react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project, SpaceUnit } from "@/domain/types";
import { LocalStorageDesignRepository } from "@/repositories";
import { categoryLabel, formatGridCells, formatLengthM } from "./unit-formatters";
import { SpaceUnitDetailDialog } from "./SpaceUnitDetailDialog";
import { useProjectWithUserSpaceUnits } from "./useProjectWithUserSpaceUnits";

type ReferenceSummary = {
  designCount: number;
  instanceCount: number;
};

type DeleteDialogState = {
  unit: SpaceUnit;
  references: ReferenceSummary;
};

export function SpaceUnitsPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const { project: activeProject, saveUserSpaceUnit, deleteUserSpaceUnit } = useProjectWithUserSpaceUnits(project);
  const [detailUnit, setDetailUnit] = useState<SpaceUnit>();
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>();

  function requestDelete(unit: SpaceUnit) {
    if (unit.source !== "custom") return;
    const references = new LocalStorageDesignRepository().getSpaceUnitReferenceSummary(project.id, unit.id);
    setDeleteDialog({ unit, references });
  }

  function confirmDelete() {
    if (!deleteDialog || deleteDialog.unit.source !== "custom") return;
    if (deleteDialog.references.designCount > 0) return;
    deleteUserSpaceUnit(deleteDialog.unit.id);
    if (detailUnit?.id === deleteDialog.unit.id) setDetailUnit(undefined);
    setDeleteDialog(undefined);
  }

  function updatePreview(unit: SpaceUnit) {
    if (unit.source !== "custom") return;
    const saved = saveUserSpaceUnit(unit);
    setDetailUnit(saved);
  }

  return (
    <>
      <ProjectNav project={activeProject} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "真实与自定义空间单元" : "Real and custom units"}
          title={locale === "zh" ? "空间单元管理" : "SpaceUnit management"}
          description={locale === "zh" ? "SpaceUnit 是 Studio 中直接放置的对象；BaseUnit 用于 Unit Builder 组合。" : "SpaceUnits are placed in Studio; BaseUnits are composed in Unit Builder."}
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {activeProject.spaceUnits.map((unit) => {
            const isCustom = unit.source === "custom";
            const sourceLabel = isCustom
              ? (locale === "zh" ? "自定义" : "Custom")
              : (locale === "zh" ? "真实资源" : "Real asset");

            return (
              <Card key={unit.id} className="overflow-hidden p-0">
                <div className="relative aspect-[4/3] border-b border-slate-200 bg-slate-50">
                  <Image unoptimized={unit.previewImage.startsWith("data:")} src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw" className="object-contain p-3" loading="lazy" />
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="min-w-0 truncate font-bold">{t(unit.name)}</h2>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${isCustom ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`}>{sourceLabel}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-slate-500">{t(unit.description)}</p>
                  <div className="mt-3 text-xs text-slate-500">{categoryLabel(unit.category, locale)} / {formatGridCells(unit.simulationGeometry.footprintCells.length, locale)} / {formatLengthM(unit.heightM, locale)}</div>
                  <div className="mt-4 flex items-center gap-2">
                    <button type="button" onClick={() => setDetailUnit(unit)} className="rounded-md bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100">
                      {locale === "zh" ? "查看详情" : "View details"}
                    </button>
                    {isCustom ? (
                      <button type="button" onClick={() => requestDelete(unit)} className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50">
                        <Trash2 size={14} />
                        {locale === "zh" ? "删除" : "Delete"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {detailUnit ? (
        <SpaceUnitDetailDialog
          project={activeProject}
          unit={detailUnit}
          onClose={() => setDetailUnit(undefined)}
          onUpdatePreview={detailUnit.source === "custom" ? updatePreview : undefined}
          onRequestDelete={detailUnit.source === "custom" ? requestDelete : undefined}
        />
      ) : null}

      {deleteDialog ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/35 p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDeleteDialog(undefined);
        }}>
          <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-lg bg-white p-5 shadow-panel">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-950">
                  {deleteDialog.references.designCount > 0
                    ? (locale === "zh" ? "无法删除自定义空间单元" : "Custom SpaceUnit cannot be deleted")
                    : (locale === "zh" ? "删除自定义空间单元？" : "Delete custom SpaceUnit?")}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {deleteDialog.references.designCount > 0
                    ? (locale === "zh"
                      ? `该单元被 ${deleteDialog.references.designCount} 个本地方案中的 ${deleteDialog.references.instanceCount} 个实例引用。请先从相关方案中移除后再删除。`
                      : `This unit is referenced by ${deleteDialog.references.instanceCount} instances across ${deleteDialog.references.designCount} local designs. Remove those instances first.`)
                    : (locale === "zh"
                      ? `将删除“${t(deleteDialog.unit.name)}”。此操作不会删除 Unit Builder 草稿。`
                      : `“${t(deleteDialog.unit.name)}” will be deleted. Unit Builder drafts are not affected.`)}
                </p>
              </div>
              <button type="button" onClick={() => setDeleteDialog(undefined)} className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={locale === "zh" ? "关闭" : "Close"}>
                <X size={18} />
              </button>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteDialog(undefined)} className="rounded-md border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
                {deleteDialog.references.designCount > 0 ? (locale === "zh" ? "知道了" : "Close") : (locale === "zh" ? "取消" : "Cancel")}
              </button>
              {deleteDialog.references.designCount === 0 ? (
                <button type="button" onClick={confirmDelete} className="rounded-md bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-700">
                  {locale === "zh" ? "确认删除" : "Delete"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
