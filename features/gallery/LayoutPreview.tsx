"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import type { DesignLayout, Project } from "@/domain/types";
import { getPlacedCells } from "@/engines/geometry-engine";
import { getPlacementDisplayCode, getPlacementLabelCell } from "@/engines/placement-code-engine";
import { resolveGridSurface } from "@/engines/grid-surface-engine";
import { getUnitDisplayColor } from "@/features/studio/unit-presentation";

type Snapshot = Pick<DesignLayout, "placedUnits" | "projectVersion">;

export function LayoutPreview({ project, layout }: { project: Project; layout: Snapshot }) {
  const { locale } = useLocale();
  const units = new Map(project.spaceUnits.map((unit) => [unit.id, unit]));
  const compatible = layout.projectVersion === project.projectVersion && layout.placedUnits.every((item) => units.has(item.spaceUnitId));
  const { cols, rows } = project.grid;
  if (!compatible || !layout.placedUnits.length) {
    return (
      <div className="flex aspect-[18/13] items-center justify-center bg-slate-50 px-4 text-center text-sm text-slate-500">
        {compatible ? (locale === "zh" ? "此版本还没有放置单元" : "This version is empty") : (locale === "zh" ? "原场地或单元已变化，无法准确预览" : "Site or units changed. Preview unavailable.")}
      </div>
    );
  }
  return (
    <svg viewBox={`0 0 ${cols} ${rows}`} className="block w-full border border-slate-200 bg-white" role="img" aria-label={locale === "zh" ? `方案平面图，共 ${layout.placedUnits.length} 个单元` : `Site plan with ${layout.placedUnits.length} units`}>
      {resolveGridSurface(project).map(({ row, col, surface }) => (
        <rect key={`${row}-${col}`} x={col} y={row} width="1" height="1" fill={surface === "ground" ? "white" : surface === "road" ? "#e7e7e2" : "#cbd5e1"} stroke="#e2e8f0" strokeWidth="0.025" />
      ))}
      {layout.placedUnits.map((placed) => {
        const unit = units.get(placed.spaceUnitId);
        if (!unit) return null;
        const code = getPlacementDisplayCode(project, placed);
        const anchor = getPlacementLabelCell(unit, placed);
        return (
          <g key={placed.id} fill={getUnitDisplayColor(unit)} stroke="#475569" strokeWidth="0.045">
            <title>{unit.name[locale]}</title>
            {getPlacedCells(unit, placed).map(({ row, col }) => (
              <rect key={`${row}-${col}`} x={col} y={row} width="1" height="1" />
            ))}
            {code && (
              <text x={anchor.col + 0.5} y={anchor.row + 0.53} fill="#0f172a" stroke="white" strokeWidth="0.06" paintOrder="stroke" fontSize={Math.min(0.45, 1.3 / code.length)} fontWeight="600" textAnchor="middle" dominantBaseline="middle">{code}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
