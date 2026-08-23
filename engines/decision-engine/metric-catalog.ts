import type {
  DecisionAnalysisSummary,
  DecisionMetricCatalogEntry,
  DecisionMetricObjectiveKind,
  DecisionMetricValueBasis
} from "@/domain/decision";
import type { Project } from "@/domain/types";

type EvaluationSnapshot = {
  overallScore: number | null;
  dimensions: Array<{
    dimensionId: string;
    score: number | null;
    indicators: Array<{
      indicatorId: string;
      score: number | null;
      rawValue: number | null;
      rawUnit: string;
    }>;
  }>;
};

const semanticAliases: Record<string, string[]> = {
  overall: ["综合评分", "综合得分", "总分", "overall score"],
  "functional-rationality": ["功能合理性", "功能合理", "functional rationality"],
  "functional-coverage": ["功能覆盖率", "功能覆盖", "functional coverage"],
  "service-accessibility": ["服务可达性", "可达性", "service accessibility"],
  "spatial-efficiency": ["空间效率", "开敞程度", "空间开敞", "spatial efficiency"],
  "space-utilization": ["空间利用率", "空间利用", "space utilization"],
  "circulation-conflict": ["动线交叉率", "通行冲突", "入口拥堵", "circulation conflict"],
  "social-interaction": ["社会互动性", "社会互动", "social interaction"],
  "public-open-space-ratio": ["公共开放空间比例", "公共空间比例", "公共活动空间", "开放空间比例", "public open space ratio"],
  "activity-capacity": ["社区活动承载力", "活动承载力", "activity capacity"],
  "environment-quality": ["环境品质", "环境质量", "environmental quality"],
  "green-ratio": ["绿化率", "绿化比例", "绿化", "green ratio"],
  sunlight: ["日照条件", "日照", "采光", "sunlight"],
  wind: ["风环境", "通风条件", "通风", "相对风强", "风", "wind environment", "relative wind strength", "ventilation"],
  "visual-permeability": ["视觉通透性", "可见性", "视线", "visibility", "visual permeability"],
  "aesthetic-cultural-fit": ["美学与文化适配性", "美学文化", "aesthetic cultural fit"],
  "architectural-form-richness": ["建筑形式丰富度", "形式丰富度", "form diversity"],
  "campus-symbol-density": ["校园文化符号密度", "文化符号", "culture symbol density"],
  "target-open-cell-ratio": ["区域开敞度", "中央开敞度", "拥挤程度", "开敞", "拥挤", "target open cell ratio"]
};

const sensitivityByMetric: Record<string, DecisionMetricCatalogEntry["operationSensitivity"]> = {
  "functional-coverage": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "service-accessibility": { add: "direct", move: "region-dependent", rotate: "none", remove: "direct" },
  "space-utilization": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "circulation-conflict": { add: "direct", move: "direct", rotate: "region-dependent", remove: "direct" },
  "public-open-space-ratio": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "activity-capacity": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "green-ratio": { add: "direct", move: "region-dependent", rotate: "none", remove: "direct" },
  sunlight: { add: "direct", move: "direct", rotate: "direct", remove: "direct" },
  wind: { add: "direct", move: "direct", rotate: "direct", remove: "direct" },
  "visual-permeability": { add: "direct", move: "direct", rotate: "direct", remove: "direct" },
  "architectural-form-richness": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "campus-symbol-density": { add: "direct", move: "none", rotate: "none", remove: "direct" },
  "target-open-cell-ratio": { add: "region-dependent", move: "region-dependent", rotate: "region-dependent", remove: "region-dependent" }
};

function objectiveFrom(rawDirection: string | undefined, metricId: string): DecisionMetricObjectiveKind {
  if (metricId === "wind") return "score-optimize";
  if (rawDirection === "lower_better") return "minimize";
  if (rawDirection === "target_match" || rawDirection === "distribution_match") return "toward-target";
  if (rawDirection === "higher_better") return "maximize";
  return "score-optimize";
}

function targetFor(project: Project, targetRefs: string[] | undefined) {
  const candidates = (targetRefs ?? []).flatMap((targetRef) => {
    const parameter = project.scoringTargets.parameters.find((item) => item.id === targetRef);
    return parameter && typeof parameter.value === "number" && /target|expected|ideal|threshold/i.test(parameter.id)
      ? [parameter.value]
      : [];
  });
  return candidates[0];
}

function aliases(metricId: string, names: { zh: string; en: string }) {
  return [...new Set([names.zh, names.en, ...(semanticAliases[metricId] ?? [])].map((value) => value.trim()).filter(Boolean))];
}

function metricBasis(rawUnit: string | undefined): DecisionMetricValueBasis {
  return rawUnit ? "raw" : "score";
}

function numericDomain(rawUnit: string | undefined): readonly [number, number] | undefined {
  if (!rawUnit) return [0, 100];
  if (/ratio|similarity|potential|entropy/i.test(rawUnit)) return [0, 1];
  if (/hours/i.test(rawUnit)) return [0, 6];
  return undefined;
}

