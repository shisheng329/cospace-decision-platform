import type { AssistantLocale, DecisionSemanticMetricItem } from "@/domain/decision-assistant";
import type { DecisionMetricCatalogEntry } from "@/domain/decision";
import type { Project } from "@/domain/types";

export const METRIC_EXPLANATION_CATALOG_VERSION = "metric-explanation-v2" as const;
export const DECISION_SEMANTIC_CONTEXT_VERSION = "decision-semantic-context-v3" as const;

function localized(value: { zh: string; en: string }, locale: AssistantLocale) {
  return locale === "zh" ? value.zh : value.en;
}

function genericPrecision(locale: AssistantLocale) {
  return locale === "zh"
    ? "用于方案间比较的确定性平台估计，不替代专业工程仿真或规范审查。"
    : "A deterministic platform estimate for comparing alternatives; it does not replace professional simulation or code review.";
}

export type MetricExplanationCatalogEntry = Omit<DecisionSemanticMetricItem, "aliases" | "valueBasis" | "objectiveKind" | "planningSupport"> & {
  metricId: string;
  label: string;
};

/**
 * Composite definitions for metrics the scoring rules do not describe as
 * indicators: the overall score, each dimension, and the geometry openness
 * metric. They describe the actual rule structure instead of the old "no
 * verified definition" fallback.
 */
function syntheticEntries(project: Project, locale: AssistantLocale): MetricExplanationCatalogEntry[] {
  const entries: MetricExplanationCatalogEntry[] = [{
    metricId: "overall",
    label: locale === "zh" ? "综合评分" : "Overall score",
    verifiedDefinition: locale === "zh"
      ? "综合评分是全部评价维度按项目评分规则加权汇总的总分，满分100分。"
      : "The overall score is the weighted sum of all evaluation dimensions per the project scoring rules, out of 100.",
    verifiedCalculationBasis: locale === "zh"
      ? "由下属各维度得分按规则权重加权计算。"
      : "Weighted aggregation of the dimension scores per the rule weights.",
    precisionBoundary: genericPrecision(locale),
    definitionEvidenceId: "ev_definition_overall"
  }];
  for (const dimension of project.scoringRuleSet.dimensions) {
    const indicatorNames = dimension.indicators.map((indicator) => localized(indicator.name, locale)).join("、");
    entries.push({
      metricId: dimension.id,
      label: localized(dimension.name, locale),
      verifiedDefinition: locale === "zh"
        ? `${localized(dimension.name, locale)}由 ${indicatorNames} 等指标加权汇总，满分100分。`
        : `${localized(dimension.name, locale)} aggregates the ${indicatorNames} indicators by rule weight, out of 100.`,
      verifiedCalculationBasis: locale === "zh"
        ? "由下属指标得分按规则权重加权计算。"
        : "Weighted aggregation of the subordinate indicator scores.",
      precisionBoundary: genericPrecision(locale),
      definitionEvidenceId: `ev_definition_${dimension.id}`
    });
  }
  entries.push({
    metricId: "target-open-cell-ratio",
    label: locale === "zh" ? "目标区域开敞度" : "Target-area openness",
    verifiedDefinition: locale === "zh"
      ? "目标区域开敞度是目标区域内未被占用的网格比例（0–1），数值越高表示该区域越开敞。"
      : "Target-area openness is the share of unoccupied cells inside the target region (0-1); higher means more open.",
    verifiedCalculationBasis: locale === "zh"
      ? "按目标区域空置网格数除以区域总网格数计算。"
      : "Unoccupied cells in the target region divided by the region's total cells.",
    precisionBoundary: genericPrecision(locale),
    definitionEvidenceId: "ev_definition_target-open-cell-ratio"
  });
  return entries;
}

export function buildMetricExplanationCatalog(project: Project, locale: AssistantLocale): MetricExplanationCatalogEntry[] {
  const indicators = project.scoringRuleSet.dimensions.flatMap((dimension) => dimension.indicators.map((indicator) => {
    const layer = project.simulationRuleSet.layers.find((item) => item.formulaId === indicator.formulaId || item.id === indicator.id || (indicator.id === "visual-permeability" && item.id === "visibility"));
    const boundary = layer?.description
      ? `${localized(layer.description, locale)} ${genericPrecision(locale)}`
      : genericPrecision(locale);
    return {
      metricId: indicator.id,
      label: localized(indicator.name, locale),
      verifiedDefinition: localized(indicator.description, locale),
      verifiedCalculationBasis: indicator.implementationNote?.trim() || localized(indicator.helpText, locale),
      formulaId: indicator.formulaId,
      formulaVersion: indicator.formulaVersion ?? project.scoringRuleSet.formulaVersion,
      precisionBoundary: boundary,
      definitionEvidenceId: `ev_definition_${indicator.id}`
    };
  }));
  return [...indicators, ...syntheticEntries(project, locale)].sort((left, right) => left.metricId.localeCompare(right.metricId));
}

export function staticMetricExplanationCatalog(project: Project) {
  return buildMetricExplanationCatalog(project, "zh").map((entry) => ({
    metricId: entry.metricId,
    verifiedDefinition: entry.verifiedDefinition,
    verifiedCalculationBasis: entry.verifiedCalculationBasis,
    formulaId: entry.formulaId,
    formulaVersion: entry.formulaVersion,
    precisionBoundary: entry.precisionBoundary,
    definitionEvidenceId: entry.definitionEvidenceId
  }));
}

export function mergeVerifiedMetricExplanation(input: {
  project: Project;
  locale: AssistantLocale;
  metric: DecisionMetricCatalogEntry;
}): DecisionSemanticMetricItem {
  const verified = buildMetricExplanationCatalog(input.project, input.locale).find((entry) => entry.metricId === input.metric.metricId);
  const label = localized(input.metric.businessName, input.locale);
  return {
    metricId: input.metric.metricId,
    label,
    aliases: [...input.metric.aliases],
    valueBasis: input.metric.valueBasis,
    objectiveKind: input.metric.objectiveKind,
    planningSupport: input.metric.planningSupport,
    verifiedDefinition: verified?.verifiedDefinition ?? (input.locale === "zh" ? "该项目当前只提供显示值，尚无已验证的详细定义。" : "The project provides a displayed value but no verified detailed definition."),
    verifiedCalculationBasis: verified?.verifiedCalculationBasis ?? (input.locale === "zh" ? "现有上下文不足以解释全部计算机制。" : "The current context is insufficient to explain the full calculation mechanism."),
    formulaId: verified?.formulaId,
    formulaVersion: verified?.formulaVersion,
    precisionBoundary: verified?.precisionBoundary ?? genericPrecision(input.locale),
    definitionEvidenceId: verified?.definitionEvidenceId ?? `ev_definition_${input.metric.metricId}`
  };
}
