import type { EvaluationLayerResult } from "@/domain/types";

export function isEvaluationLayerAvailable(
  layer: EvaluationLayerResult | undefined
): layer is EvaluationLayerResult {
  if (!layer || (layer.status !== "complete" && layer.status !== "estimated")) return false;
  if (layer.cells.length === 0) return false;
  return layer.cells.every((cell) => Number.isFinite(cell.value));
}

export function getAvailableEvaluationLayers(
  layers: EvaluationLayerResult[]
): EvaluationLayerResult[] {
  return layers.filter(isEvaluationLayerAvailable);
}
