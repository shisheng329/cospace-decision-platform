"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { PlacementStatus, Project } from "@/domain/types";
import { getPlacedCells, getRotatedFootprintCells, validatePlacement } from "@/engines/geometry-engine";
import { isEditableShortcutTarget } from "@/engines/grid-edit-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitDisplayColor } from "../unit-presentation";
import { isEvaluationLayerAvailable } from "../Layers/layer-availability";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

const cellPx = 34;
const dragThresholdPx = 4;

const statusText: Record<PlacementStatus | "idle", { zh: string; en: string }> = {
  idle: { zh: "请选择空间单元或点击已放置单元", en: "Select a SpaceUnit or click a placed unit" },
  valid: { zh: "可放置，点击继续放置", en: "Placeable, click to place" },
  out_of_boundary: { zh: "超出边界，不能放置", en: "Out of boundary, cannot place" },
  blocked: { zh: "阻挡格不可放置", en: "Blocked cell, cannot place" },
  collision: { zh: "存在冲突，不能放置", en: "Conflict, cannot place" },
  invalid_by_rule: { zh: "不符合项目规则，不能放置", en: "Invalid by rule, cannot place" }
};

const statusClass = {
  idle: "bg-slate-100 text-slate-500",
  placing: "bg-blue-50 text-blue-700",
  valid: "bg-emerald-50 text-emerald-700",
  conflict: "bg-rose-50 text-rose-700 ring-1 ring-rose-100"
};

type DragRef = {
  placedId: string;
  startX: number;
  startY: number;
  offsetRow: number;
  offsetCol: number;
  dragging: boolean;
};

type DragDraft = {
  placedId: string;
  row: number;
  col: number;
  status: PlacementStatus;
};

