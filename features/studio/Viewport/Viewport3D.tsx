"use client";

import { useMemo } from "react";
import type { Project } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitByPlacement, useStudioStore } from "../studio-store";
import type { ThreeCameraProjection, ThreeModelInstance } from "./ThreeModelCanvas";
import { LazyThreeModelCanvas } from "./LazyThreeModelCanvas";
import { createSpaceUnitModelInstances } from "./space-unit-models";

export function Viewport3D({ project, cameraProjection = "perspective", onWebglUnavailable }: { project: Project; cameraProjection?: ThreeCameraProjection; onWebglUnavailable?: () => void }) {
  const { locale } = useLocale();
  const placedUnits = useStudioStore((state) => state.placedUnits);
  const rotationMode = useStudioStore((state) => state.rotationMode);
  const viewportResetToken = useStudioStore((state) => state.viewportResetToken);

  const models = useMemo<ThreeModelInstance[]>(() => placedUnits.flatMap((placed) => {
    const unit = getUnitByPlacement(project, placed);
    return unit ? createSpaceUnitModelInstances(project, unit, placed) : [];
  }), [placedUnits, project]);

  return (
    <div data-three-viewport={cameraProjection} className="relative h-full min-h-0 overflow-hidden bg-slate-100">
      <LazyThreeModelCanvas models={models} grid={{ rows: project.grid.rows, cols: project.grid.cols, cellSizeM: project.grid.cellSizeM }} className="absolute inset-0 h-full w-full" cameraAzimuthDeg={rotationMode ? 135 : 45} cameraProjection={cameraProjection} resetViewKey={viewportResetToken} onWebglUnavailable={onWebglUnavailable} />
      {models.length === 0 ? <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border border-dashed border-slate-300 bg-white/90 px-4 py-3 text-center text-xs text-slate-500">{locale === "zh" ? "尚未放置单元，请先在 2D 画布中放置空间单元。" : "No units placed. Place space units in the 2D canvas first."}</div> : null}
    </div>
  );
}