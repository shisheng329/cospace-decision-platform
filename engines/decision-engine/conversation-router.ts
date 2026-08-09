import type { AssistantDecisionResponse, AssistantTurnIntent, DecisionAssistantSemanticContext } from "@/domain/decision-assistant";
import { buildCapabilityAnswer, isCapabilityQuestion } from "./semantic-context";

export type LocalCandidateConversationSummary = {
  options: Array<{
    optionId: string;
    title: string;
    recommended: boolean;
    primaryGoalLabels: string[];
    overallScoreDelta: number | null;
  }>;
};

export type LocalConversationRoute =
  | { resolved: true; turnIntent: AssistantTurnIntent; response: AssistantDecisionResponse }
  | { resolved: false };

export function routeLocalConversationTurn(input: {
  message: string;
  semanticContext: DecisionAssistantSemanticContext;
  activeCandidate?: LocalCandidateConversationSummary;
}): LocalConversationRoute {
  if (isCapabilityQuestion(input.message)) {
    return { resolved: true, turnIntent: "capability_question", response: buildCapabilityAnswer(input.semanticContext) };
  }
  if (input.activeCandidate && /(为什么|为何|解释).*(方案|option).*(推荐|更好)|为什么.*(推荐|更好)/i.test(input.message)) {
    const requestedLetter = input.message.match(/方案\s*([A-Z])/i)?.[1]?.toLocaleUpperCase();
    const option = requestedLetter
      ? input.activeCandidate.options.find((candidate) => candidate.title.toLocaleUpperCase().includes(` ${requestedLetter}`))
      : input.activeCandidate.options.find((candidate) => candidate.recommended);
    if (option) {
      const goalText = option.primaryGoalLabels.length > 0 ? option.primaryGoalLabels.join("、") : "当前主要目标";
      const scoreText = option.overallScoreDelta === null
        ? "综合评分影响将以候选详情中的本地计算为准"
        : `综合评分变化为 ${option.overallScoreDelta >= 0 ? "+" : ""}${Number(option.overallScoreDelta.toFixed(2))} 分`;
      return {
        resolved: true,
        turnIntent: "explanation_question",
        response: {
          type: "answer",
          message: input.semanticContext.locale === "zh"
            ? `${option.title} 的排序来自 CoSpace 本地计算：它优先满足${goalText}，再比较次要目标和安全影响；${scoreText}。候选方案仍保持不变，你可以继续查看或采用。`
            : `${option.title} is ranked by CoSpace's local calculation: it prioritizes ${goalText}, then secondary goals and safety impacts. The Candidate remains unchanged for review.`,
          evidenceRefs: [],
          claims: []
        }
      };
    }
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
