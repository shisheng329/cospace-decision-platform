import type { SpatialAnalysisParameters } from "./types";

export function defaultSpatialAnalysisParameters(): SpatialAnalysisParameters {
  return {
    sunlight: { azimuthDeg: 135, elevationDeg: 42 },
    wind: { directionDeg: 315, referenceSpeed: 4 },
    visibility: { defaultEyeHeightM: 1.6 }
  };
}
