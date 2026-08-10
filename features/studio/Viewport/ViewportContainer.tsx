"use client";

import { useCallback, useEffect, useState } from "react";
import type { Project } from "@/domain/types";
import { useStudioStore } from "../studio-store";
import { axonometricProjection } from "./AxonometricView";
import { Viewport2D } from "./Viewport2D";
import { Viewport3D } from "./Viewport3D";

function ViewportCompass({ northAngleDeg }: { northAngleDeg: number }) {
  return (
    <div
      aria-label={`画布北向，顺时针偏转 ${northAngleDeg} 度`}
      className="flex h-12 w-12 flex-col items-center justify-center rounded-full border border-slate-200 bg-white/90 text-[10px] font-bold text-slate-700 shadow-sm backdrop-blur"
      data-north-angle={northAngleDeg}
      data-testid="viewport-compass"
    >
      <span className="leading-none">N</span>
      <span aria-hidden="true" className="mt-0.5 block text-base leading-none text-blue-600" style={{ transform: `rotate(${northAngleDeg}deg)` }}>↑</span>
    </div>
  );
}

export function ViewportContainer({ project }: { project: Project }) {
  const viewMode = useStudioStore((state) => state.viewMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    if (viewMode !== "2d") setWebglUnavailable(false);
  }, [viewMode]);

  const handleWebglUnavailable = useCallback(() => {
    setWebglUnavailable(true);
    setViewMode("2d");
  }, [setViewMode]);

  const threeProjection = viewMode === "axonometric" ? axonometricProjection : "perspective";
  const content = viewMode === "3d" || viewMode === "axonometric"
    ? <Viewport3D project={project} cameraProjection={threeProjection} onWebglUnavailable={handleWebglUnavailable} />
    : viewMode === "split"
      ? <div className="grid h-full grid-cols-2"><Viewport2D project={project} /><Viewport3D project={project} onWebglUnavailable={handleWebglUnavailable} /></div>
      : <Viewport2D project={project} />;

  return (
    <div className="relative h-full overscroll-contain" onWheel={(event) => { if (viewMode !== "2d" && viewMode !== "split") { event.preventDefault(); event.stopPropagation(); } }}>
      {content}
      {viewMode === "2d" ? <div className="pointer-events-none absolute inset-0 z-30" data-testid="viewport-bottom-right-overlays">
        <div className="absolute bottom-12 right-3 flex flex-col items-end gap-2">
          <ViewportCompass northAngleDeg={project.site.northAngleDeg} />
        </div>
      </div> : null}
      {webglUnavailable ? <div role="alert" className="absolute bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 shadow-sm">当前设备无法启动三维视图，已返回 2D 工作区。</div> : null}
    </div>
  );
}