export function Viewport2D({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const viewportScale = useStudioStore((state) => state.viewportScale);
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const setViewportScale = useStudioStore((state) => state.setViewportScale);
  const placeSpaceUnit = useStudioStore((state) => state.placeSpaceUnit);
  const movePlacedSpaceUnit = useStudioStore((state) => state.movePlacedSpaceUnit);
  const selectSpaceUnit = useStudioStore((state) => state.selectSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const rotateSelectedSpaceUnit = useStudioStore((state) => state.rotateSelectedSpaceUnit);
  const deleteSelectedSpaceUnit = useStudioStore((state) => state.deleteSelectedSpaceUnit);
  const copySelectedSpaceUnit = useStudioStore((state) => state.copySelectedSpaceUnit);
  const pasteCopiedSpaceUnit = useStudioStore((state) => state.pasteCopiedSpaceUnit);
  const undo = useStudioStore((state) => state.undo);
  const redo = useStudioStore((state) => state.redo);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined);
  const dragRef = useRef<DragRef | undefined>(undefined);
  const suppressClickRef = useRef(false);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number }>();
  const [dragDraft, setDragDraft] = useState<DragDraft>();
  const [panning, setPanning] = useState(false);
  const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const previewPlacement = selectedUnit && hoverCell && !dragDraft ? { id: "__preview", row: hoverCell.row, col: hoverCell.col, rotationDeg: 0 } : undefined;
  const previewStatus = selectedUnit && previewPlacement ? validatePlacement(project, placedUnits, selectedUnit, previewPlacement) : undefined;
  const previewCells = selectedUnit ? getRotatedFootprintCells(selectedUnit, 0) : [];

  const occupiedByCell = useMemo(() => {
    const map = new Map<string, string>();
    placedUnits.forEach((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (!unit) return;
      getPlacedCells(unit, placed).forEach((cell) => map.set(`${cell.row}:${cell.col}`, placed.id));
    });
    return map;
  }, [placedUnits, project]);

  const activeLayerCells = useMemo(() => environmentLayers
    .filter((layer) => activeLayers[layer.layerId] && isEvaluationLayerAvailable(layer))
    .flatMap((layer) => layer.cells.map((cell) => ({
      ...cell,
      layerId: layer.layerId,
      normalized: layer.min === null || layer.max === null || layer.max === layer.min
        ? 0.5
        : Math.max(0, Math.min(1, (cell.value - layer.min) / (layer.max - layer.min)))
    }))), [activeLayers, environmentLayers]);

  const dragUnit = dragDraft ? getUnitByPlacement(project, placedUnits.find((placed) => placed.id === dragDraft.placedId) ?? { id: "", spaceUnitId: "", row: 0, col: 0, rotationDeg: 0 }) : undefined;
  const dragCells = dragUnit && dragDraft ? getRotatedFootprintCells(dragUnit, placedUnits.find((placed) => placed.id === dragDraft.placedId)?.rotationDeg ?? 0) : [];

  function getCellFromPointer(clientX: number, clientY: number) {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
    const renderedCellW = rect.width / project.grid.cols;
    const renderedCellH = rect.height / project.grid.rows;
    const col = Math.floor((clientX - rect.left) / renderedCellW);
    const row = Math.floor((clientY - rect.top) / renderedCellH);
    if (row < 0 || row >= project.grid.rows || col < 0 || col >= project.grid.cols) return undefined;
    return { row, col };
  }

  function updateHoverFromPointer(clientX: number, clientY: number) {
    setHoverCell(getCellFromPointer(clientX, clientY));
  }

  function onCellClick(row: number, col: number) {
    if (selectedSpaceUnitId) {
      placeSpaceUnit(project, row, col);
      return;
    }
    selectPlacedUnit(occupiedByCell.get(`${row}:${col}`));
  }

  function onMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.button !== 1 || !scrollRef.current) return;
    event.preventDefault();
    panRef.current = { x: event.clientX, y: event.clientY, left: scrollRef.current.scrollLeft, top: scrollRef.current.scrollTop };
    setPanning(true);
  }

  function onPlacedMouseDown(event: ReactMouseEvent<HTMLButtonElement>, placedId: string, cell: { row: number; col: number }) {
    if (event.button !== 0) return;
    const placed = placedUnits.find((item) => item.id === placedId);
    if (!placed) return;
    event.stopPropagation();
    selectPlacedUnit(placedId);
    dragRef.current = {
      placedId,
      startX: event.clientX,
      startY: event.clientY,
      offsetRow: cell.row - placed.row,
      offsetCol: cell.col - placed.col,
      dragging: false
    };
  }

  function onMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    updateHoverFromPointer(event.clientX, event.clientY);
    const drag = dragRef.current;
    if (drag) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      const cell = getCellFromPointer(event.clientX, event.clientY);
      if (cell && distance > dragThresholdPx) {
        event.preventDefault();
        drag.dragging = true;
        const current = placedUnits.find((placed) => placed.id === drag.placedId);
        const unit = getUnitByPlacement(project, current ?? { id: "", spaceUnitId: "", row: 0, col: 0, rotationDeg: 0 });
        if (current && unit) {
          const draft = { ...current, row: cell.row - drag.offsetRow, col: cell.col - drag.offsetCol };
          setDragDraft({ placedId: drag.placedId, row: draft.row, col: draft.col, status: validatePlacement(project, placedUnits, unit, draft) });
        }
      }
      return;
    }
    if (!panning || !panRef.current || !scrollRef.current) return;
    event.preventDefault();
    scrollRef.current.scrollLeft = panRef.current.left - (event.clientX - panRef.current.x);
    scrollRef.current.scrollTop = panRef.current.top - (event.clientY - panRef.current.y);
  }

  function stopDragOrPan() {
    const drag = dragRef.current;
    if (drag?.dragging && dragDraft) {
      suppressClickRef.current = true;
      if (dragDraft.status === "valid") {
        movePlacedSpaceUnit(project, dragDraft.placedId, dragDraft.row, dragDraft.col);
      }
    }
    dragRef.current = undefined;
    setDragDraft(undefined);
    panRef.current = undefined;
    setPanning(false);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableShortcutTarget(event.target)) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "c") {
        event.preventDefault();
        copySelectedSpaceUnit();
        return;
      }
      if (command && key === "v") {
        event.preventDefault();
        pasteCopiedSpaceUnit(project, hoverCell);
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(project);
        else undo(project);
        return;
      }
      if (command && key === "y") {
        event.preventDefault();
        redo(project);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (selectedSpaceUnitId) selectSpaceUnit(undefined);
        else selectPlacedUnit(undefined);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelectedSpaceUnit(project);
        return;
      }
      if (key === "r") {
        event.preventDefault();
        rotateSelectedSpaceUnit(project);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [copySelectedSpaceUnit, deleteSelectedSpaceUnit, hoverCell, pasteCopiedSpaceUnit, project, redo, rotateSelectedSpaceUnit, selectPlacedUnit, selectSpaceUnit, selectedSpaceUnitId, undo]);

  const statusLabel = dragDraft
    ? t(statusText[dragDraft.status])
    : selectedUnit
      ? previewStatus
        ? t(statusText[previewStatus])
        : locale === "zh"
          ? `正在放置：${t(selectedUnit.name)}，按 Esc 退出`
          : `Placing: ${t(selectedUnit.name)}, Esc to exit`
      : t(statusText.idle);
  const statusPillClass = dragDraft
    ? dragDraft.status === "valid" ? statusClass.valid : statusClass.conflict
    : previewStatus === "valid" ? statusClass.valid : previewStatus ? statusClass.conflict : selectedUnit ? statusClass.placing : statusClass.idle;

  return (
    <div
      ref={scrollRef}
      className={`h-full overflow-auto overscroll-contain p-6 pt-16 ${panning ? "cursor-grabbing" : dragDraft ? "cursor-grabbing" : "cursor-default"}`}
      onWheel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setViewportScale(viewportScale - event.deltaY * 0.001);
      }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={stopDragOrPan}
      onMouseLeave={() => {
        setHoverCell(undefined);
        stopDragOrPan();
      }}
      style={{ touchAction: "none" }}
    >
      <div className="mx-auto w-max rounded-lg border border-slate-300 bg-white p-5 shadow-panel" style={{ transform: `scale(${viewportScale})`, transformOrigin: "top center" }}>
        <div className="mb-3 flex items-center justify-between gap-4 text-xs text-slate-500">
          <span>2D Grid / {project.site.widthM}m x {project.site.heightM}m</span>
          <span className={`rounded-full px-2 py-1 font-bold ${statusPillClass}`}>{statusLabel}</span>
        </div>
        <div
          ref={gridRef}
          className="relative grid overflow-hidden border border-slate-300 bg-slate-50"
          onMouseMove={(event) => updateHoverFromPointer(event.clientX, event.clientY)}
          style={{ gridTemplateColumns: `repeat(${project.grid.cols}, ${cellPx}px)`, gridTemplateRows: `repeat(${project.grid.rows}, ${cellPx}px)` }}
        >
          {Array.from({ length: project.grid.rows * project.grid.cols }).map((_, index) => {
            const row = Math.floor(index / project.grid.cols);
            const col = index % project.grid.cols;
            const blocked = project.grid.blockedCells.some((cell) => cell.row === row && cell.col === col);
            return (
              <button
                key={`${row}-${col}`}
                type="button"
                onClick={() => onCellClick(row, col)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  const placedId = occupiedByCell.get(`${row}:${col}`);
                  if (placedId) selectPlacedUnit(placedId);
                  setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId, cell: { row, col } });
                }}
                className={`border border-slate-200 text-[9px] ${blocked ? "bg-slate-300 text-slate-500" : "bg-white hover:bg-blue-50"}`}
                style={{ width: cellPx, height: cellPx }}
              >
                {project.grid.showCellLabels ? `${row + 1}-${col + 1}` : ""}
              </button>
            );
          })}
          {activeLayerCells.map((cell) => {
            const palette = {
              "green-ratio": [34, 197, 94],
              sunlight: [245, 158, 11],
              wind: [14, 165, 233],
              visibility: [139, 92, 246]
            }[cell.layerId];
            return (
              <div
                key={`layer-${cell.layerId}-${cell.row}-${cell.col}`}
                className="pointer-events-none absolute z-[5]"
                style={{
                  left: cell.col * cellPx,
                  top: cell.row * cellPx,
                  width: cellPx,
                  height: cellPx,
                  backgroundColor: `rgba(${palette.join(",")},${0.12 + cell.normalized * 0.4})`
                }}
                title={`${cell.layerId}: ${Number(cell.value.toFixed(2))}`}
              />
            );
          })}
          {placedUnits.flatMap((placed) => {
            const unit = getUnitByPlacement(project, placed);
            if (!unit) return [];
            const color = getUnitDisplayColor(unit);
            const isDragging = dragDraft?.placedId === placed.id;
            return getPlacedCells(unit, placed).map((cell, index) => (
              <button
                key={`${placed.id}-${cell.row}-${cell.col}`}
                type="button"
                aria-label={t(unit.name)}
                onMouseDown={(event) => onPlacedMouseDown(event, placed.id, cell)}
                onClick={(event) => {
                  event.stopPropagation();
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  selectPlacedUnit(placed.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  selectPlacedUnit(placed.id);
                  setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId: placed.id });
                }}
                className={`absolute z-10 flex items-center justify-center border text-center text-[8px] font-bold leading-3 text-white shadow-sm ${selectedPlacedId === placed.id ? "border-slate-950 ring-1 ring-slate-900/20" : "border-white/70"} ${isDragging ? "opacity-35" : ""}`}
                style={{ left: cell.col * cellPx, top: cell.row * cellPx, width: cellPx, height: cellPx, backgroundColor: color }}
                title={`${t(unit.name)} / ${placed.rotationDeg}deg`}
              >
                {index === 0 ? <span className="line-clamp-2 px-0.5">{t(unit.name)}</span> : null}
              </button>
            ));
          })}
          {dragDraft && dragUnit
            ? dragCells.map((cell, index) => (
                <div
                  key={`drag-${cell.row}-${cell.col}`}
                  className={`pointer-events-none absolute z-30 flex items-center justify-center border-2 text-center text-[8px] font-bold leading-3 ${dragDraft.status === "valid" ? "border-blue-500 bg-blue-500/70 text-white" : "border-rose-500 bg-rose-500/30 text-rose-800"}`}
                  style={{ left: (dragDraft.col + cell.col) * cellPx, top: (dragDraft.row + cell.row) * cellPx, width: cellPx, height: cellPx }}
                >
                  {index === 0 ? <span className="line-clamp-2 px-0.5">{t(dragUnit.name)}</span> : null}
                </div>
              ))
            : null}
          {selectedUnit && hoverCell && !dragDraft
            ? previewCells.map((cell) => (
                <div
                  key={`preview-${cell.row}-${cell.col}`}
                  className={`pointer-events-none absolute z-20 border-2 ${previewStatus === "valid" ? "border-blue-500 bg-blue-500/20" : "border-rose-500 bg-rose-500/25"}`}
                  style={{ left: (hoverCell.col + cell.col) * cellPx, top: (hoverCell.row + cell.row) * cellPx, width: cellPx, height: cellPx }}
                />
              ))
            : null}
        </div>
        <div className="mt-3 text-[11px] text-slate-400">
          {locale === "zh" ? "滚轮缩放画布；按住鼠标中键平移；拖动已放置单元可移动；右键打开操作菜单。" : "Wheel to zoom; hold middle mouse to pan; drag placed units to move; right-click for actions."}
        </div>
      </div>
    </div>
  );
}
