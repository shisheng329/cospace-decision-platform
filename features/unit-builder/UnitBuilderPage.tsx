"use client";

import Image from "next/image";
import { Copy, RotateCw, Save, Trash2, Undo2, Redo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectNav } from "@/components/layout/ProjectNav";
import type { BaseUnit, BaseUnitPlacement, Project } from "@/domain/types";
import { getPlacedGridCells, getRectFootprintCells, isEditableShortcutTarget, offsetPlacement, rotatePlacementAroundCenter, validateGridEditPlacement } from "@/engines/grid-edit-engine";
import { gridPlacementCenterToWorld } from "@/engines/grid-coordinate-engine";
import type { ThreeModelInstance } from "@/features/studio/Viewport/ThreeModelCanvas";
import { LazyThreeModelCanvas } from "@/features/studio/Viewport/LazyThreeModelCanvas";
import { getUnitDisplayColor, formatUnitHeight } from "@/features/studio/unit-presentation";
import { LocalStorageUnitCompositionRepository } from "@/repositories";
import { useProjectWithUserSpaceUnits } from "@/features/space-units/useProjectWithUserSpaceUnits";
import { useAxonometricPreviewCapture } from "@/features/space-units/useAxonometricPreviewCapture";
import { createSpaceUnitFromComposition } from "./create-space-unit-from-composition";

const builderRows = 6;
const builderCols = 6;
const cellPx = 48;
const dragThresholdPx = 4;
const maxHistory = 50;

function rotatedFootprint(unit: BaseUnit, rotationDeg: number) {
  return rotationDeg % 180 === 0 ? unit.footprint : { w: unit.footprint.h, h: unit.footprint.w };
}

function placementCells(unit: BaseUnit, placement: Pick<BaseUnitPlacement, "row" | "col" | "rotationDeg">) {
  return getPlacedGridCells(getRectFootprintCells(unit.footprint), unit.footprint, placement);
}

function canPlace(project: Project, placements: BaseUnitPlacement[], unit: BaseUnit, draft: BaseUnitPlacement) {
  return validateGridEditPlacement({
    rows: builderRows,
    cols: builderCols,
    placements,
    draft,
    getCells: (placement) => {
      const currentUnit = placement.id === draft.id ? unit : project.baseUnits.find((item) => item.id === placement.baseUnitId);
      return currentUnit ? placementCells(currentUnit, placement) : [];
    }
  }) === "valid";
}

