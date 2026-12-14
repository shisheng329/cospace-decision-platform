import type { AssistantDecisionResponse, AssistantLocale, AssistantTurnIntent, DecisionAssistantSemanticContext, DecisionEvidenceCatalogItem, DecisionIntent } from "@/domain/decision-assistant";
import { buildCapabilityAnswer, isCapabilityQuestion } from "./semantic-context";

export type LocalCandidateConversationSummary = {
  /**
   * True when the candidate exists but is no longer pending (accepted,
   * completed, or superseded): its stored option values reflect the layout
   * snapshot at generation time, not the current layout.
   */
  stale?: boolean;
  options: Array<{
    optionId: string;
    title: string;
    recommended: boolean;
    primaryGoalLabels: string[];
    overallScoreDelta: number | null;
    observations?: Array<{ metricId: string; label: string; before: number | null; after: number | null; delta: number | null; unit: string }>;
  }>;
};

/**
 * In-memory record of the most recently committed layout transaction,
 * captured when the insight flow computes its before/after analysis. Used by
 * the local change-question route to answer "比移动前提高了多少" precisely.
 */
export type AssistantLayoutChangeRecord = {
  changeId: string;
  transactionId: string;
  transactionLabel: string;
  action?: "move" | "rotate" | "add" | "remove";
  displayCodes?: string[];
  analysisPrompt?: string;
  appliedAt: string;
  sourceRevisionId: string;
  /** Only an unchanged save within the same session can extend this comparison. */
  savedRevisionId?: string;
  /** The last read-only comparison topic, independent of the planning goal. */
  comparisonMetricId?: string;
  sourceContextFingerprint: string;
  overall: { before: number | null; after: number | null; delta: number | null; unit: string };
  metricChanges: Array<{
    metricId: string;
    label: string;
    before: number | null;
    after: number | null;
    delta: number | null;
    unit: string;
  }>;
};

export type LocalConversationRoute =
  | { resolved: true; turnIntent: AssistantTurnIntent; response: AssistantDecisionResponse; comparisonMetricId?: string }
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
const definitionAsk = /(怎么(算|计算|得出|来的)|如何(计算|算|得出)|计算(逻辑|机制|依据|方式|原理)|什么是|是什么|是什么意思|什么意思|.*的定义|how.*(calculat|comput|defin))/i;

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
  // Rank by the length of the alias that actually matched (not the entry's
  // longest alias), so "开敞程度" lands on the entry that owns that exact
  // alias and single-character aliases like "风" cannot hijack "风险".
  let best: { metricId: string; length: number; order: number } | undefined;
  context.metricCatalog.forEach((item, order) => {
    for (const alias of [item.label, ...item.aliases]) {
      const normalizedAlias = normalized(alias);
      if (normalizedAlias.length < 2 || !source.includes(normalizedAlias)) continue;
      if (!best || normalizedAlias.length > best.length || (normalizedAlias.length === best.length && order < best.order)) {
        best = { metricId: item.metricId, length: normalizedAlias.length, order };
      }
    }
  });
  return best ? context.metricCatalog.find((item) => item.metricId === best?.metricId) : undefined;
}

function visibleEvidenceFor(metricId: string, context: DecisionAssistantSemanticContext) {
  // Visual permeability is scored on the official 0-100 indicator scale, so
  // assistant answers must quote the indicator score, never the raw 0-1
  // analysis ratio (which would contradict the scoring dashboard).
  if (metricId === "visual-permeability") {
    const indicator = context.evidenceCatalog.find((item) => item.evidenceId === `ev_indicator_${metricId}` && typeof item.value === "number");
    if (indicator) return indicator;
  }
  // Prefer the analysis evidence with its real unit (e.g. 绿化率 35 %) over
  // the 0-100 indicator score when both exist.
  const analysisId = metricId === "visual-permeability" ? "visibility" : metricId;
  const analysis = context.evidenceCatalog.find((item) => item.evidenceId === `ev_analysis_${analysisId}` && typeof item.value === "number");
  if (analysis) return analysis;
  return context.evidenceCatalog.find((item) => item.evidenceId === `ev_indicator_${metricId}`);
}

