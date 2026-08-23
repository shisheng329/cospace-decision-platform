import type { AssistantLocale, DecisionSemanticMetricItem } from "@/domain/decision-assistant";
import type { DecisionMetricCatalogEntry } from "@/domain/decision";
import type { Project } from "@/domain/types";

export const METRIC_EXPLANATION_CATALOG_VERSION = "metric-explanation-v1" as const;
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

export function buildMetricExplanationCatalog(project: Project, locale: AssistantLocale): MetricExplanationCatalogEntry[] {
  return project.scoringRuleSet.dimensions.flatMap((dimension) => dimension.indicators.map((indicator) => {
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
  })).sort((left, right) => left.metricId.localeCompare(right.metricId));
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
