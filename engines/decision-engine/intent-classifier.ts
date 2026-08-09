export type LocalDecisionIntent =
  | { kind: "analysis" }
  | { kind: "remove" }
  | { kind: "rotate" }
  | { kind: "move" }
  | { kind: "add" }
  | { kind: "green-optimize" }
  | { kind: "optimize" }
  | { kind: "clarification" };

function includesAny(value: string, words: readonly string[]) {
  return words.some((word) => value.includes(word));
}

/**
 * Classifies only the operation boundary. Spatial targets and object references
 * are resolved separately against the hydrated DecisionContext.
 */
export function classifyLocalDecisionIntent(requirement: string): LocalDecisionIntent {
  const normalized = requirement.trim().toLocaleLowerCase();

  // Analysis and hypothetical language must never be converted into a layout mutation.
  if (includesAny(normalized, ["检查", "分析", "评估", "比较", "影响", "如果", "假设", "check", "analyse", "analyze", "evaluate", "compare", "impact", "what if"])) {
    return { kind: "analysis" };
  }
  if (includesAny(normalized, ["删除", "移除", "去掉", "清除", "remove", "delete"])) return { kind: "remove" };
  if (includesAny(normalized, ["旋转", "rotate"])) return { kind: "rotate" };
  if (includesAny(normalized, ["移动", "移到", "move", "relocate"])) return { kind: "move" };
  if (includesAny(normalized, ["新增", "添加", "放置", "add", "place"])) return { kind: "add" };
  const improvesGreenery = includesAny(normalized, ["提高", "改善", "提升", "增加", "improve", "increase"])
    && includesAny(normalized, ["绿化", "绿色", "植物", "greenery", "green"]);
  if (improvesGreenery) return { kind: "green-optimize" };
  return { kind: "clarification" };
}
