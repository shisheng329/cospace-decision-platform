import { describe, expect, it } from "vitest";
import { formatEvaluationMessage } from "@/features/studio/evaluation-messages";

describe("evaluation message localization", () => {
  it("localizes stable environment warning codes", () => {
    expect(formatEvaluationMessage("NO_OUTDOOR_ANALYSIS_CELLS", "zh")).toContain("室外网格");
    expect(formatEvaluationMessage("NO_OUTDOOR_ANALYSIS_CELLS", "en")).toContain("outdoor cells");
    expect(formatEvaluationMessage("VISIBILITY_FALLBACK_OUTDOOR_CELLS", "zh")).toContain("场地内的可用网格");
  });

  it("does not expose unknown engine messages in Chinese", () => {
    expect(formatEvaluationMessage("internal engine failure", "zh")).toBe("评价计算失败，请检查当前布局后重试。");
    expect(formatEvaluationMessage("internal engine failure", "en")).toBe("internal engine failure");
  });

  it("keeps legacy saved warnings localized", () => {
    const legacy = "Simplified sunlight estimate; not a Ladybug simulation.";
    expect(formatEvaluationMessage(legacy, "zh")).toContain("简化评估");
  });
});
