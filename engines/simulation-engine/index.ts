import type { DesignLayout, Project, SimulationResult, SimulationRuleSet } from "@/domain/types";
import { clampScore } from "@/engines/formula-engine";

export class SimulationEngine {
  run(project: Project, layout: Pick<DesignLayout, "placedUnits">, ruleSet: SimulationRuleSet): SimulationResult {
    const units = layout.placedUnits
      .map((placed) => project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId))
      .filter(Boolean);

    const green = units.reduce((sum, unit) => sum + (unit?.metrics.greenRatio ?? 0), 0);
    const publicSpace = units.reduce((sum, unit) => sum + (unit?.metrics.publicRatio ?? 0), 0);
    const heightLoad = units.reduce((sum, unit) => sum + (unit?.heightM ?? 0), 0);

    return {
      mock: true,
      generatedAt: new Date().toISOString(),
      layers: ruleSet.layers.map((layer) => {
        const scoreByLayer = {
          "green-ratio": 45 + green * 12,
          green: 45 + green * 12,
          public_space: 48 + publicSpace * 10,
          sunlight: 82 - heightLoad * 0.3,
          wind: 76 - heightLoad * 0.24,
          visibility: 58 + Math.min(units.length, 10) * 3,
          circulation: 50 + layout.placedUnits.length * 4
        };
        return {
          layerId: layer.id,
          score: clampScore(scoreByLayer[layer.id]),
          status: "ready" as const
        };
      })
    };
  }
}
