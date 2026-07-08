"use client";

import { useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { PlacementStatus, Project } from "@/domain/types";
import { getPlacedCells, getRotatedFootprint, validatePlacement } from "@/engines/geometry-engine";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

const cellPx = 34;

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

export function Viewport2D({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const viewportScale = useStudioStore((state) => state.viewportScale);
  const setViewportScale = useStudioStore((state) => state.setViewportScale);
  const placeSpaceUnit = useStudioStore((state) => state.placeSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number }>();
  const [panning, setPanning] = useState(false);
  const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const previewPlacement = selectedUnit && hoverCell ? { id: "__preview", row: hoverCell.row, col: hoverCell.col, rotationDeg: 0 } : undefined;
  const previewStatus = selectedUnit && previewPlacement ? validatePlacement(project, placedUnits, selectedUnit, previewPlacement) : undefined;

  const occupiedByCell = useMemo(() => {
    const map = new Map<string, string>();
    placedUnits.forEach((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (!unit) return;
      getPlacedCells(unit, placed).forEach((cell) => map.set(`${cell.row}:${cell.col}`, placed.id));
    });
    return map;
  }, [placedUnits, project]);

  function updateHoverFromPointer(clientX: number, clientY: number) {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const renderedCellW = rect.width / project.grid.cols;
    const renderedCellH = rect.height / project.grid.rows;
    const col = Math.floor((clientX - rect.left) / renderedCellW);
    const row = Math.floor((clientY - rect.top) / renderedCellH);
    if (row < 0 || row >= project.grid.rows || col < 0 || col >= project.grid.cols) {
      setHoverCell(undefined);
      return;
    }
    setHoverCell({ row, col });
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

  function onMouseMove(event: ReactMouseEvent<HTMLDivElement>) {
    updateHoverFromPointer(event.clientX, event.clientY);
    if (!panning || !panRef.current || !scrollRef.current) return;
    event.preventDefault();
    scrollRef.current.scrollLeft = panRef.current.left - (event.clientX - panRef.current.x);
    scrollRef.current.scrollTop = panRef.current.top - (event.clientY - panRef.current.y);
  }

  function stopPanning() {
    panRef.current = undefined;
    setPanning(false);
  }

  const statusLabel = selectedUnit
    ? previewStatus
      ? t(statusText[previewStatus])
      : locale === "zh"
        ? `正在放置：${t(selectedUnit.name)}，按 Esc 退出`
        : `Placing: ${t(selectedUnit.name)}, Esc to exit`
    : t(statusText.idle);
  const statusPillClass = previewStatus === "valid" ? statusClass.valid : previewStatus ? statusClass.conflict : selectedUnit ? statusClass.placing : statusClass.idle;
  const previewFootprint = selectedUnit ? getRotatedFootprint(selectedUnit, 0) : undefined;

  return (
    <div
      ref={scrollRef}
      className={`h-full overflow-auto overscroll-contain p-6 pt-16 ${panning ? "cursor-grabbing" : "cursor-default"}`}
      onWheel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setViewportScale(viewportScale - event.deltaY * 0.001);
      }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={stopPanning}
      onMouseLeave={() => {
        setHoverCell(undefined);
        stopPanning();
      }}
      style={{ touchAction: "none" }}
    >
      <div className="mx-auto w-max rounded-lg border border-slate-300 bg-white p-5 shadow-panel" style={{ transform: `scale(${viewportScale})`, transformOrigin: "top center" }}>
        <div className="mb-3 flex items-center justify-between gap-4 text-xs text-slate-500">
          <span>2D Grid / {project.site.widthM}m x {project.site.heightM}m</span>
          <span className={`rounded-full px-2 py-1 font-bold ${statusPillClass}`}>
            {statusLabel}
          </span>
        </div>
        <div
          ref={gridRef}
          className="relative grid border border-slate-300 bg-slate-50"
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
                  if (placedId) {
                    selectPlacedUnit(placedId);
                  }
                  setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId, cell: { row, col } });
                }}
                className={`border border-slate-200 text-[9px] ${blocked ? "bg-slate-300" : "bg-white hover:bg-blue-50"}`}
                style={{ width: cellPx, height: cellPx }}
              >
                {project.grid.showCellLabels ? `${row + 1}-${col + 1}` : ""}
              </button>
            );
          })}
          {placedUnits.map((placed) => {
            const unit = getUnitByPlacement(project, placed);
            if (!unit) return null;
            const footprint = getRotatedFootprint(unit, placed.rotationDeg);
            return (
              <button
                key={placed.id}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  selectPlacedUnit(placed.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  selectPlacedUnit(placed.id);
                  setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId: placed.id });
                }}
                className={`absolute flex items-center justify-center rounded-md border-2 px-1 text-center text-[10px] font-bold text-white shadow-sm ${selectedPlacedId === placed.id ? "border-slate-950 ring-2 ring-slate-900/20" : "border-white/70"}`}
                style={{ left: placed.col * cellPx, top: placed.row * cellPx, width: footprint.w * cellPx, height: footprint.h * cellPx, backgroundColor: unit.color }}
                title={`${t(unit.name)} / ${placed.rotationDeg}deg`}
              >
                {t(unit.name)}
              </button>
            );
          })}
          {selectedUnit && hoverCell && previewFootprint && previewStatus === "valid" ? (
            <div className="pointer-events-none absolute rounded-md border-2 border-blue-500 bg-blue-500/20" style={{ left: hoverCell.col * cellPx, top: hoverCell.row * cellPx, width: previewFootprint.w * cellPx, height: previewFootprint.h * cellPx }} />
          ) : null}
          {selectedUnit && hoverCell && previewFootprint && previewStatus && previewStatus !== "valid" ? (
            <div className="pointer-events-none absolute rounded-md border-2 border-rose-500 bg-rose-500/25" style={{ left: hoverCell.col * cellPx, top: hoverCell.row * cellPx, width: previewFootprint.w * cellPx, height: previewFootprint.h * cellPx }} />
          ) : null}
        </div>
        <div className="mt-3 text-[11px] text-slate-400">
          {locale === "zh" ? "滚轮缩放画布；按住鼠标中键平移；右键已放置单元打开操作菜单。" : "Wheel to zoom; hold middle mouse to pan; right-click placed units for actions."}
        </div>
      </div>
    </div>
  );
}
