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
  const evidence = evidenceForTransaction(transaction);
  const insights: DecisionInsight[] = [];
  const beforeScore = score(input.before);
  const afterScore = score(after);
  const scoreDelta = beforeScore !== undefined && afterScore !== undefined ? afterScore - beforeScore : undefined;

  for (const operation of transaction.operations) {
    if (operation.kind === "add") {
      insights.push({
        insightId: `insight-${transaction.id}-${operation.id}`,
        severity: "info",
        title: "布局已更新",
        description: "新空间单元已加入当前方案，相关空间分析正在依据最新布局刷新。",
        evidence,
        suggestedIntent: "检查新增单元对绿化、日照和通行空间的影响。",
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
        suggestedIntent: "检查删除位置是否需要新的公共空间或景观单元。",
        suggestedIntentMode: "analysis",
        relatedPlacementIds
      });
    } else if (operation.kind === "move" || operation.kind === "rotate") {
      insights.push({
        insightId: `insight-${transaction.id}-${operation.id}`,
        severity: scoreDelta !== undefined && scoreDelta < -0.5 ? "warning" : "attention",
        title: operation.kind === "move" ? "空间单元已移动" : "空间单元方向已调整",
        description: scoreDelta !== undefined
          ? `当前综合表现${scoreDelta >= 0 ? "提高" : "下降"} ${Math.abs(scoreDelta).toFixed(1)} 分，建议继续检查局部影响。`
          : "布局关系已改变，建议查看最新的空间分析结果。",
        evidence: scoreDelta === undefined ? evidence : [...evidence, { kind: "computed", label: "综合表现变化", before: beforeScore, after: afterScore, unit: "分" }],
        suggestedIntent: `检查${operation.kind === "move" ? "移动后位置" : "旋转后位置"}的空间分析`,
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
