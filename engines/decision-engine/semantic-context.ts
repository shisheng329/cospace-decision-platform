import type {
  AssistantLocale,
  DecisionCapabilityCatalogItem,
  DecisionEvidenceCatalogItem,
  DecisionAssistantSemanticContext
} from "@/domain/decision-assistant";
import type { DecisionContext } from "@/domain/decision";
import type { Project } from "@/domain/types";
import { buildSpatialDirectionReference } from "./spatial-direction";
import { mergeVerifiedMetricExplanation } from "./metric-explanation-catalog";

const analysisLabels: Record<string, { zh: string; en: string }> = {
  "green-ratio": { zh: "绿化率", en: "Green ratio" },
  sunlight: { zh: "日照", en: "Sunlight" },
  wind: { zh: "相对风强", en: "Relative wind strength" },
  visibility: { zh: "视觉通透性", en: "Visual permeability" }
};

function localized(value: { zh: string; en: string }, locale: AssistantLocale) {
  return locale === "zh" ? value.zh : value.en;
}

/** Central unit localization so layer/legend units never leak English into replies. */
function localizeUnit(unit: string, locale: AssistantLocale) {
  const normalized = unit.trim().toLocaleLowerCase();
  if (locale !== "zh") return unit;
  if (normalized === "relative" || normalized === "relative strength") return "相对强度";
  if (normalized === "ratio" || normalized === "visibility_ratio") return "比例";
  if (normalized === "h" || normalized === "hours" || normalized === "hour") return "小时";
  if (normalized === "score") return "分";
  return unit;
}

export function buildDecisionCapabilityCatalog(locale: AssistantLocale): DecisionCapabilityCatalogItem[] {
  const chinese = locale === "zh";
  return [
    { capabilityId: "analyze-current-layout", label: chinese ? "分析当前方案" : "Analyze the current layout", description: chinese ? "解释评分、指标和空间分析表现。" : "Explain scores, indicators, and spatial analysis.", supported: true, modes: ["analyze"] },
    { capabilityId: "interpret-natural-goals", label: chinese ? "理解自然语言目标" : "Interpret natural-language goals", description: chinese ? "将模糊的空间感受转换为明确目标和假设。" : "Turn imprecise spatial concerns into goals and assumptions.", supported: true, modes: ["analyze", "optimize"] },
    { capabilityId: "plan-layout-adjustments", label: chinese ? "计算布局调整" : "Plan layout adjustments", description: chinese ? "计算新增、移动、旋转和用户明确要求的删除候选。" : "Plan add, move, rotate, and explicitly requested remove Candidates.", supported: true, modes: ["add", "move", "rotate", "remove", "optimize"] },
    { capabilityId: "protect-placements", label: chinese ? "保护指定对象" : "Protect named placements", description: chinese ? "在多目标调整中保持指定正式代号不变。" : "Keep named formal display codes unchanged during multi-goal planning.", supported: true, modes: ["optimize", "add", "move", "rotate", "remove"] },
    { capabilityId: "generate-building-form", label: chinese ? "生成建筑形态" : "Generate building form", description: chinese ? "不支持修改模块几何或自由生成建筑形态；可改为计算布局调整。" : "Geometry and free-form building generation are unsupported; layout adjustments can be planned instead.", supported: false, modes: [] }
  ];
}

function uniqueById<T>(items: T[], id: (item: T) => string) {
  return [...new Map(items.map((item) => [id(item), item])).values()];
}

