import { describe, expect, it } from "vitest";
import type { EvaluationLayerResult, ScalarGridResult, VectorGridResult, VisibilityAnalysisResult } from "@/domain/types";
import { getAvailableEvaluationLayers, isEvaluationLayerAvailable } from "@/features/studio/Layers/layer-availability";

const provenance = { source: "platform_v2" as const, method: "test", precision: { zh: "test", en: "test" }, deterministic: true };
const scalar: ScalarGridResult = {
  kind: "scalar-grid", layerId: "green-ratio", formulaId: "green_ratio_v2", formulaVersion: "platform_v2", status: "complete", provenance,
  min: 0, max: 1, unit: "ratio", legend: { zh: "green", en: "green" }, cells: [{ row: 0, col: 0, value: 0.5 }], warnings: []
};
const vector: VectorGridResult = {
  kind: "vector-grid", layerId: "wind", formulaId: "wind_v2", formulaVersion: "platform_v2", status: "estimated", estimated: true, provenance,
  min: 0, max: 1, unit: "relative", legend: { zh: "wind", en: "wind" }, cells: [{ row: 0, col: 0, magnitude: 0.5, directionDeg: 90, vectorX: 0.5, vectorZ: 0 }], warnings: []
};
const visibility: VisibilityAnalysisResult = {
  kind: "visibility-analysis", layerId: "visibility", analysisId: "visibility_probe_v1", formulaVersion: "platform_v2", status: "estimated", estimated: true,
  provenance: { ...provenance, source: "heuristic" }, min: 0, max: 1, unit: "ratio", legend: { zh: "visibility", en: "visibility" },
  probe: { id: "probe", row: 0, col: 0, eyeHeightM: 1.6, headingDeg: 0, horizontalFovDeg: 90, maxDistanceM: 10 },
  rays: [{ headingDeg: 0, classification: "visible", visibleDistanceM: 10, sampledDistanceM: 10, end: { x: 0, z: 0 } }], cells: [], warnings: []
};

describe("evaluation layer availability", () => {
  it("accepts finite scalar, vector, and visibility products", () => {
    expect(isEvaluationLayerAvailable(scalar)).toBe(true);
    expect(isEvaluationLayerAvailable(vector)).toBe(true);
    expect(isEvaluationLayerAvailable(visibility)).toBe(true);
  });
  it("rejects incomplete, empty, and non-finite products", () => {
    expect(isEvaluationLayerAvailable({ ...scalar, status: "incomplete" })).toBe(false);
    expect(isEvaluationLayerAvailable({ ...scalar, cells: [] })).toBe(false);
    expect(isEvaluationLayerAvailable({ ...vector, cells: [{ ...vector.cells[0], magnitude: Number.NaN }] })).toBe(false);
    expect(isEvaluationLayerAvailable({ ...visibility, rays: [] })).toBe(false);
  });
  it("returns only valid generated layers", () => {
    const layers: EvaluationLayerResult[] = [scalar, { ...scalar, layerId: "sunlight", formulaId: "sunlight_v2", status: "incomplete", cells: [] }, vector, visibility];
    expect(getAvailableEvaluationLayers(layers).map((layer) => layer.layerId)).toEqual(["green-ratio", "wind", "visibility"]);
  });
});
