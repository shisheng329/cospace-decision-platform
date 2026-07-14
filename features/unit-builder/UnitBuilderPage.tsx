"use client";

import Image from "next/image";
import { RotateCw, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import type { BaseUnit, BaseUnitPlacement, Project } from "@/domain/types";
import { ThreeModelCanvas, type ThreeModelInstance } from "@/features/studio/Viewport/ThreeModelCanvas";
import { getUnitDisplayColor, formatUnitHeight } from "@/features/studio/unit-presentation";
import { LocalStorageUnitCompositionRepository } from "@/repositories";

const builderRows = 6;
const builderCols = 6;
const cellPx = 48;

function rotatedFootprint(unit: BaseUnit, rotationDeg: number) {
  return rotationDeg % 180 === 0 ? unit.footprint : { w: unit.footprint.h, h: unit.footprint.w };
}

function placementCells(unit: BaseUnit, placement: Pick<BaseUnitPlacement, "row" | "col" | "rotationDeg">) {
  const footprint = rotatedFootprint(unit, placement.rotationDeg);
  return Array.from({ length: footprint.w * footprint.h }, (_, index) => ({
    row: placement.row + Math.floor(index / footprint.w),
    col: placement.col + index % footprint.w
  }));
}

function canPlace(project: Project, placements: BaseUnitPlacement[], unit: BaseUnit, draft: BaseUnitPlacement) {
  const cells = placementCells(unit, draft);
  if (cells.some((cell) => cell.row < 0 || cell.col < 0 || cell.row >= builderRows || cell.col >= builderCols)) return false;
  const occupied = new Set<string>();
  placements.filter((item) => item.id !== draft.id).forEach((item) => {
    const existing = project.baseUnits.find((unitItem) => unitItem.id === item.baseUnitId);
    if (!existing) return;
    placementCells(existing, item).forEach((cell) => occupied.add(`${cell.row}:${cell.col}`));
  });
  return cells.every((cell) => !occupied.has(`${cell.row}:${cell.col}`));
}

export function UnitBuilderPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const [selectedBaseUnitId, setSelectedBaseUnitId] = useState<string>();
  const [selectedPlacementId, setSelectedPlacementId] = useState<string>();
  const [placementRotation, setPlacementRotation] = useState(0);
  const [placements, setPlacements] = useState<BaseUnitPlacement[]>([]);
  const [draftId, setDraftId] = useState(`base-composition-${project.id}`);
  const [createdAt, setCreatedAt] = useState(() => new Date().toISOString());
  const [name, setName] = useState(locale === "zh" ? "未命名 Base Unit 组合" : "Untitled Base Unit composition");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const latest = new LocalStorageUnitCompositionRepository().listDrafts(project.id)[0];
    if (!latest) return;
    setDraftId(latest.id);
    setCreatedAt(latest.createdAt);
    setName(latest.name);
    setPlacements(latest.placedUnits.filter((item) => project.baseUnits.some((unit) => unit.id === item.baseUnitId)));
  }, [project.baseUnits, project.id]);

  const occupiedByCell = useMemo(() => {
    const map = new Map<string, string>();
    placements.forEach((placement) => {
      const unit = project.baseUnits.find((item) => item.id === placement.baseUnitId);
      if (!unit) return;
      placementCells(unit, placement).forEach((cell) => map.set(`${cell.row}:${cell.col}`, placement.id));
    });
    return map;
  }, [placements, project.baseUnits]);

  const models = useMemo<ThreeModelInstance[]>(() => placements.flatMap((placement) => {
    const unit = project.baseUnits.find((item) => item.id === placement.baseUnitId);
    if (!unit) return [];
    const footprint = rotatedFootprint(unit, placement.rotationDeg);
    return [{
      id: placement.id,
      url: unit.visualModel,
      x: placement.col + footprint.w / 2,
      z: placement.row + footprint.h / 2,
      footprint,
      rotationDeg: placement.rotationDeg,
      heightM: unit.heightM,
      fallbackColor: getUnitDisplayColor(unit)
    }];
  }), [placements, project.baseUnits]);

  function placeAt(row: number, col: number) {
    if (!selectedBaseUnitId) {
      setSelectedPlacementId(occupiedByCell.get(`${row}:${col}`));
      return;
    }
    const unit = project.baseUnits.find((item) => item.id === selectedBaseUnitId);
    if (!unit) return;
    const draft = { id: `base-placement-${Date.now()}`, baseUnitId: unit.id, row, col, rotationDeg: placementRotation };
    if (!canPlace(project, placements, unit, draft)) {
      setMessage(locale === "zh" ? "该位置越界或与已有 Base Unit 重叠。" : "The position is out of bounds or overlaps another BaseUnit.");
      return;
    }
    setPlacements((current) => [...current, draft]);
    setSelectedPlacementId(draft.id);
    setMessage("");
  }

  function rotateSelection() {
    if (selectedBaseUnitId && !selectedPlacementId) {
      setPlacementRotation((value) => (value + 90) % 360);
      return;
    }
    const current = placements.find((item) => item.id === selectedPlacementId);
    const unit = project.baseUnits.find((item) => item.id === current?.baseUnitId);
    if (!current || !unit || !unit.rotatable) return;
    const rotated = { ...current, rotationDeg: (current.rotationDeg + 90) % 360 };
    if (!canPlace(project, placements, unit, rotated)) {
      setMessage(locale === "zh" ? "旋转后会越界或发生重叠。" : "Rotation would move the unit out of bounds or cause an overlap.");
      return;
    }
    setPlacements((items) => items.map((item) => item.id === current.id ? rotated : item));
    setMessage("");
  }

  function deleteSelection() {
    if (!selectedPlacementId) return;
    setPlacements((items) => items.filter((item) => item.id !== selectedPlacementId));
    setSelectedPlacementId(undefined);
  }

  function saveDraft() {
    const now = new Date().toISOString();
    new LocalStorageUnitCompositionRepository().saveDraft({
      id: draftId,
      projectId: project.id,
      name: name.trim() || (locale === "zh" ? "未命名 Base Unit 组合" : "Untitled Base Unit composition"),
      placedUnits: placements,
      createdAt,
      updatedAt: now
    });
    setMessage(locale === "zh" ? "组合草稿已保存到本地，刷新后会恢复。" : "Composition draft saved locally and will restore after refresh.");
  }

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-[1500px] px-4 py-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold uppercase text-blue-600">Unit Builder</div>
            <h1 className="mt-1 text-xl font-bold">{locale === "zh" ? "Base Unit 自由组合" : "BaseUnit composition"}</h1>
            <p className="mt-1 text-sm text-slate-500">{locale === "zh" ? "选择真实 Base Unit 后点击网格放置；组合草稿保存在当前浏览器。" : "Select a real BaseUnit and click the grid to place it. Drafts are saved in this browser."}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={rotateSelection} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50"><RotateCw size={16} />{locale === "zh" ? "旋转" : "Rotate"}</button>
            <button type="button" onClick={deleteSelection} disabled={!selectedPlacementId} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"><Trash2 size={16} />{locale === "zh" ? "删除" : "Delete"}</button>
            <button type="button" onClick={saveDraft} className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"><Save size={16} />{locale === "zh" ? "保存组合" : "Save composition"}</button>
          </div>
        </div>

        {message ? <div className="mb-3 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700">{message}</div> : null}
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(430px,1fr)_360px]">
          <section className="min-h-[620px] overflow-hidden rounded-md border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-3 py-2 text-sm font-bold">{locale === "zh" ? `真实 Base Unit（${project.baseUnits.length}）` : `Real BaseUnits (${project.baseUnits.length})`}</div>
            <div className="max-h-[580px] space-y-2 overflow-y-auto p-3">
              {project.baseUnits.map((unit) => (
                <button key={unit.id} type="button" onClick={() => { setSelectedBaseUnitId(unit.id); setSelectedPlacementId(undefined); setPlacementRotation(0); }} className={`flex w-full gap-3 rounded-md border p-2 text-left ${selectedBaseUnitId === unit.id ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:border-blue-200"}`}>
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded bg-slate-50"><Image src={unit.previewImage} alt={t(unit.name)} fill sizes="56px" className="object-contain" loading="lazy" /></div>
                  <div className="min-w-0"><div className="text-sm font-bold">{t(unit.name)}</div><div className="mt-1 text-xs text-slate-500">{unit.category === "building" ? (locale === "zh" ? "建筑" : "Building") : (locale === "zh" ? "景观" : "Landscape")} / {formatUnitHeight(unit.heightM, locale)}</div><div className="mt-1 text-[11px] text-slate-400">{unit.id}</div></div>
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-3"><div className="text-sm font-bold">{locale === "zh" ? "6 × 6 组合网格" : "6 × 6 composition grid"}</div><div className="text-xs text-slate-500">{locale === "zh" ? `待放置旋转 ${placementRotation}°` : `Placement rotation ${placementRotation}°`}</div></div>
            <div className="relative mx-auto grid w-max overflow-hidden border border-slate-300" style={{ gridTemplateColumns: `repeat(${builderCols}, ${cellPx}px)`, gridTemplateRows: `repeat(${builderRows}, ${cellPx}px)` }}>
              {Array.from({ length: builderRows * builderCols }).map((_, index) => {
                const row = Math.floor(index / builderCols); const col = index % builderCols;
                return <button key={`${row}-${col}`} type="button" onClick={() => placeAt(row, col)} className="border border-slate-200 bg-white text-[10px] text-slate-400 hover:bg-blue-50">{row + 1}-{col + 1}</button>;
              })}
              {placements.flatMap((placement) => {
                const unit = project.baseUnits.find((item) => item.id === placement.baseUnitId);
                if (!unit) return [];
                return placementCells(unit, placement).map((cell, index) => <button key={`${placement.id}-${cell.row}-${cell.col}`} type="button" onClick={() => { setSelectedPlacementId(placement.id); setSelectedBaseUnitId(undefined); }} className={`absolute z-10 border text-[9px] font-bold text-white ${selectedPlacementId === placement.id ? "border-slate-950 ring-2 ring-slate-900/20" : "border-white"}`} style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: getUnitDisplayColor(unit) }}>{index === 0 ? t(unit.name) : null}</button>);
              })}
            </div>
          </section>

          <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-3"><label className="text-xs font-bold text-slate-500">{locale === "zh" ? "组合名称" : "Composition name"}<input value={name} onChange={(event) => setName(event.target.value)} className="mt-2 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900" /></label></div>
            <ThreeModelCanvas models={models} grid={{ rows: builderRows, cols: builderCols }} className="h-[360px] w-full" />
            <div className="border-t border-slate-200 p-3 text-xs text-slate-500">{locale === "zh" ? `已放置 ${placements.length} 个 Base Unit。模型优先使用 GLB 自带材质。` : `${placements.length} BaseUnits placed. Embedded GLB materials take priority.`}</div>
          </section>
        </div>
      </div>
    </>
  );
}