function metricExplanationResponse(message: string, context: DecisionAssistantSemanticContext, contextFingerprint?: string) {
  if (!definitionAsk.test(message)) return undefined;
  // A definition phrase combined with a change question ("怎么算的，为什么
  // 这次降低了？") is a change question; do not hijack it into a definition.
  if (/(为什么|为何|降低|升高|下降|变化|变了)/i.test(message)) return undefined;
  const metric = matchMetric(message, context);
  if (!metric) return undefined;
  const visibleEvidence = visibleEvidenceFor(metric.metricId, context);
  const evidenceRefs = [metric.definitionEvidenceId, ...(visibleEvidence ? [visibleEvidence.evidenceId] : [])];
  const claims = evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }));
  const valueText = visibleEvidence?.value === undefined || visibleEvidence.value === null
    ? ""
    : context.locale === "zh"
      ? ` 当前显示值为 ${typeof visibleEvidence.value === "number" ? formatNumber(visibleEvidence.value) : String(visibleEvidence.value)}${visibleEvidence.unit ? ` ${visibleEvidence.unit}` : ""}。`
      : ` The current displayed value is ${typeof visibleEvidence.value === "number" ? formatNumber(visibleEvidence.value) : String(visibleEvidence.value)}${visibleEvidence.unit ? ` ${visibleEvidence.unit}` : ""}.`;

  const cacheKey = `${contextFingerprint ?? "shared"}:${metric.metricId}`;
  const previous = recentDefinitionAnswers.get(cacheKey);
  if (previous) {
    return {
      type: "answer" as const,
      message: context.locale === "zh"
        ? `${metric.label} 的定义与上一次说明相同。${valueText || "需要基于最新布局重新核对当前值时，我可以立即更新。"}若你问的是某次操作造成变化的原因，我只能确认调整前/调整后/变化量，不能在没有更多证据时断定唯一原因。`
        : `${metric.label}'s definition is unchanged from the previous explanation.${valueText || " Ask me to recompute the current value if you need the latest numbers."} For the cause of a change, the system can confirm only the recomputed before/after/delta and cannot claim a single cause.`,
      evidenceRefs,
      claims
    };
  }

  const limitation = context.locale === "zh"
    ? "若你问的是某次操作造成变化的原因，当前系统只能确认调整前/调整后/变化量，不能在没有更多证据时断定唯一原因。"
    : "For the cause of a change after an operation, the system can confirm only the recomputed before/after/delta and cannot claim a single cause without additional evidence.";
  const messageText = context.locale === "zh"
    ? `${metric.label}：${metric.verifiedDefinition}${valueText}计算依据：${metric.verifiedCalculationBasis}。适用范围：${metric.precisionBoundary}${limitation}`
    : `${metric.label}: ${metric.verifiedDefinition}${valueText} Verified calculation basis: ${metric.verifiedCalculationBasis} Precision boundary: ${metric.precisionBoundary} ${limitation}`;
  rememberDefinition(cacheKey, messageText);
  return { type: "answer" as const, message: messageText, evidenceRefs, claims };
}

