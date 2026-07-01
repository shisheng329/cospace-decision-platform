"use client";

import type { Project, SimulationLayerType } from "@/domain/types";
import { useStudioStore } from "../studio-store";

export function LayerPanel({ project }: { project: Project }) {
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const toggleLayer = useStudioStore((state) => state.toggleLayer);
  const simulationResult = useStudioStore((state) => state.simulationResult);
  return (
    <div className="absolute bottom-4 left-4 w-72 rounded-lg border border-slate-200 bg-white/95 p-3 shadow-panel">
      <div className="mb-1 text-xs font-bold uppercase tracking-widest text-slate-400">图层开关</div>
      <p className="mb-2 text-[11px] leading-4 text-slate-500">当前为 mock 图层分数，不代表真实仿真结果。</p>
      <div className="space-y-2">
        {project.simulationRuleSet.layers.map((layer) => {
          const result = simulationResult?.layers.find((item) => item.layerId === layer.id);
          return (
            <label key={layer.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-2 py-1.5 text-xs">
              <span className="min-w-0">
                <input className="mr-2" type="checkbox" checked={Boolean(activeLayers[layer.id])} onChange={() => toggleLayer(layer.id as SimulationLayerType)} />
                {layer.name.zh}
              </span>
              <span className="shrink-0 font-bold text-slate-500">{result ? `mock ${result.score}分` : "未生成"}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
