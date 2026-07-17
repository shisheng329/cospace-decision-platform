"use client";

import Image from "next/image";
import { X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { Project, SpaceUnit } from "@/domain/types";
import { ThreeModelCanvas, type ThreeModelInstance } from "@/features/studio/Viewport/ThreeModelCanvas";
import { createSpaceUnitModelInstances } from "@/features/studio/Viewport/space-unit-models";
import { getUnitDisplayColor } from "@/features/studio/unit-presentation";
import { FootprintPreview } from "./FootprintPreview";
import { categoryLabel, formatAreaM2, formatBounds, formatCapacity, formatFloors, formatGridCells, formatLengthM, formatRatio } from "./unit-formatters";

type SpaceUnitDetailDialogProps = {
  project: Project;
  unit: SpaceUnit;
  onClose: () => void;
};

export function SpaceUnitDetailDialog({ project, unit, onClose }: SpaceUnitDetailDialogProps) {
  const { locale, t } = useLocale();
  const color = getUnitDisplayColor(unit);
  const occupiedCount = unit.simulationGeometry.footprintCells.length;
  const model = useMemo<ThreeModelInstance[]>(() => createSpaceUnitModelInstances(project, unit, { id: unit.id, row: 0, col: 0, rotationDeg: 0 }), [project, unit]);

  const detailRows = [
    [locale === "zh" ? "????" : "Type", categoryLabel(unit.category, locale)],
    [locale === "zh" ? "???" : "Occupied cells", formatGridCells(occupiedCount, locale)],
    [locale === "zh" ? "????" : "Bounds", formatBounds(unit.footprint.w, unit.footprint.h, locale)],
    [locale === "zh" ? "????" : "Site area", formatAreaM2(unit.metrics.siteAreaM2, locale)],
    [locale === "zh" ? "????" : "Floor area", formatAreaM2(unit.metrics.floorAreaM2, locale)],
    [locale === "zh" ? "??" : "Height", formatLengthM(unit.heightM, locale)],
    [locale === "zh" ? "??" : "Floors", formatFloors(unit.floors, locale)],
    [locale === "zh" ? "????" : "Capacity", formatCapacity(unit.metrics.activityCapacity, locale)],
    [locale === "zh" ? "???" : "Green ratio", formatRatio(unit.metrics.greenRatio, locale)],
    [locale === "zh" ? "??????" : "Public ratio", formatRatio(unit.metrics.publicRatio, locale)],
    [locale === "zh" ? "?????" : "Placement", unit.rotatable ? (locale === "zh" ? "???????" : "Placeable, rotatable") : (locale === "zh" ? "????????" : "Placeable, fixed rotation")]
  ];

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={locale === "zh" ? "??????" : "SpaceUnit details"} className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-white p-5 shadow-panel">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-blue-600">{locale === "zh" ? "??????" : "Real SpaceUnit"}</div>
            <h2 className="mt-1 text-xl font-bold text-slate-950">{t(unit.name)}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{t(unit.description)}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={locale === "zh" ? "????" : "Close details"}>
            <X size={18} />
          </button>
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
            <div className="text-sm font-bold">{locale === "zh" ? "?????" : "Preview image"}</div>
            <div className="relative mt-3 aspect-square overflow-hidden rounded-md bg-white">
              <Image src={unit.previewImage} alt={t(unit.name)} fill sizes="(max-width: 1024px) 100vw, 280px" className="object-contain" loading="lazy" />
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "?????" : "Footprint cells"}</div>
            <FootprintPreview className="mt-3 min-h-56" cells={unit.simulationGeometry.footprintCells} bounds={unit.footprint} color={color} />
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <div className="text-sm font-bold">{locale === "zh" ? "Base Unit ????" : "BaseUnit composition"}</div>
            <ThreeModelCanvas models={model} grid={{ rows: Math.max(2, unit.footprint.h), cols: Math.max(2, unit.footprint.w), cellSizeM: project.grid.cellSizeM }} className="mt-3 h-56 rounded-md border border-slate-200" />
            <p className="mt-2 truncate text-xs text-slate-500">{locale === "zh" ? "???? Base Unit GLB ?????????? Space Unit GLB?" : "Runtime expands BaseUnit GLBs; no standalone SpaceUnit GLB is requested."}</p>
          </div>
        </div>

        <div className="mt-5 rounded-md bg-blue-50 p-3 text-xs leading-5 text-blue-800">
          {locale === "zh" ? "???????????????????????????????????????" : "Models and unit parameters come from the real-data import. Real scoring formulas are not connected; current scores are for development testing only."}
        </div>
      </div>
    </div>
  );
}
