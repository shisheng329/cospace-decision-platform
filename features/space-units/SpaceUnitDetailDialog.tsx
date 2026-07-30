"use client";

import Image from "next/image";
import { RefreshCw, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { Project, SpaceUnit } from "@/domain/types";
import type { ThreeModelInstance } from "@/features/studio/Viewport/ThreeModelCanvas";
import { LazyThreeModelCanvas } from "@/features/studio/Viewport/LazyThreeModelCanvas";
import { createSpaceUnitModelInstances } from "@/features/studio/Viewport/space-unit-models";
import { getUnitDisplayColor } from "@/features/studio/unit-presentation";
import { FootprintPreview } from "./FootprintPreview";
import { useAxonometricPreviewCapture } from "./useAxonometricPreviewCapture";
import { categoryLabel, formatAreaM2, formatBounds, formatCapacity, formatFloors, formatGridCells, formatLengthM, formatRatio } from "./unit-formatters";

type SpaceUnitDetailDialogProps = {
  project: Project;
  unit: SpaceUnit;
  onClose: () => void;
  onUpdatePreview?: (unit: SpaceUnit) => void;
  onRequestDelete?: (unit: SpaceUnit) => void;
};

export function SpaceUnitDetailDialog({ project, unit, onClose, onUpdatePreview, onRequestDelete }: SpaceUnitDetailDialogProps) {
  const { locale, t } = useLocale();
  const { handleCaptureReady, capturePreview } = useAxonometricPreviewCapture();
  const [isUpdatingPreview, setIsUpdatingPreview] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const color = getUnitDisplayColor(unit);
  const occupiedCount = unit.simulationGeometry.footprintCells.length;
  const model = useMemo<ThreeModelInstance[]>(() => createSpaceUnitModelInstances(project, unit, { id: unit.id, row: 0, col: 0, rotationDeg: 0 }), [project, unit]);
  const sourceLabel = unit.source === "custom"
    ? (locale === "zh" ? "\u81ea\u5b9a\u4e49\u7a7a\u95f4\u5355\u5143" : "Custom SpaceUnit")
    : unit.source === "uploaded"
      ? (locale === "zh" ? "\u4e0a\u4f20\u7a7a\u95f4\u5355\u5143" : "Uploaded SpaceUnit")
      : (locale === "zh" ? "\u771f\u5b9e\u7a7a\u95f4\u5355\u5143" : "Real SpaceUnit");

  const detailRows = [
    [locale === "zh" ? "类型" : "Type", categoryLabel(unit.category, locale)],
    [locale === "zh" ? "占用格" : "Occupied cells", formatGridCells(occupiedCount, locale)],
    [locale === "zh" ? "边界尺寸" : "Bounds", formatBounds(unit.footprint.w, unit.footprint.h, locale)],
    [locale === "zh" ? "用地面积" : "Site area", formatAreaM2(unit.metrics.siteAreaM2, locale)],
    [locale === "zh" ? "建筑面积" : "Floor area", formatAreaM2(unit.metrics.floorAreaM2, locale)],
    [locale === "zh" ? "高度" : "Height", formatLengthM(unit.heightM, locale)],
    [locale === "zh" ? "层数" : "Floors", formatFloors(unit.floors, locale)],
    [locale === "zh" ? "容量" : "Capacity", formatCapacity(unit.metrics.activityCapacity, locale)],
    [locale === "zh" ? "绿化率" : "Green ratio", formatRatio(unit.metrics.greenRatio, locale)],
    [locale === "zh" ? "公共开放率" : "Public ratio", formatRatio(unit.metrics.publicRatio, locale)],
    [locale === "zh" ? "放置状态" : "Placement", unit.rotatable ? (locale === "zh" ? "可放置，可旋转" : "Placeable, rotatable") : (locale === "zh" ? "可放置，固定方向" : "Placeable, fixed rotation")]
  ];

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function regeneratePreview() {
    if (!onUpdatePreview || isUpdatingPreview) return;
    setIsUpdatingPreview(true);
    setActionMessage(locale === "zh" ? "正在生成浅灰底轴测预览..." : "Generating a light-gray axonometric preview...");
    try {
      const previewImage = await capturePreview();
      onUpdatePreview({ ...unit, previewImage });
      setActionMessage(locale === "zh" ? "预览图已更新。" : "Preview updated.");
    } catch (error) {
      console.warn("Axonometric preview regeneration failed.", error);
      setActionMessage(locale === "zh" ? "预览生成失败，原预览已保留。" : "Preview generation failed; the existing preview was kept.");
    } finally {
      setIsUpdatingPreview(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={locale === "zh" ? "空间单元详情" : "SpaceUnit details"} className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-white p-5 shadow-panel">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{sourceLabel}</div>
            <h2 className="mt-1 text-xl font-bold text-slate-950">{t(unit.name)}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t(unit.description)}</p>
          </div>
          <div className="flex items-center gap-2">
            {unit.source === "custom" && onUpdatePreview ? (
              <button type="button" onClick={regeneratePreview} disabled={isUpdatingPreview} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60">
                <RefreshCw size={15} className={isUpdatingPreview ? "animate-spin" : ""} />
                {locale === "zh" ? "重新生成预览" : "Regenerate preview"}
              </button>
            ) : null}
            {unit.source === "custom" && onRequestDelete ? (
              <button type="button" onClick={() => onRequestDelete(unit)} className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50">
                <Trash2 size={15} />
                {locale === "zh" ? "删除" : "Delete"}
              </button>
            ) : null}
            <button type="button" onClick={onClose} className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={locale === "zh" ? "关闭详情" : "Close details"}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {detailRows.map(([label, value]) => (
            <div key={label} className="rounded-md bg-slate-50 p-3 text-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</div>
              <div className="mt-1 font-semibold text-slate-800">{value}</div>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-3 lg:grid-cols-3">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "预览图" : "Preview image"}</div>
            <div className="relative mt-3 aspect-square overflow-hidden rounded-md bg-white">
              <Image unoptimized={unit.previewImage.startsWith("data:")} src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 1024px) 100vw, 280px" className="object-contain" loading="lazy" />
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "占用格" : "Footprint cells"}</div>
            <FootprintPreview className="mt-3 min-h-56" cells={unit.simulationGeometry.footprintCells} bounds={unit.footprint} color={color} />
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "Base Unit 组合" : "BaseUnit composition"}</div>
            <LazyThreeModelCanvas models={model} grid={{ rows: Math.max(2, unit.footprint.h), cols: Math.max(2, unit.footprint.w), cellSizeM: project.grid.cellSizeM }} className="mt-3 h-56 rounded-md border border-slate-200" onCaptureReady={unit.source === "custom" && onUpdatePreview ? handleCaptureReady : undefined} />
            <p className="mt-2 truncate text-xs text-slate-500">{locale === "zh" ? "运行时展开 Base Unit GLB，不再请求独立 Space Unit GLB。" : "Runtime expands BaseUnit GLBs; no standalone SpaceUnit GLB is requested."}</p>
          </div>
        </div>

        {actionMessage ? <div className="mt-4 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">{actionMessage}</div> : null}

        <div className="mt-5 rounded-md bg-blue-50 p-3 text-xs leading-5 text-blue-800">
          {locale === "zh" ? "模型和单元参数来自真实数据导入。真实评分公式尚未接入，当前分数仅用于开发测试。" : "Models and unit parameters come from the real-data import. Real scoring formulas are not connected; current scores are for development testing only."}
        </div>
      </div>
    </div>
  );
}