function evaluationChangeResponse(message: string, context: DecisionAssistantSemanticContext) {
  if (!changeAsk.test(message)) return undefined;
  // "哪个指标最低" ranks indicators; "哪个维度/总分" ranks dimensions.
  const asksIndicator = /哪个(参数|指标)/i.test(message);
  const source = asksIndicator ? [...context.evaluation.indicators] : [...context.evaluation.dimensions];
  const itemLabel = asksIndicator ? "指标" : "维度";
  const sorted = source.sort((left, right) => left.value - right.value);
  if (sorted.length === 0) return undefined;
  const overall = context.evaluation.overall;
  const weakest = sorted[0];
  const listText = sorted
    .map((item) => `${item.label} ${formatNumber(item.value)}${item.unit ? ` ${item.unit}` : ""}`)
    .join("、");
  const evidenceRefs = [...new Set(sorted.map((item) => item.evidenceId))];
  const claims = evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }));
  const overallText = overall ? `，当前综合评分为 ${formatNumber(overall.value)}${overall.unit ? ` ${overall.unit}` : ""}` : "";
  return {
    type: "answer" as const,
    message: context.locale === "zh"
      ? `综合评分由各维度按规则权重汇总，单独提高某一个${itemLabel}并不代表总分一定上升。当前各${itemLabel}得分为：${listText}${overallText}。其中相对最低的是${weakest.label}（${formatNumber(weakest.value)}${weakest.unit ? ` ${weakest.unit}` : ""}）。以上是重新计算后的当前值；要解释某次具体调整带来的变化，请说明调整内容，我可以给出调整前后的对比。`
      : `The overall score is a weighted combination of dimensions, so improving a single ${itemLabel} does not guarantee a higher total. Current ${itemLabel}s: ${listText}${overallText}. The lowest is ${weakest.label} (${formatNumber(weakest.value)}${weakest.unit ? ` ${weakest.unit}` : ""}). These are recomputed current values; describe a specific adjustment and I can report its before/after change.`,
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
  const requestedLetter = input.message.match(/方案\s*([A-Za-z])/i)?.[1]?.toLocaleUpperCase();
  const option = requestedLetter
    ? input.activeCandidate.options.find((candidate) => candidate.title.replace(/\s+/g, "").toLocaleUpperCase() === `方案${requestedLetter}`)
      ?? input.activeCandidate.options.find((candidate) => candidate.title.toLocaleUpperCase().includes(` ${requestedLetter}`))
    : input.activeCandidate.options.find((candidate) => candidate.recommended);
  if (!option) return undefined;
  const goalText = option.primaryGoalLabels.length > 0 ? option.primaryGoalLabels.join("、") : "当前主要目标";
  const scoreText = option.overallScoreDelta === null
    ? "综合评分影响将以候选详情中的本地计算为准"
    : `综合评分变化为 ${option.overallScoreDelta >= 0 ? "+" : ""}${Number(option.overallScoreDelta.toFixed(2))} 分`;
  const observations = option.observations ?? [];
  const observationText = observations.length > 0
    ? observations.map((item) => `${item.label}: ${item.before ?? "--"} → ${item.after ?? "--"}${item.delta === null ? "" : `（${item.delta >= 0 ? "+" : ""}${Number(item.delta.toFixed(2))} ${item.unit}）`}`).join("；")
    : "当前没有足够的本地调整前后数据解释变化机制";
  const evidenceRefs = observations.flatMap((item) => {
    const metric = input.semanticContext.metricCatalog.find((candidate) => candidate.metricId === item.metricId);
    const value = visibleEvidenceFor(item.metricId, input.semanticContext);
    return [metric?.definitionEvidenceId, value?.evidenceId].filter((id): id is string => Boolean(id));
  });
  const staleNote = input.activeCandidate.stale
    ? (input.semanticContext.locale === "zh" ? "该方案的数值基于生成时的布局快照，当前布局可能已变化。" : "These values reflect the layout snapshot when the option was generated; the layout may have changed since.")
    : "";
  return {
    resolved: true,
    turnIntent: "explanation_question",
    response: {
      type: "answer",
      message: input.semanticContext.locale === "zh"
        ? `${option.title} 的排序来自本地确定性计算：它优先满足${goalText}，再比较次要目标和安全影响；${scoreText}。重新计算后观察到：${observationText}。这些数值反映相关变化，但无法据此断定唯一原因。${staleNote}`
        : `${option.title} is ranked by CoSpace's deterministic local calculation. Recomputed observations: ${observationText}. These values show associated changes but do not establish a single cause. ${staleNote}`,
      evidenceRefs: [...new Set(evidenceRefs)],
      claims: [...new Set(evidenceRefs)].map((evidenceId) => ({ evidenceId, claimType: "supports" as const }))
    }
  };
}

function localizeOperationLabel(label: string, locale: AssistantLocale) {
  const zh = locale === "zh";
  if (/add/i.test(label)) return zh ? "新增空间单元" : "adding a space unit";
  if (/^move/i.test(label)) return zh ? "移动空间单元" : "moving a space unit";
  if (/rotate/i.test(label)) return zh ? "旋转空间单元" : "rotating a space unit";
  if (/remove/i.test(label)) return zh ? "删除空间单元" : "removing a space unit";
  if (/undo/i.test(label)) return zh ? "撤销" : "undo";
  if (/redo/i.test(label)) return zh ? "重做" : "redo";
  if (/lock/i.test(label)) return zh ? "锁定/解锁空间单元" : "locking/unlocking a space unit";
  return label || (zh ? "最近一次调整" : "the latest adjustment");
}