export function buildDecisionAssistantSemanticContext(input: {
  project: Project;
  context: DecisionContext;
  locale: AssistantLocale;
  designName?: string;
}): DecisionAssistantSemanticContext {
  const { project, context, locale } = input;
  const references = context.placements.flatMap((placement) => {
    if (!placement.displayCode) return [];
    const unit = project.spaceUnits.find((candidate) => candidate.id === placement.spaceUnitId);
    return unit ? [{ displayCode: placement.displayCode, name: localized(unit.name, locale), category: unit.category }] : [];
  }).sort((left, right) => left.displayCode.localeCompare(right.displayCode));
  const selectedPlacement = context.placements.find((placement) => placement.id === context.selectedPlacementId);
  const selectionReference = selectedPlacement?.displayCode ? references.find((reference) => reference.displayCode === selectedPlacement.displayCode) : undefined;
  const regions = uniqueById([
    ...(context.targetRegions ?? []).map((region) => ({ regionId: region.id, label: localized(region.name, locale), aliases: [...region.aliases] })),
    { regionId: "central", label: locale === "zh" ? "中央区域" : "Central region", aliases: locale === "zh" ? ["中央", "中心", "中间"] : ["central", "center", "middle"] },
    { regionId: "north", label: locale === "zh" ? "北侧" : "North side", aliases: locale === "zh" ? ["北边", "正北"] : ["north"] },
    { regionId: "south", label: locale === "zh" ? "南侧" : "South side", aliases: locale === "zh" ? ["南边", "正南"] : ["south"] },
    { regionId: "east", label: locale === "zh" ? "东侧" : "East side", aliases: locale === "zh" ? ["东边", "正东"] : ["east"] },
    { regionId: "west", label: locale === "zh" ? "西侧" : "West side", aliases: locale === "zh" ? ["西边", "正西"] : ["west"] },
    { regionId: "northeast", label: locale === "zh" ? "东北侧" : "Northeast side", aliases: locale === "zh" ? ["东北", "右上"] : ["northeast", "top-right"] },
    { regionId: "southeast", label: locale === "zh" ? "东南侧" : "Southeast side", aliases: locale === "zh" ? ["东南", "右下"] : ["southeast", "bottom-right"] },
    { regionId: "southwest", label: locale === "zh" ? "西南侧" : "Southwest side", aliases: locale === "zh" ? ["西南", "左下"] : ["southwest", "bottom-left"] },
    { regionId: "northwest", label: locale === "zh" ? "西北侧" : "Northwest side", aliases: locale === "zh" ? ["西北", "左上"] : ["northwest", "top-left"] },
    ...(selectionReference ? [{ regionId: "selected-neighborhood", label: locale === "zh" ? `${selectionReference.displayCode} 附近` : `Near ${selectionReference.displayCode}`, aliases: locale === "zh" ? ["这里", "附近", "周边"] : ["here", "nearby"] }] : [])
  ], (region) => region.regionId);

  const evidenceCatalog: DecisionEvidenceCatalogItem[] = [];
  const overall = context.evaluation?.overallScore === null || context.evaluation?.overallScore === undefined ? undefined : {
    label: locale === "zh" ? "综合评分" : "Overall score",
    value: context.evaluation.overallScore,
    evidenceId: "ev_score_overall",
    unit: localizeUnit("score", locale)
  };
  if (overall) evidenceCatalog.push({ evidenceId: overall.evidenceId, kind: "score", label: overall.label, value: overall.value, unit: overall.unit });
  const dimensions = (context.evaluation?.dimensions ?? []).flatMap((result) => {
    if (result.score === null) return [];
    const rule = project.scoringRuleSet.dimensions.find((dimension) => dimension.id === result.dimensionId);
    const label = rule ? localized(rule.name, locale) : result.dimensionId;
    const evidenceId = `ev_dimension_${result.dimensionId}`;
    const unit = localizeUnit("score", locale);
    evidenceCatalog.push({ evidenceId, kind: "dimension", label, value: result.score, unit });
    return [{ metricId: result.dimensionId, label, value: result.score, unit, evidenceId }];
  });
  const indicators = (context.evaluation?.dimensions ?? []).flatMap((dimensionResult) => dimensionResult.indicators.flatMap((result) => {
    if (result.score === null) return [];
    const dimension = project.scoringRuleSet.dimensions.find((candidate) => candidate.id === dimensionResult.dimensionId);
    const rule = dimension?.indicators.find((indicator) => indicator.id === result.indicatorId);
    const label = rule ? localized(rule.name, locale) : result.indicatorId;
    const evidenceId = `ev_indicator_${result.indicatorId}`;
    const unit = localizeUnit("score", locale);
    evidenceCatalog.push({ evidenceId, kind: "indicator", label, value: result.score, unit });
    return [{ metricId: result.indicatorId, label, value: result.score, unit, evidenceId }];
  }));
  const analysis = context.analysisResults.map((result) => {
    // The visibility layer shares the "visual-permeability" indicator's
    // business meaning; exposing the layerId as a metricId would feed the
    // provider an id that is not a valid goal metric.
    const metricId = result.layerId === "visibility" ? "visual-permeability" : result.layerId;
    const label = localized(analysisLabels[result.layerId] ?? { zh: result.layerId, en: result.layerId }, locale);
    const value = result.aggregate?.value ?? null;
    const unit = localizeUnit(result.aggregate?.unit ?? (typeof result.summary.unit === "string" ? result.summary.unit : ""), locale);
    const evidenceId = `ev_analysis_${result.layerId}`;
    evidenceCatalog.push({ evidenceId, kind: "analysis", label, value, unit, status: result.status });
    return { metricId, label, value, unit, status: result.status, evidenceId };
  });
  if (selectionReference) evidenceCatalog.push({ evidenceId: `ev_selected_${selectionReference.displayCode}`, kind: "selection", label: locale === "zh" ? "当前选中对象" : "Current selection", value: selectionReference.displayCode });
  evidenceCatalog.push({ evidenceId: "ev_constraint_max_units", kind: "constraint", label: locale === "zh" ? "最大放置数量" : "Maximum placed units", value: context.constraints.maxPlacedUnits, unit: locale === "zh" ? "个" : "units" });
  const verifiedMetricCatalog = context.metricCatalog.map((metric) => mergeVerifiedMetricExplanation({ project, locale, metric }));
  verifiedMetricCatalog.forEach((metric) => evidenceCatalog.push({
    evidenceId: metric.definitionEvidenceId,
    kind: "definition",
    label: `${metric.label} · ${locale === "zh" ? "已验证定义" : "verified definition"}`,
    value: metric.verifiedDefinition
  }));

  return {
    locale,
    projectName: localized(project.name, locale),
    designName: input.designName,
    // Protection is a reference constraint, not a request to add placements. Its
    // schema bound therefore follows the whole canvas rather than the project's
    // separate add-operation limit. Membership validation below still ensures
    // every protected code refers to a placement that actually exists.
    placementCapacity: context.constraints.allowedCellCount > 0
      ? context.constraints.allowedCellCount
      : context.grid.rows * context.grid.cols,
    selection: selectionReference,
    references,
    regions,
    spatialDirectionReference: buildSpatialDirectionReference(context.grid.northAngleDeg),
    evaluation: { overall, dimensions, indicators },
    analysis,
    evidenceCatalog,
    capabilityCatalog: buildDecisionCapabilityCatalog(locale),
    metricCatalog: verifiedMetricCatalog,
    availableSpaceUnits: project.spaceUnits.map((unit) => ({
      projectCode: project.spaceUnitCodeRegistry.codeBySpaceUnitId[unit.id],
      name: localized(unit.name, locale),
      category: unit.category
    })).sort((left, right) => (left.projectCode ?? "").localeCompare(right.projectCode ?? "") || left.name.localeCompare(right.name))
  };
}

