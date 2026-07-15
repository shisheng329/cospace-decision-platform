"use client";

import type { GridCellRef } from "@/domain/types";

type FootprintPreviewProps = {
  cells: GridCellRef[];
  bounds: { w: number; h: number };
  color: string;
  className?: string;
  maxSize?: number;
};

export function FootprintPreview({ cells, bounds, color, className = "", maxSize = 156 }: FootprintPreviewProps) {
  const active = new Set(cells.map((cell) => `${cell.row}:${cell.col}`));
  const maxDim = Math.max(bounds.w, bounds.h, 1);
  const cellSize = Math.max(14, Math.min(30, Math.floor(maxSize / maxDim)));

  return (
    <div className={`flex items-center justify-center rounded-md bg-slate-100 p-3 ${className}`}>
      <div
        className="grid gap-1 rounded bg-white p-1 shadow-inner"
        style={{ gridTemplateColumns: `repeat(${bounds.w}, ${cellSize}px)` }}
      >
        {Array.from({ length: bounds.w * bounds.h }).map((_, index) => {
          const row = Math.floor(index / bounds.w);
          const col = index % bounds.w;
          const isActive = active.has(`${row}:${col}`);
          return (
            <div
              key={`${row}-${col}`}
              className={`border ${isActive ? "border-white" : "border-slate-200 bg-slate-100"}`}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: isActive ? color : undefined
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
