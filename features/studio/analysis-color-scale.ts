import type { Project, SimulationLayerType } from "@/domain/types";

export type AnalysisColorStop = {
  value: number;
  color: string;
  label: string;
};

export type AnalysisColorScale = {
  layerId: SimulationLayerType;
  domain: readonly [number, number];
  stops: readonly AnalysisColorStop[];
  discrete?: boolean;
  normalize: (value: number) => number;
  colorFor: (value: number | string | null | undefined) => string;
};

const gradients = {
  green: ["#f0fdf4", "#86efac", "#16a34a"],
  sunlight: ["#eff6ff", "#fbbf24", "#dc2626"],
  wind: ["#eff6ff", "#93c5fd", "#1d4ed8"]
} as const;

function interpolateHex(left: string, right: string, amount: number) {
  const parse = (hex: string) => hex.slice(1).match(/.{2}/g)?.map((part) => Number.parseInt(part, 16)) ?? [0, 0, 0];
  const a = parse(left);
  const b = parse(right);
  const channel = (index: number) => Math.round(a[index] + (b[index] - a[index]) * amount);
  return "#" + [channel(0), channel(1), channel(2)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function gradientScale(layerId: SimulationLayerType, domain: readonly [number, number], colors: readonly [string, string, string], labels: readonly [string, string, string]): AnalysisColorScale {
  const stops = [0, 0.5, 1].map((position, index) => ({ value: domain[0] + (domain[1] - domain[0]) * position, color: colors[index], label: labels[index] }));
  return {
    layerId,
    domain,
    stops,
    normalize: (value) => domain[1] === domain[0] ? 0.5 : Math.max(0, Math.min(1, (value - domain[0]) / (domain[1] - domain[0]))),
    colorFor: (value) => {
      if (typeof value !== "number" || !Number.isFinite(value)) return "transparent";
      const normalized = domain[1] === domain[0] ? 0.5 : Math.max(0, Math.min(1, (value - domain[0]) / (domain[1] - domain[0])));
      if (normalized <= 0.5) return interpolateHex(colors[0], colors[1], normalized * 2);
      return interpolateHex(colors[1], colors[2], (normalized - 0.5) * 2);
    }
  };
}

function visibilityScale(): AnalysisColorScale {
  const stops = [
    { value: 0, color: "#ef4444", label: "blocked" },
    { value: 0.5, color: "#f59e0b", label: "partial" },
    { value: 1, color: "#10b981", label: "visible" }
  ] as const;
  return {
    layerId: "visibility",
    domain: [0, 1],
    stops,
    discrete: true,
    normalize: (value) => Math.max(0, Math.min(1, value)),
    colorFor: (value) => typeof value === "string" ? stops.find((stop) => stop.label === value)?.color ?? "transparent" : typeof value === "number" ? value >= 0.66 ? stops[2].color : value >= 0.33 ? stops[1].color : stops[0].color : "transparent"
  };
}

export function getAnalysisColorScale(project: Project, layerId: SimulationLayerType): AnalysisColorScale {
  if (layerId === "green-ratio" || layerId === "green") return gradientScale(layerId, [0, 100], gradients.green, ["0%", "50%", "100%"]);
  if (layerId === "wind") return gradientScale(layerId, [0, 1], gradients.wind, ["0", "0.5", "1"]);
  if (layerId === "visibility") return visibilityScale();
  const configured = project.simulationRuleSet.layers.find((layer) => layer.id === "sunlight")?.valueRange;
  const domain: readonly [number, number] = configured && configured.length >= 2 && Number.isFinite(configured[0]) && Number.isFinite(configured[1]) && configured[1] > configured[0] ? [configured[0], configured[1]] : [0, 6];
  return gradientScale(layerId, domain, gradients.sunlight, [String(domain[0]) + " h", String((domain[0] + domain[1]) / 2) + " h", String(domain[1]) + " h"]);
}
