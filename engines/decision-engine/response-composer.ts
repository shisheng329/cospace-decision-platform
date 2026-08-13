import type { DecisionProposal, GroundedGoalSet } from "@/domain/decision";

export type AssistantPresentation = {
  message: string;
  candidateOptionIds: string[];
};

export interface DecisionResponseComposer {
  composePlanningResult(input: {
    groundedGoalSet?: GroundedGoalSet;
    proposal: DecisionProposal;
    locale: "zh" | "en";
  }): AssistantPresentation;
}

export class LocalDeterministicResponseComposer implements DecisionResponseComposer {
  composePlanningResult(input: { groundedGoalSet?: GroundedGoalSet; proposal: DecisionProposal; locale: "zh" | "en" }): AssistantPresentation {
    const recommended = input.proposal.candidateOptions?.find((option) => option.recommended) ?? input.proposal.candidateOptions?.[0];
    const planningIds = new Set(input.groundedGoalSet?.planningCoverage.filter((coverage) => coverage.priority === "primary" && coverage.support === "drives-planning").map((coverage) => coverage.goalId) ?? []);
    const goalLabels = recommended?.goalSatisfaction.filter((goal) => {
      return planningIds.size === 0 ? !input.groundedGoalSet : planningIds.has(goal.goalId);
    }).map((goal) => goal.label) ?? input.groundedGoalSet?.primaryGoals.map((goal) => goal.metricId) ?? [];
    const count = input.proposal.candidateOptions?.length ?? 0;
    return {
      message: input.locale === "zh"
        ? `我已按${goalLabels.length > 0 ? `“${goalLabels.join("、")}”` : "当前目标"}完成本地计算，找到 ${count} 个可行方案。`
        : `I completed local planning for ${goalLabels.join(", ") || "the current goals"} and found ${count} feasible options.`,
      candidateOptionIds: input.proposal.candidateOptions?.map((option) => option.optionId) ?? []
    };
  }
}
