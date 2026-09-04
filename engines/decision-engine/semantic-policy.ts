import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntent,
  DecisionIntentGoal
} from "@/domain/decision-assistant";

function hasRegion(request: DecisionAssistantRequestEnvelope, regionId: string) {
  return request.semanticContext.regions.some((region) => region.regionId === regionId);
}

const NEGATED_METRIC_PREFIX = /(不是|并非|而非|不要|排除|除外|避免|not)$/;

function hasAffirmativeAlias(message: string, aliases: string[]) {
  const normalized = message.toLocaleLowerCase().replace(/\s+/g, "");
  return aliases.some((alias) => {
    const normalizedAlias = alias.toLocaleLowerCase().replace(/\s+/g, "");
    let fromIndex = 0;
    while (fromIndex < normalized.length) {
      const position = normalized.indexOf(normalizedAlias, fromIndex);
      if (position < 0) return false;
      const prefix = normalized.slice(Math.max(0, position - 8), position);
      if (!NEGATED_METRIC_PREFIX.test(prefix)) return true;
      fromIndex = position + normalizedAlias.length;
    }
    return false;
  });
}

export function explicitAdjustmentRequest(message: string) {
  return /帮我.*(优化|调整)|请.*(优化|调整)|直接.*(优化|调整)|\b(optimize|adjust)\b/i.test(message);
}

function inferredGoal(request: DecisionAssistantRequestEnvelope): DecisionIntentGoal | undefined {
  const normalized = request.message.toLocaleLowerCase().replace(/\s+/g, "");
  const explicit = request.semanticContext.metricCatalog
    .flatMap((metric) => metric.aliases.map((alias) => ({ metric, alias, normalizedAlias: alias.toLocaleLowerCase().replace(/\s+/g, "") })))
    .filter((item) => item.normalizedAlias.length >= 2 && normalized.includes(item.normalizedAlias) && hasAffirmativeAlias(request.message, [item.alias]))
    .sort((left, right) => right.normalizedAlias.length - left.normalizedAlias.length || left.metric.metricId.localeCompare(right.metric.metricId))[0];
  if (explicit) {
    const direction = /降低|减少|减小|decrease|reduce|less/i.test(request.message) ? "decrease" : "increase";
    return { metricId: explicit.metric.metricId, direction, priority: "primary" };
  }
  if (hasAffirmativeAlias(request.message, ["绿色", "植物", "green"])) return { metricId: "green-ratio", direction: "increase", priority: "primary" };
  if (hasAffirmativeAlias(request.message, ["挤", "拥挤", "开敞", "crowded", "open"])) return { metricId: "target-open-cell-ratio", direction: "increase", priority: "primary" };
  return undefined;
}

function explicitGoals(request: DecisionAssistantRequestEnvelope, intent: DecisionIntent) {
  const normalized = request.message.toLocaleLowerCase().replace(/\s+/g, "");
  const regionId = intent.regionIds[0];
  const goals: DecisionIntentGoal[] = [];
  if (hasAffirmativeAlias(normalized, ["挤", "拥挤", "开敞", "crowded", "open"])) {
    goals.push({ metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId });
  }
  if (hasAffirmativeAlias(normalized, ["绿化", "绿色", "植物", "green"])) {
    goals.push({ metricId: "green-ratio", direction: "increase", priority: "primary", regionId });
  }
  return goals;
}

function preserveExplicitGoals(response: AssistantDecisionResponse, request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse {
  if (response.type !== "intent") return response;
  const explicit = explicitGoals(request, response.intent);
  if (explicit.length === 0) return response;
  const explicitIds = new Set(explicit.map((goal) => goal.metricId));
  const retained = response.intent.goals.filter((goal) => {
    if (explicitIds.has(goal.metricId)) return false;
    if (goal.metricId === "space-utilization" && explicitIds.has("target-open-cell-ratio")) return false;
    return true;
  });
  return { ...response, intent: { ...response.intent, goals: [...explicit, ...retained] } };
}

function inferSafeRegion(request: DecisionAssistantRequestEnvelope) {
  if (/中间|中央|中心|middle|central|center/i.test(request.message) && hasRegion(request, "central")) {
    return { regionId: "central", description: request.semanticContext.locale === "zh" ? "“中间”按当前场地的中央区域理解。" : "“Middle” means the current site's central region." };
  }
  if (/这里|附近|周边|\bhere\b|nearby/i.test(request.message) && request.semanticContext.selection && hasRegion(request, "selected-neighborhood")) {
    return { regionId: "selected-neighborhood", description: request.semanticContext.locale === "zh" ? `“这里”按当前选中对象 ${request.semanticContext.selection.displayCode} 附近理解。` : `“Here” means the area near the selected object ${request.semanticContext.selection.displayCode}.` };
  }
  return undefined;
}

export function applyMinimalClarificationPolicy(response: AssistantDecisionResponse, request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse {
  const draftIntent = response.type === "intent" ? response.intent : response.type === "clarification" ? response.intentDraft : undefined;
  if (draftIntent) {
    const availableCodes = new Set(request.semanticContext.references.map((reference) => reference.displayCode));
    if (request.semanticContext.selection) availableCodes.add(request.semanticContext.selection.displayCode);
    const unknownCodes = [...new Set([...draftIntent.referencedDisplayCodes, ...draftIntent.protectedDisplayCodes])]
      .filter((code) => !availableCodes.has(code));
    if (unknownCodes.length > 0) {
      return {
        type: "clarification",
        message: request.semanticContext.locale === "zh"
          ? `当前方案中没有正式对象 ${unknownCodes.join("、")}，请确认要引用的对象代号。`
          : `The current design has no formal object ${unknownCodes.join(", ")}. Please confirm the object code.`,
        missingFields: ["displayCode"],
        assumptions: []
      };
    }
  }
  if (response.type !== "clarification") return preserveExplicitGoals(response, request);
  const inferredRegion = inferSafeRegion(request);
  const goal = inferredGoal(request);
  if (!inferredRegion || (!response.intentDraft && !goal)) return response;
  const draft: DecisionIntent = response.intentDraft ?? {
    mode: "optimize",
    goals: goal ? [goal] : [],
    regionIds: [],
    referencedDisplayCodes: [],
    protectedDisplayCodes: [],
    forbiddenOperations: ["remove"],
    preferredOperations: [goal?.metricId === "green-ratio" || goal?.metricId === "public-open-space-ratio" ? "add" : "move"],
    maxOverallScoreDecrease: 3,
    spaceUnitReferences: []
  };
  const goals = draft.goals.length > 0 ? draft.goals.map((item, index) => index === 0 && !item.regionId ? { ...item, regionId: inferredRegion.regionId } : item) : goal ? [{ ...goal, regionId: inferredRegion.regionId }] : [];
  return preserveExplicitGoals({
    type: "intent",
    message: request.semanticContext.locale === "zh"
      ? `我将采用一个安全的当前语境解释：${inferredRegion.description}`
      : `I will use a safe interpretation from the current context: ${inferredRegion.description}`,
    executableRequested: explicitAdjustmentRequest(request.message),
    evidenceRefs: [],
    claims: [],
    assumptions: [...response.assumptions, { description: inferredRegion.description, requiresConfirmation: false }],
    intent: { ...draft, goals, regionIds: draft.regionIds.length > 0 ? draft.regionIds : [inferredRegion.regionId] }
  }, request);
}
