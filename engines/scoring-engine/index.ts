import type { DesignLayout, Project, ScoreResult, ScoringRuleSet, SimulationResult } from "@/domain/types";
import { clampScore, weightedAverage } from "@/engines/formula-engine";

export class ScoringEngine {
  calculate(project: Project, layout: Pick<DesignLayout, "placedUnits">, ruleSet: ScoringRuleSet, simulationResult?: SimulationResult): ScoreResult {
    const placedUnits = layout.placedUnits
      .map((placed) => project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId))
      .filter(Boolean);

    const greenAverage = placedUnits.length
      ? placedUnits.reduce((sum, unit) => sum + (unit?.metrics.greenRatio ?? 0), 0) / placedUnits.length
      : 0;
    const publicAverage = placedUnits.length
      ? placedUnits.reduce((sum, unit) => sum + (unit?.metrics.publicRatio ?? 0), 0) / placedUnits.length
      : 0;
    const diversity = new Set(placedUnits.map((unit) => unit?.category)).size;
    const simulationAverage = simulationResult?.layers.length
      ? simulationResult.layers.reduce((sum, layer) => sum + layer.score, 0) / simulationResult.layers.length / 100
      : 0.55;

    const baseSignals = [greenAverage, publicAverage, Math.min(diversity / 3, 1), simulationAverage, Math.min(placedUnits.length / 12, 1)];

    const dimensions = ruleSet.dimensions.map((dimension, dimensionIndex) => {
      const dimensionSignal = baseSignals[dimensionIndex] ?? 0.5;
      const indicators = dimension.indicators.map((indicator, indicatorIndex) => {
        const adjustment = 1 - indicatorIndex * 0.06;
        return {
          indicatorId: indicator.id,
          score: clampScore(42 + dimensionSignal * 48 * adjustment),
          note: {
            zh: "Mock 得分：真实公式待补充。",
            en: "Mock score: real formula is pending."
          }
        };
      });

      return {
        dimensionId: dimension.id,
        score: clampScore(weightedAverage(indicators.map((indicator, index) => ({ value: indicator.score, weight: dimension.indicators[index]?.weight ?? 1 })))),
        indicators
      };
    });

    return {
      mock: true,
      overallScore: clampScore(weightedAverage(dimensions.map((dimension, index) => ({ value: dimension.score, weight: ruleSet.dimensions[index]?.weight ?? 1 })))),
      dimensions,
      generatedAt: new Date().toISOString()
    };
  }
}