function describeEdit(change: AssistantLayoutChangeRecord, locale: AssistantLocale) {
  const codes = change.displayCodes ?? [];
  const label = change.action || !codes.length
    ? localizeOperationLabel(change.action ?? change.transactionLabel, locale)
    : locale === "zh" ? "布局调整" : "layout change";
  return [label, codes.slice(0, 3).join("、"), codes.length > 3 ? "…" : ""].filter(Boolean).join(" ");
}

// Only committed, locally verified facts. Chat text cannot create an object or goal.
export function followUpEvidence(
  context: DecisionAssistantSemanticContext, intent?: DecisionIntent, change?: AssistantLayoutChangeRecord
) {
  const zh = context.locale === "zh";
  const evidence: DecisionEvidenceCatalogItem[] = [];
  const goals = intent?.goals.filter(goal => goal.priority === "primary").flatMap(goal => {
    const label = context.metricCatalog.find(metric => metric.metricId === goal.metricId)?.label;
    const region = context.regions.find(item => item.regionId === goal.regionId)?.label;
    if (!label || (goal.regionId && !region)) return [];
    const direction = zh ? { increase: "提高", decrease: "降低", preserve: "保持", assess: "评估" }[goal.direction] : goal.direction;
    return [[direction, region, label].filter(Boolean).join(zh ? "" : " ")];
  });
  if (goals?.length) evidence.push({
    evidenceId: "ev_active_goals", kind: "constraint", label: zh ? "当前主要目标" : "Current primary goals",
    value: goals.join(zh ? "、" : ", ").slice(0, 300)
  });
  if (change?.displayCodes?.length) evidence.push({
    evidenceId: "ev_latest_edit", kind: "analysis", label: zh ? "最近已完成的操作" : "Latest committed edit",
    value: describeEdit(change, context.locale).slice(0, 300)
  });
  return evidence.slice(0, Math.max(0, 100 - context.evidenceCatalog.length));
}

function signedNumber(value: number | null) {
  if (value === null) return "--";
  const number = Number(value.toFixed(2));
  return number === 0 ? "0" : `${number > 0 ? "+" : ""}${number}`;
}

function scoreComparison(change: AssistantLayoutChangeRecord["overall"], zh: boolean) {
  const { before, after, delta } = change;
  const start = before === null ? "--" : formatNumber(before);
  const end = after === null ? "--" : formatNumber(after);
  let values = `${start} → ${end}`;
  let difference: string;
  if (delta === null) difference = zh ? "无法比较" : "comparison unavailable";
  else if (delta === 0) difference = zh ? "没有变化" : "unchanged";
  else if (Math.abs(delta) < 0.01) {
    if (start === end) values = zh ? `约 ${end}` : `about ${end}`;
    difference = zh ? `${delta > 0 ? "上升" : "下降"}不足 0.01 分` : `${delta > 0 ? "up" : "down"} by less than 0.01 pts`;
  } else {
    // Round consistently with the two displayed endpoints, leaving raw scores untouched.
    const diff = before === null || after === null ? delta : Number(end) - Number(start);
    difference = `${signedNumber(diff)} ${zh ? "分" : "pts"}`;
  }
  return zh ? `${values}（${difference}）` : `${values} (${difference})`;
}

function usableChange<T extends { before: number | null; after: number | null }>(change: T): change is T & { before: number; after: number } {
  return change.before !== null && change.after !== null;
}

function currentMetricValue(metricId: string, context: DecisionAssistantSemanticContext) {
  if (metricId === "overall") {
    const overall = context.evaluation.overall;
    return overall ? { value: overall.value, unit: overall.unit ?? "分" } : undefined;
  }
  const metric = context.metricCatalog.find((item) => item.metricId === metricId);
  const evidence = metric ? visibleEvidenceFor(metric.metricId, context) : undefined;
  if (!evidence || typeof evidence.value !== "number") return undefined;
  return { value: evidence.value, unit: evidence.unit ?? "" };
}

/**
 * Quantity-change questions such as "视觉通透性比移动前提高了多少分？" are
 * answered locally from the retained before/after record of the most recent
 * committed layout transaction. Without a record the assistant answers
 * honestly instead of delegating to a model that cannot know the answer.
 */
