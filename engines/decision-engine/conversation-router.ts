import type { AssistantDecisionResponse, AssistantTurnIntent, DecisionAssistantSemanticContext } from "@/domain/decision-assistant";
import { buildCapabilityAnswer, isCapabilityQuestion } from "./semantic-context";

export type LocalCandidateConversationSummary = {
  options: Array<{
    optionId: string;
    title: string;
    recommended: boolean;
    primaryGoalLabels: string[];
    overallScoreDelta: number | null;
    observations?: Array<{ metricId: string; label: string; before: number | null; after: number | null; delta: number | null; unit: string }>;
  }>;
};

export type LocalConversationRoute =
  | { resolved: true; turnIntent: AssistantTurnIntent; response: AssistantDecisionResponse }
  | { resolved: false };

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

function formatNumber(value: number) {
  return Number(value.toFixed(2)).toString();
}

/**
 * Definition-question trigger. Deliberately excludes bare 为什么/为何 so that
 * change and decision questions are not hijacked into metric definitions.
 */
const definitionAsk = /(怎么(算|计算|得出|来的)|如何(计算|算|得出)|计算(逻辑|机制|依据|方式|原理)|什么是|是什么意思|.*的定义|how.*(calculat|comput|defin))/i;

/**
 * Change / trade-off questions about the weighted overall score or which
 * parameter is currently weakest.
 */
const changeAsk = /(为什么|为何|怎么回事).*(总分|综合得分|综合评分|整体.*(得分|评分)|得分.*(降|升|变化|低|高))|哪个(参数|指标|维度).*(低|最差|需要提升|需要改善)/i;

const recentDefinitionAnswers = new Map<string, string>();

function rememberDefinition(metricId: string, message: string) {
  if (recentDefinitionAnswers.size >= 8) {
    const oldest = recentDefinitionAnswers.keys().next().value;
    if (oldest) recentDefinitionAnswers.delete(oldest);
  }
  recentDefinitionAnswers.set(metricId, message);
}

function matchMetric(message: string, context: DecisionAssistantSemanticContext) {
  const source = normalized(message);
  return [...context.metricCatalog]
    .sort((left, right) => Math.max(...right.aliases.map((item) => normalized(item).length), normalized(right.label).length)
      - Math.max(...left.aliases.map((item) => normalized(item).length), normalized(left.label).length))
    .find((item) => [item.label, ...item.aliases].some((alias) => source.includes(normalized(alias))));
}

function visibleEvidenceFor(metricId: string, context: DecisionAssistantSemanticContext) {
  return context.evidenceCatalog.find((item) => item.evidenceId === `ev_indicator_${metricId}`)
    ?? context.evidenceCatalog.find((item) => item.evidenceId === `ev_analysis_${metricId === "visual-permeability" ? "visibility" : metricId}`);
}

function metricExplanationResponse(message: string, context: DecisionAssistantSemanticContext) {
  if (!definitionAsk.test(message)) return undefined;
  const metric = matchMetric(message, context);
  if (!metric) return undefined;
  const visibleEvidence = visibleEvidenceFor(metric.metricId, context);
  const evidenceRefs = [metric.definitionEvidenceId, ...(visibleEvidence ? [visibleEvidence.evidenceId] : [])];
  const claims = evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }));
  const valueText = visibleEvidence?.value === undefined || visibleEvidence.value === null
    ? ""
    : context.locale === "zh"
      ? ` 当前显示值为 ${visibleEvidence.value}${visibleEvidence.unit ? ` ${visibleEvidence.unit}` : ""}。`
      : ` The current displayed value is ${visibleEvidence.value}${visibleEvidence.unit ? ` ${visibleEvidence.unit}` : ""}.`;

  const previous = recentDefinitionAnswers.get(metric.metricId);
  if (previous) {
    return {
      type: "answer" as const,
      message: context.locale === "zh"
        ? `${metric.label} 的定义与上一次说明相同。${valueText || "需要基于最新布局重新核对当前值时，我可以立即更新。"}若你问的是某次操作造成变化的单一原因，系统只能确认重新计算后的 before/after/delta，不能在没有额外证据时断言唯一因果。`
        : `${metric.label}'s definition is unchanged from the previous explanation.${valueText || " Ask me to recompute the current value if you need the latest numbers."} For the cause of a change, the system can confirm only recomputed before/after/delta and cannot claim a single cause.`,
      evidenceRefs,
      claims
    };
  }

  const limitation = context.locale === "zh"
    ? "若你问的是某次操作造成变化的单一原因，当前系统只能确认重新计算后的 before/after/delta，不能在没有额外证据时断言唯一因果。"
    : "For the cause of a change after an operation, the system can confirm only the recomputed before/after/delta and cannot claim a single cause without additional evidence.";
  const messageText = context.locale === "zh"
    ? `${metric.label}：${metric.verifiedDefinition}${valueText}已验证的计算依据是：${metric.verifiedCalculationBasis} 精度边界：${metric.precisionBoundary} ${limitation}`
    : `${metric.label}: ${metric.verifiedDefinition}${valueText} Verified calculation basis: ${metric.verifiedCalculationBasis} Precision boundary: ${metric.precisionBoundary} ${limitation}`;
  rememberDefinition(metric.metricId, messageText);
  return { type: "answer" as const, message: messageText, evidenceRefs, claims };
}

