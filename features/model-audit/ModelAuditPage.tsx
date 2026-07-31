"use client";

import { useMemo, useState } from "react";
import type { BaseUnit, Project, SpaceUnit } from "@/domain/types";
import { createSpaceUnitModelInstances } from "@/features/studio/Viewport/space-unit-models";
import { ThreeModelCanvas, type ThreeModelInstance } from "@/features/studio/Viewport/ThreeModelCanvas";
import { useLocale } from "@/components/layout/LocaleProvider";
import { getUnitDisplayColor } from "@/features/studio/unit-presentation";

export type ModelAssetStats = {
  fileSize: number;
  nodes: number;
  meshes: number;
  primitives: number;
  triangles: number;
  materials: number;
  textures: number;
  min: number[];
  max: number[];
};

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function baseModel(unit: BaseUnit, rotationDeg: number, cellSizeM: number): ThreeModelInstance[] {
  return [{
    id: unit.id,
    url: unit.visualModel,
    x: cellSizeM / 2,
    z: cellSizeM / 2,
    footprint: unit.footprint,
    rotationDeg,
    cellSizeM,
    heightM: unit.heightM,
    fallbackColor: getUnitDisplayColor(unit)
  }];
}

export function ModelAuditPage({ project, stats }: { project: Project; stats: Record<string, ModelAssetStats> }) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"base" | "space">("base");
  const [baseUnitId, setBaseUnitId] = useState(project.baseUnits[0]?.id ?? "");
  const [spaceUnitId, setSpaceUnitId] = useState(project.spaceUnits[0]?.id ?? "");
  const [rotationDeg, setRotationDeg] = useState(0);
  const selectedBase = project.baseUnits.find((unit) => unit.id === baseUnitId) ?? project.baseUnits[0];
  const selectedSpace = project.spaceUnits.find((unit) => unit.id === spaceUnitId) ?? project.spaceUnits[0];
  const models = useMemo(() => {
    if (mode === "base" && selectedBase) return baseModel(selectedBase, rotationDeg, project.grid.cellSizeM);
    if (mode === "space" && selectedSpace) return createSpaceUnitModelInstances(project, selectedSpace, { id: selectedSpace.id, row: 0, col: 0, rotationDeg });
    return [];
  }, [mode, project, rotationDeg, selectedBase, selectedSpace]);
  const activeStats = selectedBase ? stats[selectedBase.id] : undefined;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-blue-600">Development only</div>
          <h1 className="text-2xl font-bold text-slate-950">DTwin Model Audit</h1>
          <p className="mt-1 text-sm text-slate-500">Checks BaseUnit GLB scale/origin and SpaceUnit composition without writing project data.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["base", "space"] as const).map((item) => <button key={item} type="button" onClick={() => setMode(item)} className={`rounded-md px-3 py-2 text-sm font-bold ${mode === item ? "bg-blue-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{item === "base" ? "Base Unit" : "Space Unit"}</button>)}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <aside className="rounded-lg border border-slate-200 bg-white p-4">
          <label className="text-xs font-bold text-slate-500">{mode === "base" ? "Base Unit" : "Space Unit"}</label>
          {mode === "base" ? (
            <select value={baseUnitId} onChange={(event) => setBaseUnitId(event.target.value)} className="mt-2 w-full rounded-md border border-slate-200 px-3 py-2 text-sm">
              {project.baseUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.id} / {t(unit.name)}</option>)}
            </select>
          ) : (
            <select value={spaceUnitId} onChange={(event) => setSpaceUnitId(event.target.value)} className="mt-2 w-full rounded-md border border-slate-200 px-3 py-2 text-sm">
              {project.spaceUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.id} / {t(unit.name)}</option>)}
            </select>
          )}
          <div className="mt-4 grid grid-cols-4 gap-2">
            {[0, 90, 180, 270].map((value) => <button key={value} type="button" onClick={() => setRotationDeg(value)} className={`rounded-md px-2 py-2 text-xs font-bold ${rotationDeg === value ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"}`}>{value}°</button>)}
          </div>
          {activeStats ? (
            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <dt className="text-slate-500">Size</dt><dd className="text-right font-bold">{activeStats.fileSize}</dd>
              <dt className="text-slate-500">Meshes</dt><dd className="text-right font-bold">{activeStats.meshes}</dd>
              <dt className="text-slate-500">Primitives</dt><dd className="text-right font-bold">{activeStats.primitives}</dd>
              <dt className="text-slate-500">Triangles</dt><dd className="text-right font-bold">{activeStats.triangles}</dd>
              <dt className="text-slate-500">Materials</dt><dd className="text-right font-bold">{activeStats.materials}</dd>
              <dt className="text-slate-500">Textures</dt><dd className="text-right font-bold">{activeStats.textures}</dd>
              <dt className="text-slate-500">minY</dt><dd className="text-right font-bold">{formatNumber(activeStats.min[1])}</dd>
              <dt className="text-slate-500">maxY</dt><dd className="text-right font-bold">{formatNumber(activeStats.max[1])}</dd>
            </dl>
          ) : null}
          {selectedBase?.category === "landscape" ? <div className="mt-4 rounded-md bg-emerald-50 p-3 text-xs font-semibold text-emerald-700">Expected minY = -0.35m. Buried slab is intentional.</div> : null}
          {mode === "space" && selectedSpace ? <div className="mt-4 rounded-md bg-blue-50 p-3 text-xs text-blue-700">{selectedSpace.composition.length} BaseUnit instances are expanded from composition. Standalone SpaceUnit GLB is not used.</div> : null}
        </aside>
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <ThreeModelCanvas models={models} grid={{ rows: mode === "base" ? 1 : Math.max(2, selectedSpace?.footprint.h ?? 2), cols: mode === "base" ? 1 : Math.max(2, selectedSpace?.footprint.w ?? 2), cellSizeM: project.grid.cellSizeM }} className="h-[620px] w-full" showPerformancePanel />
        </section>
      </div>
    </div>
  );
}
