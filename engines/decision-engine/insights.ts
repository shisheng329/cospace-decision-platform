import type { DecisionContextBundle, DecisionEvidence, DecisionInsight } from "@/domain/decision";
import type { LayoutTransaction } from "@/domain/layout";

function score(bundle: DecisionContextBundle | undefined) {
  const summary = bundle?.context.analysisResults.find((item) => item.layerId === "green-ratio")?.summary;
  const value = summary?.overallScore;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function evidenceForTransaction(transaction: LayoutTransaction): DecisionEvidence[] {
  return transaction.operations.map((operation) => ({
    kind: "computed" as const,
    label: operation.kind,
    value: operation.kind === "add" || operation.kind === "remove" ? operation.placement.id : operation.after.id,
    note: "基于本次已完成的布局操作"
  }));
}

export function generateDecisionInsights(input: {
  before?: DecisionContextBundle;
  after: DecisionContextBundle;
  transaction: LayoutTransaction;
}): DecisionInsight[] {
  const { after, transaction } = input;
  const relatedPlacementIds = transaction.operations.flatMap((operation) => {
    if (operation.kind === "add" || operation.kind === "remove") return [operation.placement.id];
    return [operation.after.id];
  });
  const operation = transaction.operations.length === 1 ? transaction.operations[0] : undefined;
  const action = operation?.kind === "set-locked" ? undefined : operation?.kind;
  const placement = after.context.placements.find(item => item.id === relatedPlacementIds[0])
    ?? input.before?.context.placements.find(item => item.id === relatedPlacementIds[0]);
  const suggestedIntent = action && placement?.displayCode
    ? `检查 ${placement.displayCode} ${{ rotate: "旋转", move: "移动", add: "新增", remove: "移除" }[action]}后的空间分析`
    : "检查本次调整后的评分变化";
  const evidence = evidenceForTransaction(transaction);
  const insights: DecisionInsight[] = [];
  const beforeScore = score(input.before);
  const afterScore = score(after);
  const scoreDelta = beforeScore !== undefined && afterScore !== undefined ? afterScore - beforeScore : undefined;

  const displayedDelta = scoreDelta === undefined ? undefined : Number(scoreDelta.toFixed(2));
  for (const operation of transaction.operations) {
    if (operation.kind === "add") {
      insights.push({
        insightId: `insight-${transaction.id}-${operation.id}`,
        severity: "info",
        title: "布局已更新",
        description: "新空间单元已加入当前方案，相关空间分析正在依据最新布局刷新。",
        evidence,
        suggestedIntent,
        suggestedIntentMode: "analysis",
        relatedPlacementIds
      });
    } else if (operation.kind === "remove") {
      insights.push({
        insightId: `insight-${transaction.id}-${operation.id}`,
        severity: "attention",
        title: "方案已移除一个空间单元",
        description: "当前方案已删除一个空间单元，建议查看受影响区域的空间分析变化。",
        evidence,
        suggestedIntent,
        suggestedIntentMode: "analysis",
        relatedPlacementIds
      });
    } else if (operation.kind === "move" || operation.kind === "rotate") {
      insights.push({
        insightId: `insight-${transaction.id}-${operation.id}`,
        severity: scoreDelta !== undefined && scoreDelta < -0.5 ? "warning" : "attention",
        title: operation.kind === "move" ? "空间单元已移动" : "空间单元方向已调整",
        description: displayedDelta === undefined
          ? "布局关系已改变，建议查看最新的空间分析结果。"
          : displayedDelta === 0
            ? "综合评分基本不变，可以查看各项指标的变化。"
            : `综合评分${displayedDelta > 0 ? "提高" : "下降"} ${Math.abs(displayedDelta)} 分，可以查看各项指标的变化。`,
        evidence: scoreDelta === undefined ? evidence : [...evidence, { kind: "computed", label: "综合表现变化", before: beforeScore, after: afterScore, unit: "分" }],
        suggestedIntent,
        suggestedIntentMode: "analysis",
        relatedPlacementIds
      });
    }
  }

  if (insights.length === 0) {
    insights.push({
      insightId: `insight-${transaction.id}`,
      severity: "info",
      title: "布局操作已完成",
      description: "已根据最新方案刷新空间分析。",
      evidence,
      relatedPlacementIds
    });
  }
  return insights.slice(0, 3);
}
