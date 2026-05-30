"use client";

import type { Project, SimulationLayerType } from "@/domain/types";
import { useStudioStore } from "../studio-store";

export function LayerPanel({ project }: { project: Project }) {
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const toggleLayer = useStudioStore((state) => state.toggleLayer);
  const simulationResult = useStudioStore((state) => state.simulationResult);
  return (
    <div className="absolute bottom-4 left-4 w-64 rounded-lg border border-slate-200 bg-white/95 p-3 shadow-panel">
      <div className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-400">图层开关</div>
      <div className="space-y-2">
        {project.simulationRuleSet.layers.map((layer) => {
          const result = simulationResult?.layers.find((item) => item.layerId === layer.id);
          return (
            <label key={layer.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-2 py-1.5 text-xs">
              <span>
                <input className="mr-2" type="checkbox" checked={Boolean(activeLayers[layer.id])} onChange={() => toggleLayer(layer.id as SimulationLayerType)} />
                {layer.name.zh}
              </span>
              <span className="font-bold text-slate-500">{result?.status ?? "idle"} {result ? `${result.score}` : ""}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
