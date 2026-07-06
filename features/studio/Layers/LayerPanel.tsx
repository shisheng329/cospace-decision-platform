"use client";

import type { Project, SimulationLayerType } from "@/domain/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "../studio-store";

export function LayerPanel({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const activeLayers = useStudioStore((state) => state.activeLayers);
  const toggleLayer = useStudioStore((state) => state.toggleLayer);
  const enabledCount = project.simulationRuleSet.layers.filter((layer) => activeLayers[layer.id]).length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-[11px] text-slate-500">
        <span className="font-semibold">
          {locale === "zh" ? `已启用图层 ${enabledCount} 项 / 可用 mock 图层 ${project.simulationRuleSet.layers.length} 项` : `${enabledCount} enabled / ${project.simulationRuleSet.layers.length} mock layers`}
        </span>
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">mock</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {project.simulationRuleSet.layers.map((layer) => (
          <label key={layer.id} className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-2 py-2 text-xs hover:bg-blue-50">
            <input className="mt-0.5" type="checkbox" checked={Boolean(activeLayers[layer.id])} onChange={() => toggleLayer(layer.id as SimulationLayerType)} />
            <span className="min-w-0">
              <span className="block font-bold text-slate-700">{t(layer.name)}</span>
              <span className="mt-0.5 block truncate text-[11px] text-slate-500">{t(layer.description)}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
