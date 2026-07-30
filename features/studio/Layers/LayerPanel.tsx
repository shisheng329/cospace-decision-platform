"use client";

import type { Project, SimulationLayerType } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

export function LayerPanel({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const toggleLayer = useStudioStore((state) => state.toggleLayer);
  const enabledCount = project.simulationRuleSet.layers.filter((layer) => activeLayers[layer.id]).length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-[11px] text-slate-500">
        <span className="font-semibold">
          {locale === "zh"
            ? `已启用图层 ${enabledCount} 项 / 已生成 ${environmentLayers.length} 项`
            : `${enabledCount} enabled / ${environmentLayers.length} generated`}
        </span>
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">platform_v2</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {project.simulationRuleSet.layers.map((layer) => {
          const result = environmentLayers.find((item) => item.layerId === layer.id);
          return (
            <label key={layer.id} className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-2 py-2 text-xs hover:bg-blue-50">
              <input className="mt-0.5" type="checkbox" checked={Boolean(activeLayers[layer.id])} onChange={() => toggleLayer(layer.id as SimulationLayerType)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 font-bold text-slate-700">
                  <span>{t(layer.name)}</span>
                  {result?.estimated ? <span className="text-[9px] font-semibold text-amber-700">{locale === "zh" ? "简化评估" : "Estimated"}</span> : null}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{t(layer.description)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}