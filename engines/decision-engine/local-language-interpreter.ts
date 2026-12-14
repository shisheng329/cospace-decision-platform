import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntent,
  DecisionIntentGoal,
  DecisionIntentMode
} from "@/domain/decision-assistant";
import type { DecisionLanguageInterpreter } from "./language-interpreter";
import { isNegatedMention } from "./spatial-direction";
import { applyMinimalClarificationPolicy, explicitAdjustmentRequest } from "./semantic-policy";
import { noRemovalAnswer, removalMention } from "./conversation-policy";

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

function includesAny(value: string, candidates: string[]) {
  return candidates.some((candidate) => value.includes(normalized(candidate)));
}

function referencedCodes(message: string) {
  return [...new Set(message.toLocaleUpperCase().match(/\b[A-Z]+[1-9][0-9]*\b/g) ?? [])];
}

/** Match only complete restriction-only turns. Leave mixed instructions to the interpreter. */
export function explicitConstraintTurn(request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse | undefined {
  const clauses = request.message.replace(/\s+/g, "").replace(/[。！!]$/, "").split(/[，,；;]/);
  const zh = request.semanticContext.locale === "zh";
  const protectedCodes = new Set<string>();
  let forbidRemoval = false;
  let bound: number | undefined;
  for (const clause of clauses) {
    const part = clause.replace(/^(?:但是|但|并且|同时|请)/, "");
    if (/^(?:不要|不能|不许|不允许|不可以|不得|禁止|别|不)(?:删除|移除)(?:任何)?(?:空间)?(?:单元)?$/.test(part)) {
      forbidRemoval = true;
      continue;
    }
    const code = (part.match(/^(?:不要动|不要移动|别动|保护|保留|不能动)([a-z]+[1-9]\d*)$/i)
      ?? part.match(/^([a-z]+[1-9]\d*)(?:不能动|不要动|别动|不许动)$/i))?.[1].toUpperCase();
    if (code) {
      protectedCodes.add(code);
      continue;
    }
    const score = part.match(/^(?:综合评分|综合分|总分)?(?:最多(?:降|下降|降低)|(?:降幅|下降)不超过)(\d+(?:\.\d+)?|[零一二两三四五六七八九十])分$/)?.[1];
    if (!score || bound !== undefined) return undefined;
    bound = /^\d/.test(score) ? Number(score) : "零一二三四五六七八九十".indexOf(score.replace("两", "二"));
    if (bound > 100) return undefined;
  }
  const protectedDisplayCodes = [...protectedCodes];
  const unknown = protectedDisplayCodes.find(code => request.semanticContext.selection?.displayCode !== code
    && !request.semanticContext.references.some(item => item.displayCode === code));
  if (unknown) return {
    type: "clarification", missingFields: ["displayCode"], assumptions: [],
    message: zh ? `找不到单元 ${unknown}，请核对代号。本轮限制尚未添加。` : `Unknown unit ${unknown}. Check its code. No restrictions were added.`
  };
  const restrictions = [
    forbidRemoval && (zh ? "不删除单元" : "no removals"),
    bound !== undefined && (zh ? `综合评分最多下降 ${bound} 分` : `overall score drop at most ${bound} points`),
    protectedCodes.size > 0 && (zh ? `保护 ${protectedDisplayCodes.join("、")}` : `protect ${protectedDisplayCodes.join(", ")}`)
  ].filter(Boolean);
  return {
    type: "intent", executableRequested: false, assumptions: [], evidenceRefs: [], claims: [],
    message: zh ? `已记下限制，${restrictions.join("，")}。输入“继续”可按当前目标和限制生成建议。`
      : `Restrictions updated. ${restrictions.join(", ")}. Type “continue” to plan with the current goal and restrictions.`,
    intent: {
      mode: "optimize", goals: [], regionIds: [], referencedDisplayCodes: [], protectedDisplayCodes,
      forbiddenOperations: forbidRemoval ? ["remove"] : [], preferredOperations: [], spaceUnitReferences: [],
      ...(bound === undefined ? {} : { maxOverallScoreDecrease: bound })
    }
  };
}

function requestedMode(message: string, removal: ReturnType<typeof removalMention>): DecisionIntentMode | undefined {
  const value = normalized(message);
  if (removal === "requested") return "remove";
  if (includesAny(value, ["旋转", "rotate"])) return "rotate";
  if (includesAny(value, ["移动", "挪", "move"])) return "move";
  if (includesAny(value, ["新增一个", "增加一个", "放置一个", "添加一个", "add"])) return "add";
  if (includesAny(value, ["优化", "改善", "提高", "降低", "增大", "减少", "不够", "有点挤", "调整"])) return "optimize";
  return undefined;
}

function goalDirection(message: string) {
  const value = normalized(message);
  if (includesAny(value, ["降低", "减少", "减小", "decrease", "reduce"])) return "decrease" as const;
  if (includesAny(value, ["保持", "不要改变", "preserve", "keep"])) return "preserve" as const;
  if (includesAny(value, ["评估", "分析", "如何", "怎么样", "assess"])) return "assess" as const;
  return "increase" as const;
}

function matchingRegions(request: DecisionAssistantRequestEnvelope) {
  const message = normalized(request.message);
  return request.semanticContext.regions.filter((region) => [region.regionId, region.label, ...region.aliases]
    .some((alias) => alias.length >= 2 && message.includes(normalized(alias)) && !isNegatedMention(request.message, alias)));
}

function matchingGoals(request: DecisionAssistantRequestEnvelope, regionId?: string): DecisionIntentGoal[] {
  const message = normalized(request.message);
  return request.semanticContext.metricCatalog.flatMap((metric) => {
    const anchors = [metric.metricId, metric.label, ...metric.aliases];
    return anchors.some((anchor) => normalized(anchor).length >= 2 && message.includes(normalized(anchor)) && !isNegatedMention(request.message, anchor))
      ? [{ metricId: metric.metricId, direction: goalDirection(request.message), priority: "primary" as const, ...(regionId ? { regionId } : {}) }]
      : [];
  });
}

function protectedCategoryDisplayCodes(request: DecisionAssistantRequestEnvelope) {
  const value = normalized(request.message);
  if (!includesAny(value, ["不要动", "不要移动", "别动", "不得移动", "保护", "保留", "keep", "protect"])) return [];
  const categoryAliases: Record<string, string[]> = {
    landscape: ["景观", "绿化", "landscape"],
    building: ["建筑", "building"],
    road: ["道路", "通行", "road"]
  };
  const protectedCategories = new Set(Object.entries(categoryAliases)
    .filter(([, aliases]) => aliases.some((alias) => value.includes(normalized(alias))))
    .map(([category]) => category));
  return request.semanticContext.references
    .filter((reference) => protectedCategories.has(reference.category))
    .map((reference) => reference.displayCode);
}

function capabilityAnswer(request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse {
  const supported = request.semanticContext.capabilityCatalog.filter((item) => item.supported);
  return {
    type: "answer",
    message: supported.length > 0
      ? `我可以${supported.map((item) => item.label).join("、")}。涉及布局调整时，我会先形成可审查的候选方案，不会直接改动正式布局。`
      : "当前项目没有开放可由助手执行的布局能力，我仍可以解释已有评价与分析结果。",
    evidenceRefs: [],
    claims: []
  };
}

function analysisAnswer(request: DecisionAssistantRequestEnvelope): AssistantDecisionResponse {
  const metrics = request.semanticContext.analysis.filter((item) => item.value !== null);
  const weakest = [...request.semanticContext.evaluation.dimensions].sort((left, right) => left.value - right.value)[0];
  const evidence = metrics[0] ?? weakest;
  return {
    type: "answer",
    message: evidence
      ? `当前可核对的结果中，${evidence.label}为 ${Number(evidence.value).toFixed(1)}${evidence.unit ? ` ${evidence.unit}` : ""}。如需调整，请继续说明目标区域或要保护的对象。`
      : "当前没有足够的评价或空间分析结果可以可靠回答，请先完成相应分析或明确要检查的指标。",
    evidenceRefs: evidence ? [evidence.evidenceId] : [],
    claims: evidence ? [{ evidenceId: evidence.evidenceId, claimType: "supports" }] : []
  };
}

export class LocalDecisionLanguageInterpreter implements DecisionLanguageInterpreter {
  async interpret(request: DecisionAssistantRequestEnvelope, signal: AbortSignal): Promise<AssistantDecisionResponse> {
    if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
    const value = normalized(request.message);
    if (["你能做什么", "你能帮我做什么", "可以做什么", "支持什么", "whatcanyoudo", "capability"].some((candidate) => value.includes(normalized(candidate)))) return capabilityAnswer(request);

    const codes = referencedCodes(request.message);
    const existingCodes = new Set([
      ...request.semanticContext.references.map((item) => item.displayCode),
      ...(request.semanticContext.selection ? [request.semanticContext.selection.displayCode] : [])
    ]);
    const missingCodes = codes.filter((code) => !existingCodes.has(code));
    if (missingCodes.length > 0) {
      return {
        type: "clarification",
        message: `当前方案中找不到 ${missingCodes.join("、")}。请使用画布中真实存在的显示代号，或先选择目标对象。`,
        missingFields: ["referencedDisplayCode"],
        assumptions: []
      };
    }

    const removal = removalMention(request.message);
    const mode = requestedMode(request.message, removal);
    if (removal === "question" || (removal === "prohibited" && !mode)) {
      return noRemovalAnswer(request.semanticContext.locale === "zh");
    }
    const regions = matchingRegions(request);
    const goals = matchingGoals(request, regions.length === 1 ? regions[0]?.regionId : undefined);
    const analysisQuestion = includesAny(value, ["分析", "检查", "问题", "怎么样", "如何", "合理吗", "多少", "当前", "现状", "最大问题", "看看", "评估", "能不能", "可以吗"]);
    if (!mode && analysisQuestion) return analysisAnswer(request);

    if (!mode) {
      // A short message right after a clarification is probably an attempt to
      // answer it; ask for the complete sentence instead of looping the same
      // generic clarification.
      const lastAssistant = [...(request.recentConversation ?? [])].reverse().find((entry) => entry.role === "assistant");
      if (lastAssistant && normalized(value).length <= 10 && /(请说明|请先选择|请提供|还不能可靠判断)/.test(lastAssistant.content)) {
        return {
          type: "clarification",
          message: "你像是在回应我上一轮的问题。请把动作和对象说完整，例如“把 A1 移到北侧”或“提高中央区域绿化”。",
          missingFields: ["goalOrQuestion"],
          assumptions: []
        };
      }
      return {
        type: "clarification",
        message: buildContextualClarification(request),
        missingFields: ["goalOrQuestion"],
        assumptions: []
      };
    }

    const supportedModes = new Set(request.semanticContext.capabilityCatalog.filter((item) => item.supported).flatMap((item) => item.modes));
    if (!supportedModes.has(mode)) {
      return {
        type: "answer",
        message: "当前项目不支持这类自动布局操作。我可以解释现有评价，或帮助你改写为项目支持的目标。",
        evidenceRefs: [],
        claims: []
      };
    }
    if ((mode === "move" || mode === "rotate" || mode === "remove") && codes.length === 0 && !request.semanticContext.selection) {
      return {
        type: "clarification",
        message: "请先选择对象，或提供画布中真实存在的显示代号。",
        missingFields: ["referencedDisplayCode"],
        assumptions: []
      };
    }
    if (mode === "move" && regions.length === 0) {
      return {
        type: "clarification",
        message: "请说明要移动到哪个区域。",
        missingFields: ["targetRegion"],
        assumptions: []
      };
    }
    if (mode === "optimize" && goals.length === 0) {
      const clarification: AssistantDecisionResponse = {
        type: "clarification",
        message: "请说明希望改善的具体指标；本地解析不会猜测或补造目标。",
        missingFields: ["goalMetric"],
        assumptions: []
      };
      if (codes.length || regions.length > 1) return clarification;
      const inferred = applyMinimalClarificationPolicy(clarification, request);
      if (inferred.type !== "intent" || !inferred.intent.goals.length
        || !inferred.intent.goals.every(goal => request.semanticContext.metricCatalog.some(item => item.metricId === goal.metricId))) {
        return clarification;
      }
      return inferred;
    }

    const selectedCode = request.semanticContext.selection?.displayCode;
    const referencedDisplayCodes = codes.length > 0 ? codes : selectedCode ? [selectedCode] : [];
    const protectsTarget = includesAny(value, ["别动", "不要动", "不要移动", "保留", "保护", "keep", "protect"]);
    const protectedCategoryCodes = protectedCategoryDisplayCodes(request);
    const protectedDisplayCodes = [...new Set([
      ...(protectsTarget && protectedCategoryCodes.length === 0 ? referencedDisplayCodes : []),
      ...protectedCategoryCodes
    ])];
    const intent: DecisionIntent = {
      mode,
      goals,
      regionIds: regions.map((region) => region.regionId),
      referencedDisplayCodes,
      protectedDisplayCodes,
      forbiddenOperations: removal === "prohibited" ? ["remove"] : [],
      preferredOperations: mode === "optimize" || mode === "analyze" ? [] : [mode],
      spaceUnitReferences: []
    };
    return {
      type: "intent",
      message: "已按当前项目中的真实指标、区域和对象理解这次请求。",
      // Explicit commands are adjustments by definition; optimize phrasing
      // counts when it names a concrete goal or explicitly asks to act now.
      executableRequested: mode === "move" || mode === "rotate" || mode === "remove"
        || (mode === "optimize" && goals.length > 0)
        || (mode !== "analyze" && explicitAdjustmentRequest(request.message)),
      evidenceRefs: [],
      claims: [],
      assumptions: [],
      intent
    };
  }
}

function buildContextualClarification(request: DecisionAssistantRequestEnvelope) {
  const weakest = [...request.semanticContext.evaluation.dimensions].sort((left, right) => left.value - right.value)[0];
  const exampleCode = request.semanticContext.references[0]?.displayCode ?? request.semanticContext.selection?.displayCode;
  const examples = [
    weakest ? `“${weakest.label}有点低，帮我优化”` : "“提高中央区域绿化”",
    exampleCode ? `“把 ${exampleCode} 移到北侧”` : ""
  ].filter(Boolean).join("，或");
  return `我还不能可靠判断你要分析什么或调整什么。你可以直接说目标或操作，例如${examples}。`;
}