export const buildDeepSeekSemanticContext = buildDecisionAssistantSemanticContext;

export function buildCapabilityAnswer(context: DecisionAssistantSemanticContext) {
  const supported = context.capabilityCatalog.filter((item) => item.supported).map((item) => item.label);
  const unsupported = context.capabilityCatalog.filter((item) => !item.supported).map((item) => item.label);
  const chinese = context.locale === "zh";
  return {
    type: "answer" as const,
    message: chinese
      ? `我可以${supported.join("、")}。所有可执行调整都会先形成候选方案，由你确认后才修改布局。${unsupported.length ? ` 当前不支持：${unsupported.join("、")}。` : ""}`
      : `I can ${supported.join(", ")}. Every executable adjustment becomes a Candidate and changes the layout only after your confirmation.${unsupported.length ? ` Currently unsupported: ${unsupported.join(", ")}.` : ""}`,
    evidenceRefs: [],
    claims: []
  };
}

export function isCapabilityQuestion(message: string) {
  const normalized = message.trim().toLocaleLowerCase();
  return [
    "你能帮我做什么",
    "我可以输入什么",
    "你可以怎么帮我",
    "智能建议可以做什么",
    "智能助手能干什么",
    "我应该怎么跟你说",
    "有哪些调整是你能直接帮我完成的",
    "what can you do",
    "what can i ask",
    "how can you help"
  ].some((phrase) => normalized.includes(phrase));
}

export function buildLocalAssistantExamples(input: {
  locale: AssistantLocale;
  selectedDisplayCode?: string;
  weakestDimensionLabel?: string;
  hasGreenAnalysis: boolean;
}) {
  if (input.locale === "zh") {
    return [
      input.weakestDimensionLabel
        ? `这个方案的${input.weakestDimensionLabel}哪里最需要改善？`
        : "这个方案目前最需要改善的是什么？",
      input.hasGreenAnalysis ? "中央区域有点拥挤，帮我看看怎么优化，同时尽量保留绿化。" : "中央区域有点拥挤，帮我看看怎么优化。",
      input.selectedDisplayCode ? `${input.selectedDisplayCode}现在的位置合适吗？` : "你能帮我做什么？",
      input.selectedDisplayCode ? `把${input.selectedDisplayCode}移到更适合的位置。` : "帮我增加一个适合当前方案的景观单元。"
    ];
  }
  return [
    input.weakestDimensionLabel
      ? `Where does this scheme most need to improve its ${input.weakestDimensionLabel}?`
      : "What most needs improvement in this scheme?",
    input.hasGreenAnalysis ? "The central area feels crowded. Explore improvements while preserving greenery." : "The central area feels crowded. Explore how to improve it.",
    input.selectedDisplayCode ? `Is ${input.selectedDisplayCode} in a suitable location?` : "What can you help me with?",
    input.selectedDisplayCode ? `Move ${input.selectedDisplayCode} to a more suitable location.` : "Add a landscape unit that suits the current scheme."
  ];
}
