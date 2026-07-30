import { describe, expect, it } from "vitest";
import type { EvaluationLayerResult } from "@/domain/types";
import { getAvailableEvaluationLayers, isEvaluationLayerAvailable } from "@/features/studio/Layers/layer-availability";

const baseLayer: EvaluationLayerResult = {
  layerId: "green-ratio",
  formulaId: "green_ratio_v2",
  formulaVersion: "platform_v2",
  status: "complete",
  min: 0,
  max: 1,
  unit: "ratio",
  legend: { zh: "green", en: "green" },
  cells: [{ row: 0, col: 0, value: 0.5 }],
  warnings: []
};

describe("evaluation layer availability", () => {
  it("accepts complete and estimated layers with finite cells", () => {
    expect(isEvaluationLayerAvailable(baseLayer)).toBe(true);
    expect(isEvaluationLayerAvailable({ ...baseLayer, status: "estimated", estimated: true })).toBe(true);
  });

  it("rejects incomplete, empty, and non-finite layers", () => {
    expect(isEvaluationLayerAvailable({ ...baseLayer, status: "incomplete" })).toBe(false);
    expect(isEvaluationLayerAvailable({ ...baseLayer, cells: [] })).toBe(false);
    expect(isEvaluationLayerAvailable({ ...baseLayer, cells: [{ row: 0, col: 0, value: Number.NaN }] })).toBe(false);
  });

  it("returns only valid generated layers", () => {
    const available = getAvailableEvaluationLayers([
      baseLayer,
      { ...baseLayer, layerId: "sunlight", formulaId: "sunlight_v2", status: "incomplete", cells: [] },
      { ...baseLayer, layerId: "wind", formulaId: "wind_v2", status: "estimated", estimated: true }
    ]);
    expect(available.map((layer) => layer.layerId)).toEqual(["green-ratio", "wind"]);
  });
});