function evaluationChangeResponse(message: string, context: DecisionAssistantSemanticContext) {
  if (!changeAsk.test(message)) return undefined;
  const dimensions = [...context.evaluation.dimensions].sort((left, right) => left.value - right.value);
  if (dimensions.length === 0) return undefined;
  const overall = context.evaluation.overall;
  const weakest = dimensions[0];
  const dimensionText = dimensions
    .map((item) => `${item.label} ${formatNumber(item.value)}${item.unit ? ` ${item.unit}` : ""}`)
    .join("、");
  const evidenceRefs = [...new Set(dimensions.map((item) => item.evidenceId))];
  const claims = evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }));
  const overallText = overall ? `，当前综合得分为 ${formatNumber(overall.value)}${overall.unit ? ` ${overall.unit}` : ""}` : "";
  return {
    type: "answer" as const,
    message: context.locale === "zh"
      ? `综合得分是五个维度的加权组合，单独提高某一个指标并不代表总分一定上升，其他维度可能同时发生变化。当前各维度得分为：${dimensionText}${overallText}。其中相对最低的是${weakest.label}（${formatNumber(weakest.value)}${weakest.unit ? ` ${weakest.unit}` : ""}）。系统只能确认重新计算后的当前值；要解释某次具体调整带来的变化，请说明调整内容，我可以基于前后结果给出 before/after 变化。`
      : `The overall score is a weighted combination of five dimensions, so improving a single indicator does not guarantee a higher total. Current dimensions: ${dimensionText}${overallText}. The lowest is ${weakest.label} (${formatNumber(weakest.value)}${weakest.unit ? ` ${weakest.unit}` : ""}). The system can confirm only recomputed current values; describe a specific adjustment and I can report its before/after change.`,
    evidenceRefs,
    claims
  };
}

function candidateDecisionExplanation(input: {
  message: string;
  semanticContext: DecisionAssistantSemanticContext;
  activeCandidate?: LocalCandidateConversationSummary;
}): LocalConversationRoute | undefined {
  if (!input.activeCandidate) return undefined;
  if (!/(为什么|为何|解释).*(方案|候选|option|推荐|更好)|为什么.*(推荐|更好)/i.test(input.message)) return undefined;
  const requestedLetter = input.message.match(/方案\s*([A-Z])/i)?.[1]?.toLocaleUpperCase();
  const option = requestedLetter
    ? input.activeCandidate.options.find((candidate) => candidate.title.toLocaleUpperCase().includes(` ${requestedLetter}`))
    : input.activeCandidate.options.find((candidate) => candidate.recommended);
  if (!option) return undefined;
  const goalText = option.primaryGoalLabels.length > 0 ? option.primaryGoalLabels.join("、") : "当前主要目标";
  const scoreText = option.overallScoreDelta === null
    ? "综合评分影响将以候选详情中的本地计算为准"
    : `综合评分变化为 ${option.overallScoreDelta >= 0 ? "+" : ""}${Number(option.overallScoreDelta.toFixed(2))} 分`;
  const observations = option.observations ?? [];
  const observationText = observations.length > 0
    ? observations.map((item) => `${item.label}: ${item.before ?? "--"} → ${item.after ?? "--"}${item.delta === null ? "" : `（${item.delta >= 0 ? "+" : ""}${Number(item.delta.toFixed(2))} ${item.unit}）`}`).join("；")
    : "当前没有足够的本地 before/after 数据解释单一变化机制";
  const evidenceRefs = observations.flatMap((item) => {
    const metric = input.semanticContext.metricCatalog.find((candidate) => candidate.metricId === item.metricId);
    const value = visibleEvidenceFor(item.metricId, input.semanticContext);
    return [metric?.definitionEvidenceId, value?.evidenceId].filter((id): id is string => Boolean(id));
  });
  return {
    resolved: true,
    turnIntent: "explanation_question",
    response: {
      type: "answer",
      message: input.semanticContext.locale === "zh"
        ? `${option.title} 的排序来自 CoSpace 本地确定性计算：它优先满足${goalText}，再比较次要目标和安全影响；${scoreText}。重新计算后观察到：${observationText}。这些数值说明相关变化，但在无法隔离单一因素时不代表唯一因果。候选方案仍保持不变，你可以继续查看或采用。`
        : `${option.title} is ranked by CoSpace's deterministic local calculation. Recomputed observations: ${observationText}. These values show associated changes but do not establish a single cause. The Candidate remains unchanged for review.`,
      evidenceRefs: [...new Set(evidenceRefs)],
      claims: [...new Set(evidenceRefs)].map((evidenceId) => ({ evidenceId, claimType: "supports" as const }))
    }
  };
}

export function routeLocalConversationTurn(input: {
  message: string;
  semanticContext: DecisionAssistantSemanticContext;
  activeCandidate?: LocalCandidateConversationSummary;
}): LocalConversationRoute {
  const candidateAnswer = candidateDecisionExplanation(input);
  if (candidateAnswer) return candidateAnswer;
  const changeAnswer = evaluationChangeResponse(input.message, input.semanticContext);
  if (changeAnswer) {
    return { resolved: true, turnIntent: "explanation_question", response: changeAnswer };
  }
  const groundedMetricAnswer = metricExplanationResponse(input.message, input.semanticContext);
  if (groundedMetricAnswer) {
    return { resolved: true, turnIntent: "explanation_question", response: groundedMetricAnswer };
  }
  if (isCapabilityQuestion(input.message)) {
    return { resolved: true, turnIntent: "capability_question", response: buildCapabilityAnswer(input.semanticContext) };
  }
  if (/^(取消|算了|不用了|停止|cancel|stop|never mind)[。.!！]?$/i.test(input.message.trim())) {
    return {
      resolved: true,
      turnIntent: "cancellation",
      response: { type: "answer", message: input.semanticContext.locale === "zh" ? "好的，我不会继续生成新的调整方案。" : "Okay. I will not generate a new adjustment plan.", evidenceRefs: [], claims: [] }
    };
  }
  return { resolved: false };
}