function layoutChangeResponse(message: string, context: DecisionAssistantSemanticContext, lastLayoutChange?: AssistantLayoutChangeRecord, primaryMetricIds: string[] = []) {
  if (definitionAsk.test(message) || /(为什么|为何|原因)/i.test(message)) return undefined;
  // Candidate-option questions ("方案 A 的…提高了多少") are answered from the
  // option's own observations by candidateChangeResponse.
  if (/方案\s*[A-Za-z]|[A-Za-z]\s*方案|候选/i.test(message)) return undefined;
  const text = normalized(message).replace(/[？?！!。.]$/, "");
  if (/(如果|假如|假设|打算|准备|将要|再转|再移|能否|可以|能提高|会不会|会提高|还会|whatif)/i.test(text)) return undefined;
  const explicit = matchMetric(message, context);
  const asksOverall = /(总分|综合评?分|总体评分|overallscore)/i.test(text);
  const asksQuantity = /(多少|几分|几个点|多大|怎么样|如何)/i.test(text) && /(提高|提升|降低|下降|改善|优化|变化|变了)/i.test(text);
  const hasOperationContext = /(移动|调整|旋转|新增|删除|移除|撤销|恢复|动了|操作|之前|以后|前后)/i.test(text);
  const suggested = lastLayoutChange?.analysisPrompt && text === normalized(lastLayoutChange.analysisPrompt);
  const afterEdit = /(?:旋转|移动|调整|新增|移除|删除|操作)(?:了|完成)?(?:前后|后|之后).*(?:分析|效果|变化|影响|怎么样|如何|改善|好点|变好|提高了吗)/.test(text);
  const implicit = /^(?:那么?)?(?:它|这个指标|这项)?(?:现在|这次|这样|刚才|刚刚|调整后)?(?:有|有没有|是否)?(?:好点了|好些了|改善了?|变好了?|提高了?|提升了?|效果怎么样|什么变化|变化了?|变了|怎么样了?)(?:吗|么|呢)?$/.test(text);
  const shortMetric = (explicit || asksOverall) && /^(?:那|那么)?[^，。！？]{1,24}呢$/.test(text) && !/优化|增加|减少|删除|帮我|再/.test(text);
  const previousMetric = suggested ? undefined : lastLayoutChange?.comparisonMetricId;
  const followUp = Boolean(lastLayoutChange && (suggested || afterEdit || implicit || shortMetric));
  if (!followUp && !(asksQuantity && (hasOperationContext || explicit || asksOverall || previousMetric || (lastLayoutChange && primaryMetricIds.length)))) return undefined;

  // A completed edit is evidence only for its own objects and operation.
  const mentioned = message.toUpperCase().match(/[A-Z]+[1-9]\d*/g) ?? [];
  if (mentioned.some(code => !lastLayoutChange?.displayCodes?.includes(code))) return undefined;
  if (lastLayoutChange?.action) {
    const expected = /旋转/.test(text) ? "rotate" : /移动/.test(text) ? "move" : /新增/.test(text) ? "add" : /移除|删除/.test(text) ? "remove" : undefined;
    if (expected && expected !== lastLayoutChange.action) return undefined;
  }
  if (mentioned.length && (lastLayoutChange?.displayCodes?.length ?? 0) > 1) return undefined;
  const focus = new Set(primaryMetricIds);
  const topic = explicit?.metricId ?? (asksOverall ? "overall" : previousMetric)
    ?? (focus.size === 1 ? primaryMetricIds[0] : undefined);
  const metric = topic === "overall" ? undefined : context.metricCatalog.find(item => item.metricId === topic);

  const chinese = context.locale === "zh";
  const metricLabel = metric?.label;
  if (!lastLayoutChange) {
    const current = metric ? currentMetricValue(metric.metricId, context) : undefined;
    const currentText = metric && current
      ? chinese
        ? `${metricLabel} 当前为 ${Number(current.value.toFixed(2))}${current.unit ? ` ${current.unit}` : ""}。`
        : `${metricLabel} is currently ${Number(current.value.toFixed(2))}${current.unit ? ` ${current.unit}` : ""}. `
      : "";
    const messageText = chinese
      ? `${currentText}我暂时没有保留最近一次调整前的对比快照，无法给出前后差值；从现在起，每次调整后我都会记录前后对比，你完成下一步调整后再问我"提高了多少"即可。`
      : `${currentText}I do not yet have a snapshot from before the latest adjustment, so I cannot report the exact before/after change. From now on I record a comparison after every adjustment — ask me again after your next change.`;
    const evidenceRefs = metric ? [metric.definitionEvidenceId] : [];
    return {
      response: {
        type: "answer" as const, message: messageText, evidenceRefs,
        claims: evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }))
      }
    };
  }

  const label = describeEdit(lastLayoutChange, context.locale);
  const overallText = `${chinese ? "综合评分" : "Overall score"} ${scoreComparison(lastLayoutChange.overall, chinese)}`;
  const changes = lastLayoutChange.metricChanges
    .filter((change) => usableChange(change) && (focus.has(change.metricId) || Math.abs(change.delta ?? 0) > 0))
    .sort((left, right) => Number(focus.has(right.metricId)) - Number(focus.has(left.metricId)) || Math.abs(right.delta ?? 0) - Math.abs(left.delta ?? 0));
  let messageText: string;
  if (metric) {
    const change = lastLayoutChange.metricChanges.find((item) => item.metricId === metric.metricId);
    if (change && usableChange(change)) {
      const comparison = scoreComparison(change, chinese);
      messageText = chinese
        ? `最近一次调整（${label}）后，全场${metricLabel}评分 ${comparison}。${overallText}。`
        : `After the latest adjustment (${label}): ${metricLabel} ${comparison}, ${overallText}.`;
    } else {
      const current = currentMetricValue(metric.metricId, context);
      messageText = chinese
        ? `最近一次调整（${label}）中，${metricLabel} 没有可用变化数据${current ? `；当前为 ${Number(current.value.toFixed(2))}${current.unit ? ` ${current.unit}` : ""}` : ""}。${overallText}。`
        : `${metricLabel} has no usable change data for the latest adjustment (${label})${current ? `; currently ${Number(current.value.toFixed(2))}${current.unit ? ` ${current.unit}` : ""}` : ""}. ${overallText}.`;
    }
  } else if (topic === "overall") {
    messageText = chinese
      ? `最近一次调整（${label}）后，${overallText}。`
      : `After the latest adjustment (${label}), ${overallText}.`;
  } else {
    const top = changes.slice(0, 3).map(change => `${change.label} ${scoreComparison(change, chinese)}`);
    const changeText = top.length > 0 ? (chinese ? `主要指标变化：${top.join("、")}。` : `Main metric changes: ${top.join(", ")}.`) : "";
    messageText = chinese
      ? `最近一次调整（${label}）后：${overallText}。${changeText}`
      : `After the latest adjustment (${label}): ${overallText}. ${changeText}`;
  }
  const evidenceRefs = metric ? [metric.definitionEvidenceId] : [];
  return {
    comparisonMetricId: metric?.metricId ?? (topic === "overall" ? "overall" : undefined),
    response: {
      type: "answer" as const, message: messageText, evidenceRefs,
      claims: evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }))
    }
  };
}