export function buildDecisionMetricCatalog(input: {
  project: Project;
  evaluation: EvaluationSnapshot;
  analysisResults: DecisionAnalysisSummary[];
}): DecisionMetricCatalogEntry[] {
  const { project, evaluation, analysisResults } = input;
  const entries: DecisionMetricCatalogEntry[] = [{
    metricId: "overall",
    businessName: { zh: "综合评分", en: "Overall score" },
    aliases: semanticAliases.overall,
    metricKind: "overall",
    valueBasis: "score",
    objectiveKind: "maximize",
    unit: "score",
    domain: [0, 100],
    dependencies: project.scoringRuleSet.dimensions.map((dimension) => dimension.id),
    planningSupport: "composite",
    operationSensitivity: {},
    current: { score: evaluation.overallScore }
  }];

  for (const dimensionRule of project.scoringRuleSet.dimensions) {
    const result = evaluation.dimensions.find((item) => item.dimensionId === dimensionRule.id);
    entries.push({
      metricId: dimensionRule.id,
      businessName: { ...dimensionRule.name },
      aliases: aliases(dimensionRule.id, dimensionRule.name),
      metricKind: "dimension",
      valueBasis: "score",
      objectiveKind: "score-optimize",
      unit: "score",
      domain: [0, 100],
      dependencies: dimensionRule.indicators.map((indicator) => indicator.id),
      planningSupport: "composite",
      operationSensitivity: {},
      current: { score: result?.score ?? null }
    });
    for (const indicatorRule of dimensionRule.indicators) {
      const indicator = result?.indicators.find((item) => item.indicatorId === indicatorRule.id);
      entries.push({
        metricId: indicatorRule.id,
        businessName: { ...indicatorRule.name },
        aliases: aliases(indicatorRule.id, indicatorRule.name),
        metricKind: "indicator",
        valueBasis: metricBasis(indicatorRule.rawUnit),
        objectiveKind: objectiveFrom(indicatorRule.rawDirection, indicatorRule.id),
        unit: indicator?.rawUnit || indicatorRule.rawUnit || "score",
        domain: numericDomain(indicator?.rawUnit || indicatorRule.rawUnit),
        target: targetFor(project, indicatorRule.targetRefs),
        dependencies: [],
        evidenceId: `ev_indicator_${indicatorRule.id}`,
        planningSupport: sensitivityByMetric[indicatorRule.id] ? "actionable" : "analyze-only",
        operationSensitivity: sensitivityByMetric[indicatorRule.id] ?? {},
        current: { score: indicator?.score ?? null, rawValue: indicator?.rawValue ?? null }
      });
    }
  }

  for (const analysis of analysisResults) {
    const indicatorId = analysis.layerId === "visibility" ? "visual-permeability" : analysis.layerId;
    const existing = entries.find((entry) => entry.metricId === indicatorId);
    if (existing) {
      existing.current.analysisValue = analysis.aggregate?.value ?? null;
      continue;
    }
    const layerRule = project.simulationRuleSet.layers.find((layer) => layer.id === analysis.layerId);
    const name = layerRule?.name ?? { zh: analysis.layerId, en: analysis.layerId };
    entries.push({
      metricId: analysis.layerId,
      businessName: { ...name },
      aliases: aliases(analysis.layerId, name),
      metricKind: "analysis",
      valueBasis: "analysis",
      objectiveKind: analysis.layerId === "wind" ? "within-range" : "maximize",
      unit: analysis.aggregate?.unit ?? layerRule?.unit ?? "",
      domain: layerRule?.valueRange ? [layerRule.valueRange[0], layerRule.valueRange[1]] : undefined,
      dependencies: [],
      evidenceId: `ev_analysis_${analysis.layerId}`,
      planningSupport: sensitivityByMetric[indicatorId] ? "actionable" : "analyze-only",
      operationSensitivity: sensitivityByMetric[indicatorId] ?? {},
      current: { analysisValue: analysis.aggregate?.value ?? null }
    });
  }

  entries.push({
    metricId: "target-open-cell-ratio",
    businessName: { zh: "目标区域开敞度", en: "Target-area openness" },
    aliases: semanticAliases["target-open-cell-ratio"],
    metricKind: "geometry",
    valueBasis: "geometry",
    objectiveKind: "maximize",
    unit: "ratio",
    domain: [0, 1],
    dependencies: [],
    planningSupport: "actionable",
    operationSensitivity: sensitivityByMetric["target-open-cell-ratio"],
    current: {}
  });

  return entries.sort((left, right) => left.metricId.localeCompare(right.metricId));
}

function normalizedText(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, "");
}

export function findExplicitMetricAnchors(message: string, catalog: DecisionMetricCatalogEntry[]) {
  const source = normalizedText(message);
  const matches = catalog.flatMap((entry) => {
    const matchedAlias = [...entry.aliases]
      .sort((left, right) => right.length - left.length)
      .find((alias) => {
        const normalizedAlias = normalizedText(alias);
        const position = source.indexOf(normalizedAlias);
        if (normalizedAlias.length < 2 || position < 0) return false;
        const prefix = source.slice(Math.max(0, position - 5), position);
        return !/(不是|并非|而非|not)$/.test(prefix);
      });
    return matchedAlias ? [{ metricId: entry.metricId, alias: matchedAlias }] : [];
  });
  const compositeIds = new Set(catalog.filter((entry) => entry.metricKind === "dimension" || entry.metricKind === "overall").map((entry) => entry.metricId));
  return [...new Map(matches
    .sort((left, right) => right.alias.length - left.alias.length)
    .filter((match, index, all) => !all.some((other, otherIndex) => otherIndex < index && other.alias.includes(match.alias) && other.metricId !== match.metricId && !compositeIds.has(match.metricId)))
    .map((match) => [match.metricId, match])).values()];
}

export function metricCatalogEntry(catalog: DecisionMetricCatalogEntry[], metricId: string) {
  return catalog.find((entry) => entry.metricId === metricId);
}
