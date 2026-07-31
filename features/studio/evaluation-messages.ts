export type EvaluationMessageLocale = "zh" | "en";

type EvaluationMessage = { zh: string; en: string };

const evaluationMessages: Record<string, EvaluationMessage> = {
  NO_OUTDOOR_ANALYSIS_CELLS: {
    zh: "当前布局没有可用于环境分析的室外网格。",
    en: "No outdoor cells are available for environmental evaluation."
  },
  VISIBILITY_FALLBACK_OUTDOOR_CELLS: {
    zh: "未找到明确视点，已使用全部室外网格进行确定性简化评估。",
    en: "No explicit viewpoints were found; all outdoor cells were used for a deterministic estimate."
  },
  SUNLIGHT_SIMPLIFIED_ESTIMATE: {
    zh: "日照为简化评估，不是 Ladybug 仿真结果。",
    en: "Sunlight is a simplified estimate, not a Ladybug simulation."
  },
  WIND_SIMPLIFIED_ESTIMATE: {
    zh: "通风为简化评估，不是 CFD 仿真结果。",
    en: "Wind is a simplified estimate, not a CFD result."
  },
  INVALID_SITE_BOUNDARY: {
    zh: "场地边界配置无效，无法建立评价网格。",
    en: "The site boundary is invalid, so the evaluation grid could not be built."
  },
  LAYER_DATA_UNAVAILABLE: {
    zh: "当前布局暂无有效图层数据。",
    en: "No valid layer data is available for this layout."
  },
  EVALUATION_FAILED: {
    zh: "评价计算失败，请检查当前布局后重试。",
    en: "Evaluation failed. Check the current layout and try again."
  },
  "No outdoor analysis cells are available.": {
    zh: "当前布局没有可用于环境分析的室外网格。",
    en: "No outdoor cells are available for environmental evaluation."
  },
  "No public or path viewpoints are available.": {
    zh: "当前布局没有可用的公共空间或路径视点。",
    en: "No public-space or path viewpoints are available."
  },
  "Simplified sunlight estimate; not a Ladybug simulation.": {
    zh: "日照为简化评估，不是 Ladybug 仿真结果。",
    en: "Sunlight is a simplified estimate, not a Ladybug simulation."
  },
  "Simplified wind estimate; not a CFD result.": {
    zh: "通风为简化评估，不是 CFD 仿真结果。",
    en: "Wind is a simplified estimate, not a CFD result."
  }
};

export function formatEvaluationMessage(message: string | undefined, locale: EvaluationMessageLocale): string {
  if (!message) return evaluationMessages.EVALUATION_FAILED[locale];
  return evaluationMessages[message]?.[locale]
    ?? (locale === "zh" ? evaluationMessages.EVALUATION_FAILED.zh : message);
}