/**
 * Quantity-change questions about a candidate option ("方案 B 的视觉通透性
 * 提高了多少") are answered from the option's own goal-satisfaction data.
 */
function candidateChangeResponse(input: {
  message: string;
  semanticContext: DecisionAssistantSemanticContext;
  activeCandidate?: LocalCandidateConversationSummary;
}): LocalConversationRoute | undefined {
  if (!input.activeCandidate) return undefined;
  if (/(为什么|为何|解释)/i.test(input.message)) return undefined;
  if (!/(提高|提升|降低|下降|改善|变化).*(多少|几分|几个点|怎么样)/i.test(input.message)) return undefined;
  const letterMatch = input.message.match(/方案\s*([A-Za-z])/i);
  const requestedLetter = letterMatch?.[1]?.toLocaleUpperCase();
  const option = requestedLetter
    ? input.activeCandidate.options.find((candidate) => candidate.title.replace(/\s+/g, "").toLocaleUpperCase() === `方案${requestedLetter}`)
      ?? input.activeCandidate.options.find((candidate) => candidate.title.toLocaleUpperCase().includes(` ${requestedLetter}`))
    : input.activeCandidate.options.find((candidate) => candidate.recommended);
  if (!option) return undefined;
  const metric = matchMetric(input.message, input.semanticContext);
  const observations = option.observations ?? [];
  const relevant = metric ? observations.filter((item) => item.metricId === metric.metricId) : observations.filter((item) => item.before !== null && item.after !== null);
  const chinese = input.semanticContext.locale === "zh";
  const staleNote = input.activeCandidate.stale
    ? (chinese ? "该方案的数值基于生成时的布局快照，当前布局可能已变化。" : "These values reflect the layout snapshot when the option was generated; the layout may have changed since.")
    : "";
  if (relevant.length === 0) {
    const overallText = option.overallScoreDelta === null ? "" : chinese
      ? `该方案的综合评分变化为 ${signedNumber(option.overallScoreDelta)} 分。`
      : `The option's overall score change is ${signedNumber(option.overallScoreDelta)} pts.`;
    return {
      resolved: true,
      turnIntent: "explanation_question",
      response: {
        type: "answer",
        message: chinese
          ? `${option.title} 没有${metric ? `针对${metric.label}的` : "可用的"}指标变化数据。${overallText}数值来自本地确定性重算。`
          : `${option.title} has no usable metric change data${metric ? ` for ${metric.label}` : ""}. ${overallText}These values come from deterministic local recomputation.`,
        evidenceRefs: [],
        claims: []
      }
    };
  }
  const lines = relevant.map((item) => chinese
    ? `${item.label}：${item.before === null ? "--" : Number(item.before.toFixed(2))} → ${item.after === null ? "--" : Number(item.after.toFixed(2))}（${signedNumber(item.delta)} ${item.unit || "分"}）`
    : `${item.label}: ${item.before === null ? "--" : Number(item.before.toFixed(2))} → ${item.after === null ? "--" : Number(item.after.toFixed(2))} (${signedNumber(item.delta)} ${item.unit || "pts"})`);
  const overallText = option.overallScoreDelta === null ? "" : chinese
    ? `；综合评分变化 ${signedNumber(option.overallScoreDelta)} 分`
    : `; overall score change ${signedNumber(option.overallScoreDelta)} pts`;
  const evidenceRefs = relevant.flatMap((item) => {
    const candidate = input.semanticContext.metricCatalog.find((entry) => entry.metricId === item.metricId);
    return candidate ? [candidate.definitionEvidenceId] : [];
  });
  return {
    resolved: true,
    turnIntent: "explanation_question",
    response: {
      type: "answer",
      message: chinese
        ? `${option.title} 的指标变化（本地确定性重算）：${lines.join("；")}${overallText}。${staleNote}`
        : `${option.title} metric changes (deterministic local recomputation): ${lines.join("; ")}${overallText}. ${staleNote}`,
      evidenceRefs,
      claims: evidenceRefs.map((evidenceId) => ({ evidenceId, claimType: "supports" as const }))
    }
  };
}

