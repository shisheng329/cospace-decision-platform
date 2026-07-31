"use client";

import type { Project, SimulationLayerType } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { formatEvaluationMessage } from "../evaluation-messages";
import { getAvailableEvaluationLayers, isEvaluationLayerAvailable } from "./layer-availability";
import { useStudioStore } from "../studio-store";

export function LayerPanel({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const toggleLayer = useStudioStore((state) => state.toggleLayer);
  const availableLayers = getAvailableEvaluationLayers(environmentLayers);
  const availableIds = new Set<string>(availableLayers.map((layer) => layer.layerId));
  const enabledCount = project.simulationRuleSet.layers.filter((layer) => activeLayers[layer.id] && availableIds.has(layer.id)).length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-[11px] text-slate-500">
        <span className="font-semibold">
          {locale === "zh"
            ? `已启用图层 ${enabledCount} 项 / 可用 ${availableLayers.length} 项`
            : `${enabledCount} enabled / ${availableLayers.length} available`}
        </span>
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">platform_v2</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {project.simulationRuleSet.layers.map((layer) => {
          const result = environmentLayers.find((item) => item.layerId === layer.id);
          const available = isEvaluationLayerAvailable(result);
          return (
            <label key={layer.id} className={`flex items-start gap-2 rounded-lg px-2 py-2 text-xs ${available ? "cursor-pointer bg-slate-50 hover:bg-blue-50" : "cursor-not-allowed bg-slate-50/60 opacity-70"}`}>
              <input className="mt-0.5" type="checkbox" disabled={!available} checked={available && Boolean(activeLayers[layer.id])} onChange={() => toggleLayer(layer.id as SimulationLayerType)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 font-bold text-slate-700">
                  <span>{t(layer.name)}</span>
                  {available && result?.estimated ? <span className="text-[9px] font-semibold text-amber-700">{locale === "zh" ? "简化评估" : "Estimated"}</span> : null}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{t(layer.description)}</span>
                {!available ? <span className="mt-1 block text-[10px] text-slate-400">{formatEvaluationMessage(result?.warnings[0] ?? "LAYER_DATA_UNAVAILABLE", locale)}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}