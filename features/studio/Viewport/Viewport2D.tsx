"use client";

import { useMemo, useState } from "react";
import type { Project } from "@/domain/types";
import { getPlacedCells, getRotatedFootprint, validatePlacement } from "@/engines/geometry-engine";
import { getUnitByPlacement, useStudioStore } from "../studio-store";

const cellPx = 34;

export function Viewport2D({ project }: { project: Project }) {
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const selectedSpaceUnitId = useStudioStore((state) => state.selectedSpaceUnitId);
  const selectedPlacedId = useStudioStore((state) => state.selectedPlacedId);
  const placeSpaceUnit = useStudioStore((state) => state.placeSpaceUnit);
  const selectPlacedUnit = useStudioStore((state) => state.selectPlacedUnit);
  const setContextMenu = useStudioStore((state) => state.setContextMenu);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number }>();
  const [scale, setScale] = useState(1);
  const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
  const previewStatus = selectedUnit && hoverCell ? validatePlacement(project, placedUnits, selectedUnit, { id: "__preview", row: hoverCell.row, col: hoverCell.col, rotationDeg: 0 }) : undefined;

  const occupiedByCell = useMemo(() => {
    const map = new Map<string, string>();
    placedUnits.forEach((placed) => {
      const unit = getUnitByPlacement(project, placed);
      if (!unit) return;
      getPlacedCells(unit, placed).forEach((cell) => map.set(`${cell.row}:${cell.col}`, placed.id));
    });
    return map;
  }, [placedUnits, project]);

  function onCellClick(row: number, col: number) {
    if (selectedSpaceUnitId) {
      placeSpaceUnit(project, row, col);
      return;
    }
    selectPlacedUnit(occupiedByCell.get(`${row}:${col}`));
  }

  return (
    <div className="h-full overflow-auto p-8" onWheel={(event) => setScale((current) => Math.max(0.6, Math.min(1.8, current - event.deltaY * 0.001)))}>
      <div className="mx-auto w-max rounded-lg border border-slate-300 bg-white p-5 shadow-panel" style={{ transform: `scale(${scale})`, transformOrigin: "top center" }}>
        <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
          <span>2D Grid / {project.site.widthM}m x {project.site.heightM}m</span>
          <span>placementStatus: {previewStatus ?? "idle"}</span>
        </div>
        <div className="relative grid border border-slate-300 bg-slate-50" style={{ gridTemplateColumns: `repeat(${project.grid.cols}, ${cellPx}px)`, gridTemplateRows: `repeat(${project.grid.rows}, ${cellPx}px)` }}>
          {Array.from({ length: project.grid.rows * project.grid.cols }).map((_, index) => {
            const row = Math.floor(index / project.grid.cols);
            const col = index % project.grid.cols;
            const blocked = project.grid.blockedCells.some((cell) => cell.row === row && cell.col === col);
            return (
              <button
                key={`${row}-${col}`}
                onMouseEnter={() => setHoverCell({ row, col })}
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
                onClick={(event) => {
                  event.stopPropagation();
                  selectPlacedUnit(placed.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  selectPlacedUnit(placed.id);
                  setContextMenu({ visible: true, x: event.clientX, y: event.clientY, placedId: placed.id });
                }}
                className={`absolute flex items-center justify-center rounded-md border-2 text-center text-[10px] font-bold text-white shadow-sm ${selectedPlacedId === placed.id ? "border-slate-950" : "border-white/70"}`}
                style={{ left: placed.col * cellPx, top: placed.row * cellPx, width: footprint.w * cellPx, height: footprint.h * cellPx, backgroundColor: unit.color }}
                title={`${unit.name.zh} / ${placed.rotationDeg}deg`}
              >
                {unit.name.zh}
              </button>
            );
          })}
          {selectedUnit && hoverCell ? (
            <div className={`pointer-events-none absolute rounded-md border-2 ${previewStatus === "valid" ? "border-blue-500 bg-blue-500/20" : "border-rose-500 bg-rose-500/20"}`} style={{ left: hoverCell.col * cellPx, top: hoverCell.row * cellPx, width: selectedUnit.footprint.w * cellPx, height: selectedUnit.footprint.h * cellPx }} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