function makePlacementId(unitId: string) {
  return `base-placement-${unitId}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function historyPush(history: BaseUnitPlacement[][], placements: BaseUnitPlacement[]) {
  return [...history, placements].slice(-maxHistory);
}

type DragRef = {
  placementId: string;
  startX: number;
  startY: number;
  offsetRow: number;
  offsetCol: number;
  dragging: boolean;
};

type DragDraft = {
  placementId: string;
  row: number;
  col: number;
  valid: boolean;
};

export function UnitBuilderPage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const { project: activeProject, userSpaceUnits, saveUserSpaceUnit } = useProjectWithUserSpaceUnits(project);
  const [selectedBaseUnitId, setSelectedBaseUnitId] = useState<string>();
  const [selectedPlacementId, setSelectedPlacementId] = useState<string>();
  const [placementRotation, setPlacementRotation] = useState(0);
  const [placements, setPlacements] = useState<BaseUnitPlacement[]>([]);
  const [historyPast, setHistoryPast] = useState<BaseUnitPlacement[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<BaseUnitPlacement[][]>([]);
  const [clipboardPlacement, setClipboardPlacement] = useState<BaseUnitPlacement>();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { handleCaptureReady, capturePreview } = useAxonometricPreviewCapture();
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragRef | undefined>(undefined);
  const suppressClickRef = useRef(false);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number }>();
  const [dragDraft, setDragDraft] = useState<DragDraft>();

  const resetEditor = useCallback((nextMessage = "") => {
    setName("");
    setPlacements([]);
    setSelectedBaseUnitId(undefined);
    setSelectedPlacementId(undefined);
    setPlacementRotation(0);
    setHistoryPast([]);
    setHistoryFuture([]);
    setClipboardPlacement(undefined);
    setHoverCell(undefined);
    setDragDraft(undefined);
    dragRef.current = undefined;
    suppressClickRef.current = false;
    setMessage(nextMessage);
  }, []);

  useEffect(() => {
    new LocalStorageUnitCompositionRepository().clearDrafts(project.id);
    resetEditor();
  }, [project.id, resetEditor]);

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
    const position = gridPlacementCenterToWorld({ row: placement.row, col: placement.col, footprint: unit.footprint, rotationDeg: placement.rotationDeg, cellSizeM: project.grid.cellSizeM });
    return [{
      id: placement.id,
      url: unit.visualModel,
      x: position.x,
      z: position.z,
      footprint,
      rotationDeg: placement.rotationDeg,
      cellSizeM: project.grid.cellSizeM,
      heightM: unit.heightM,
      fallbackColor: getUnitDisplayColor(unit)
    }];
  }), [placements, project.baseUnits, project.grid.cellSizeM]);

  function commitPlacements(next: BaseUnitPlacement[], nextSelectedPlacementId?: string) {
    setHistoryPast((current) => historyPush(current, placements));
    setHistoryFuture([]);
    setPlacements(next);
    setSelectedPlacementId(nextSelectedPlacementId);
    setSelectedBaseUnitId(undefined);
  }

  function getCellFromPointer(clientX: number, clientY: number) {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return undefined;
    const col = Math.floor((clientX - rect.left) / (rect.width / builderCols));
    const row = Math.floor((clientY - rect.top) / (rect.height / builderRows));
    if (row < 0 || col < 0 || row >= builderRows || col >= builderCols) return undefined;
    return { row, col };
  }

  function placeAt(row: number, col: number) {
    if (!selectedBaseUnitId) {
      setSelectedPlacementId(occupiedByCell.get(`${row}:${col}`));
      return;
    }
    const unit = project.baseUnits.find((item) => item.id === selectedBaseUnitId);
    if (!unit) return;
    const draft = { id: makePlacementId(unit.id), baseUnitId: unit.id, row, col, rotationDeg: placementRotation };
    if (!canPlace(project, placements, unit, draft)) {
      setMessage(locale === "zh" ? "该位置越界或与已有 Base Unit 重叠。" : "The position is out of bounds or overlaps another BaseUnit.");
      return;
    }
    commitPlacements([...placements, draft], draft.id);
    setMessage("");
  }

  function movePlacement(placementId: string, row: number, col: number) {
    const current = placements.find((item) => item.id === placementId);
    const unit = project.baseUnits.find((item) => item.id === current?.baseUnitId);
    if (!current || !unit) return false;
    const draft = { ...current, row, col };
    if (!canPlace(project, placements, unit, draft)) return false;
    commitPlacements(placements.map((item) => item.id === placementId ? draft : item), placementId);
    setMessage("");
    return true;
  }

  function rotateSelection() {
    if (selectedBaseUnitId && !selectedPlacementId) {
      setPlacementRotation((value) => (value + 90) % 360);
      return;
    }
    const current = placements.find((item) => item.id === selectedPlacementId);
    const unit = project.baseUnits.find((item) => item.id === current?.baseUnitId);
    if (!current || !unit || !unit.rotatable) return;
    const rotated = rotatePlacementAroundCenter(getRectFootprintCells(unit.footprint), unit.footprint, current);
    if (!canPlace(project, placements, unit, rotated)) {
      setMessage(locale === "zh" ? "旋转后会越界或发生重叠。" : "Rotation would move the unit out of bounds or cause an overlap.");
      return;
    }
    commitPlacements(placements.map((item) => item.id === current.id ? rotated : item), current.id);
    setMessage("");
  }

  function deleteSelection() {
    if (!selectedPlacementId) return;
    commitPlacements(placements.filter((item) => item.id !== selectedPlacementId), undefined);
  }

  function copySelection() {
    const current = placements.find((item) => item.id === selectedPlacementId);
    if (current) setClipboardPlacement(current);
  }

  function pasteClipboard(cell = hoverCell) {
    if (!clipboardPlacement) return;
    const unit = project.baseUnits.find((item) => item.id === clipboardPlacement.baseUnitId);
    if (!unit) return;
    const id = makePlacementId(clipboardPlacement.baseUnitId);
    const candidates = cell
      ? [{ ...clipboardPlacement, id, row: cell.row, col: cell.col }]
      : Array.from({ length: 6 }, (_, index) => offsetPlacement(clipboardPlacement, id, index + 1));
    const draft = candidates.find((candidate) => canPlace(project, placements, unit, candidate));
    if (!draft) {
      setMessage(locale === "zh" ? "粘贴位置越界或发生重叠。" : "Paste target is out of bounds or overlaps another BaseUnit.");
      return;
    }
    commitPlacements([...placements, draft], draft.id);
    setMessage("");
  }

  function undo() {
    const previous = historyPast[historyPast.length - 1];
    if (!previous) return;
    setHistoryPast((current) => current.slice(0, -1));
    setHistoryFuture((current) => [placements, ...current].slice(0, maxHistory));
    setPlacements(previous);
    setSelectedPlacementId(undefined);
    setSelectedBaseUnitId(undefined);
  }

  function redo() {
    const next = historyFuture[0];
    if (!next) return;
    setHistoryPast((current) => historyPush(current, placements));
    setHistoryFuture((current) => current.slice(1));
    setPlacements(next);
    setSelectedPlacementId(undefined);
    setSelectedBaseUnitId(undefined);
  }

  async function saveComposition() {
    if (isSaving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setMessage(locale === "zh" ? "请先填写组合名称。" : "Enter a composition name first.");
      return;
    }
    if (placements.length === 0) {
      setMessage(locale === "zh" ? "请至少放置一个基础单元后再保存。" : "Place at least one BaseUnit before saving.");
      return;
    }

    setIsSaving(true);
    let generatedPreview: string | undefined;
    let usedPreviewFallback = false;

    try {
      setMessage(locale === "zh" ? "正在生成轴测预览图..." : "Generating axonometric preview...");
      try {
        generatedPreview = await capturePreview();
      } catch (error) {
        usedPreviewFallback = true;
        console.warn("Axonometric preview capture failed.", error);
      }

      const nowDate = new Date();
      const spaceUnit = createSpaceUnitFromComposition({
        project: activeProject,
        placements,
        name: trimmedName,
        existingIds: new Set(activeProject.spaceUnits.map((unit) => unit.id)),
        now: nowDate,
        previewImage: generatedPreview
      });
      saveUserSpaceUnit(spaceUnit);

      const success = locale === "zh"
        ? "组合已保存。到设计工作台的单元库中选择“自定义”，就能找到它。"
        : "Composition saved as a SpaceUnit and is available in Studio and SpaceUnit management.";
      const fallback = locale === "zh"
        ? "轴测预览未生成，已使用首个 Base Unit 图片。"
        : "The axonometric preview was not generated; the first BaseUnit image is used.";
      resetEditor(usedPreviewFallback ? success + " " + fallback : success);
    } catch (error) {
      const code = error instanceof Error ? error.message : "unknown";
      const textByCode = {
        name_required: locale === "zh" ? "请先填写组合名称。" : "Enter a composition name first.",
        empty_composition: locale === "zh" ? "请至少放置一个基础单元后再保存。" : "Place at least one BaseUnit before saving.",
        invalid_base_unit_reference: locale === "zh" ? "组合中存在无效 Base Unit，请重新检查。" : "The composition contains an invalid BaseUnit reference."
      } as Record<string, string>;
      setMessage(textByCode[code] ?? (locale === "zh" ? "保存失败，请检查组合后重试。" : "Save failed. Check the composition and try again."));
    } finally {
      setIsSaving(false);
    }
  }

  function onPlacementMouseDown(event: ReactMouseEvent<HTMLButtonElement>, placement: BaseUnitPlacement, cell: { row: number; col: number }) {
    if (event.button !== 0) return;
    event.stopPropagation();
    setSelectedPlacementId(placement.id);
    setSelectedBaseUnitId(undefined);
    dragRef.current = {
      placementId: placement.id,
      startX: event.clientX,
      startY: event.clientY,
      offsetRow: cell.row - placement.row,
      offsetCol: cell.col - placement.col,
      dragging: false
    };
  }

  function onGridMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    const cell = getCellFromPointer(event.clientX, event.clientY);
    setHoverCell(cell);
    const drag = dragRef.current;
    if (!drag || !cell) return;
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (distance <= dragThresholdPx) return;
    const current = placements.find((item) => item.id === drag.placementId);
    const unit = project.baseUnits.find((item) => item.id === current?.baseUnitId);
    if (!current || !unit) return;
    event.preventDefault();
    drag.dragging = true;
    const row = cell.row - drag.offsetRow;
    const col = cell.col - drag.offsetCol;
    setDragDraft({ placementId: drag.placementId, row, col, valid: canPlace(project, placements, unit, { ...current, row, col }) });
  }

  function stopDragging() {
    const drag = dragRef.current;
    if (drag?.dragging && dragDraft) {
      suppressClickRef.current = true;
      movePlacement(dragDraft.placementId, dragDraft.row, dragDraft.col);
    }
    dragRef.current = undefined;
    setDragDraft(undefined);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableShortcutTarget(event.target)) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "c") {
        event.preventDefault();
        copySelection();
        return;
      }
      if (command && key === "v") {
        event.preventDefault();
        pasteClipboard();
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (command && key === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedBaseUnitId(undefined);
        setSelectedPlacementId(undefined);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (key === "r") {
        event.preventDefault();
        rotateSelection();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-[1500px] px-4 py-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">{locale === "zh" ? "单元组合" : "Unit Builder"}</div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{locale === "zh" ? "基础单元组合" : "BaseUnit composition"}</h1>
            <p className="mt-1 text-sm text-slate-500">{locale === "zh" ? "选择基础单元，点击网格放置。保存后会创建空间单元并清空编辑器。" : "Select a real BaseUnit and click the grid to place it. Saving creates a SpaceUnit and clears the editor."}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copySelection} disabled={!selectedPlacementId} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"><Copy size={16} />{locale === "zh" ? "复制" : "Copy"}</button>
            <button type="button" onClick={undo} disabled={historyPast.length === 0} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"><Undo2 size={16} />{locale === "zh" ? "撤销" : "Undo"}</button>
            <button type="button" onClick={redo} disabled={historyFuture.length === 0} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"><Redo2 size={16} />{locale === "zh" ? "重做" : "Redo"}</button>
            <button type="button" onClick={rotateSelection} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50"><RotateCw size={16} />{locale === "zh" ? "旋转" : "Rotate"}</button>
            <button type="button" onClick={deleteSelection} disabled={!selectedPlacementId} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40"><Trash2 size={16} />{locale === "zh" ? "删除" : "Delete"}</button>
            <button type="button" onClick={saveComposition} disabled={isSaving} className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60"><Save size={16} />{isSaving ? (locale === "zh" ? "正在生成预览..." : "Generating preview...") : (locale === "zh" ? "保存组合" : "Save composition")}</button>
          </div>
        </div>

        {message ? <div className="mb-3 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700">{message}</div> : null}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)_290px] xl:grid-cols-[300px_minmax(430px,1fr)_360px]">
          <section className="min-h-[620px] overflow-hidden rounded-md border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-3 py-2 text-sm font-bold">{locale === "zh" ? `真实 Base Unit（${project.baseUnits.length}）` : `Real BaseUnits (${project.baseUnits.length})`}</div>
            <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto [scrollbar-width:thin]">
              {project.baseUnits.map((unit) => (
                <button key={unit.id} type="button" onClick={() => { setSelectedBaseUnitId(unit.id); setSelectedPlacementId(undefined); setPlacementRotation(0); }} className={`flex w-full items-center gap-3 border-l-[3px] p-3 text-left focus-visible:-outline-offset-2 ${selectedBaseUnitId === unit.id ? "border-l-blue-600 bg-blue-50" : "border-l-transparent hover:bg-slate-50"}`}>
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded bg-slate-50"><Image src={unit.previewImage} alt={t(unit.name)} fill sizes="56px" className="object-contain" loading="lazy" /></div>
                  <div className="min-w-0"><div className="text-sm font-bold">{t(unit.name)}</div><div className="mt-1 text-xs text-slate-500">{unit.category === "building" ? (locale === "zh" ? "建筑" : "Building") : (locale === "zh" ? "景观" : "Landscape")} / {formatUnitHeight(unit.heightM, locale)}</div><div className="mt-1 text-[11px] text-slate-400">{unit.id}</div></div>
                </button>
              ))}

              {userSpaceUnits.length > 0 ? (
                <div className="mt-4 border-t border-slate-200 pt-3">
                  <div className="mb-2 text-xs font-bold text-slate-500">{locale === "zh" ? "\u5df2\u4fdd\u5b58 SpaceUnit" : "Saved SpaceUnits"}</div>
                  <div className="space-y-2">
                    {userSpaceUnits.map((unit) => (
                      <div key={unit.id} className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2">
                        <div className="truncate text-sm font-bold text-slate-900">{t(unit.name)}</div>
                        <div className="mt-1 text-xs text-slate-500">{unit.footprint.w}{" × "}{unit.footprint.h} / {unit.simulationGeometry.footprintCells.length} {locale === "zh" ? "\u683c" : "cells"}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="min-w-0 overflow-x-auto rounded-md border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-3"><div className="text-sm font-bold">{locale === "zh" ? "6 × 6 组合网格" : "6 × 6 composition grid"}</div><div className="text-xs text-slate-500">{locale === "zh" ? `待放置旋转 ${placementRotation}°` : `Placement rotation ${placementRotation}°`}</div></div>
            <div ref={gridRef} onMouseMove={onGridMouseMove} onMouseUp={stopDragging} onMouseLeave={stopDragging} className="relative mx-auto grid w-max overflow-hidden border border-slate-300" style={{ gridTemplateColumns: `repeat(${builderCols}, ${cellPx}px)`, gridTemplateRows: `repeat(${builderRows}, ${cellPx}px)` }}>
              {Array.from({ length: builderRows * builderCols }).map((_, index) => {
                const row = Math.floor(index / builderCols); const col = index % builderCols;
                return <button key={`${row}-${col}`} type="button" onClick={() => placeAt(row, col)} className="border border-slate-200 bg-white text-[10px] text-slate-400 hover:bg-blue-50">{row + 1}-{col + 1}</button>;
              })}
              {placements.flatMap((placement) => {
                const unit = project.baseUnits.find((item) => item.id === placement.baseUnitId);
                if (!unit) return [];
                return placementCells(unit, placement).map((cell, index) => <button key={`${placement.id}-${cell.row}-${cell.col}`} type="button" onMouseDown={(event) => onPlacementMouseDown(event, placement, cell)} onClick={() => { if (suppressClickRef.current) { suppressClickRef.current = false; return; } setSelectedPlacementId(placement.id); setSelectedBaseUnitId(undefined); }} className={`absolute z-10 border text-[9px] font-bold text-white ${selectedPlacementId === placement.id ? "border-slate-950 ring-2 ring-slate-900/20" : "border-white"} ${dragDraft?.placementId === placement.id ? "opacity-35" : ""}`} style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: getUnitDisplayColor(unit) }}>{index === 0 ? t(unit.name) : null}</button>);
              })}
              {dragDraft ? (() => {
                const placement = placements.find((item) => item.id === dragDraft.placementId);
                const unit = project.baseUnits.find((item) => item.id === placement?.baseUnitId);
                if (!placement || !unit) return null;
                return placementCells(unit, { ...placement, row: dragDraft.row, col: dragDraft.col }).map((cell, index) => (
                  <div key={`drag-${cell.row}-${cell.col}`} className={`pointer-events-none absolute z-20 flex items-center justify-center border-2 text-[9px] font-bold ${dragDraft.valid ? "border-blue-500 bg-blue-500/70 text-white" : "border-rose-500 bg-rose-500/30 text-rose-800"}`} style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx }}>{index === 0 ? t(unit.name) : null}</div>
                ));
              })() : null}
            </div>
            <div className="mt-3 text-xs text-slate-400">{locale === "zh" ? "点击放置；拖动已放置 Base Unit 可移动；R 旋转；Delete 删除；Ctrl+C/V 复制粘贴。" : "Click to place; drag placed BaseUnits to move; R rotates; Delete removes; Ctrl+C/V copies and pastes."}</div>
          </section>

          <section className="overflow-hidden rounded-md border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-3"><label className="text-xs font-bold text-slate-500">{locale === "zh" ? "组合名称" : "Composition name"}<input value={name} onChange={(event) => setName(event.target.value)} placeholder={locale === "zh" ? "请输入新组合名称" : "Enter a new composition name"} className="mt-2 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900" /></label></div>
            <LazyThreeModelCanvas models={models} grid={{ rows: builderRows, cols: builderCols, cellSizeM: project.grid.cellSizeM }} className="h-[360px] w-full" onCaptureReady={handleCaptureReady} />
            <div className="border-t border-slate-200 p-3 text-xs text-slate-500">{locale === "zh" ? `已放置 ${placements.length} 个 Base Unit。模型优先使用 GLB 自带材质。` : `${placements.length} BaseUnits placed. Embedded GLB materials take priority.`}</div>
          </section>
        </div>
      </div>
    </>
  );
}
