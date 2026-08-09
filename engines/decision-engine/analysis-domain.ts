import type { Project, SimulationLayerType } from "@/domain/types";

function timeMinutes(value: string | undefined) {
  const match = value?.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59 ? hours * 60 + minutes : undefined;
}

export function getStableAnalysisDomain(project: Project, layerId: SimulationLayerType | string): readonly [number, number] {
  if (layerId === "green-ratio" || layerId === "green") return [0, 100];
  if (layerId === "wind" || layerId === "visibility") return [0, 1];
  const configured = project.simulationRuleSet.layers.find((layer) => layer.id === "sunlight")?.valueRange;
  if (configured && configured.length >= 2 && Number.isFinite(configured[0]) && Number.isFinite(configured[1]) && configured[1] > configured[0]) return [configured[0], configured[1]];
  const start = timeMinutes(project.site.sunlightStartTime);
  const end = timeMinutes(project.site.sunlightEndTime);
  if (start !== undefined && end !== undefined && end > start) return [0, (end - start) / 60];
  return [0, Math.max(1, project.site.sunlightTargetHours ?? 1)];
}
