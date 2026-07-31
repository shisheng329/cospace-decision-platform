import type { EvaluationLayerResult } from "@/domain/types";

export function isEvaluationLayerAvailable(layer: EvaluationLayerResult | undefined): boolean {
  if (!layer || (layer.status !== "complete" && layer.status !== "estimated")) return false;
  if (layer.kind === "scalar-grid") {
    return layer.cells.length > 0 && layer.cells.every((cell) => Number.isFinite(cell.value));
  }
  if (layer.kind === "vector-grid") {
    return layer.cells.length > 0 && layer.cells.every((cell) =>
      Number.isFinite(cell.magnitude) && Number.isFinite(cell.directionDeg)
    );
  }
  return layer.rays.length > 0 && layer.rays.every((ray) =>
    Number.isFinite(ray.headingDeg) && Number.isFinite(ray.visibleDistanceM)
  );
}

export function getAvailableEvaluationLayers(layers: EvaluationLayerResult[]): EvaluationLayerResult[] {
  return layers.filter(isEvaluationLayerAvailable);
}