export function routeLocalConversationTurn(input: {
  message: string;
  semanticContext: DecisionAssistantSemanticContext;
  activeCandidate?: LocalCandidateConversationSummary;
  contextFingerprint?: string;
  lastLayoutChange?: AssistantLayoutChangeRecord;
  primaryMetricIds?: string[];
}): LocalConversationRoute {
  const candidateAnswer = candidateDecisionExplanation(input);
  if (candidateAnswer) return candidateAnswer;
  const changeAnswer = evaluationChangeResponse(input.message, input.semanticContext);
  if (changeAnswer) {
    return { resolved: true, turnIntent: "explanation_question", response: changeAnswer };
  }
  const asksOption = /方案\s*[A-Za-z]|[A-Za-z]\s*方案|候选|推荐|选项|建议|option/i.test(input.message);
  const candidateChangeAnswer = asksOption || (!input.lastLayoutChange && !input.activeCandidate?.stale)
    ? candidateChangeResponse(input) : undefined;
  if (candidateChangeAnswer) return candidateChangeAnswer;
  const layoutChangeAnswer = layoutChangeResponse(input.message, input.semanticContext, input.lastLayoutChange, input.primaryMetricIds);
  if (layoutChangeAnswer) {
    return { resolved: true, turnIntent: "explanation_question", ...layoutChangeAnswer };
  }
  const groundedMetricAnswer = metricExplanationResponse(input.message, input.semanticContext, input.contextFingerprint);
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
