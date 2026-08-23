import type { DecisionAssistantRequestEnvelope } from "@/domain/decision-assistant";

export function assistantRequestFixture(overrides: Partial<DecisionAssistantRequestEnvelope> = {}): DecisionAssistantRequestEnvelope {
  return {
    projectId: "project-private-id",
    designId: "design-private-id",
    workingRevisionId: "revision-private-id",
    contextFingerprint: "a".repeat(64),
    turnId: "turn-private-id",
    requestId: "request-private-id",
    message: "中间有点挤",
    recentConversation: [],
    semanticContext: {
      locale: "zh",
      projectName: "D'Twin 学生社区协同决策项目",
      designName: "当前方案",
      placementCapacity: 234,
      selection: { displayCode: "A3", name: "学习与活动空间", category: "building" },
      references: [{ displayCode: "A3", name: "学习与活动空间", category: "building" }],
      regions: [{ regionId: "central", label: "中央区域", aliases: ["中间"] }],
      spatialDirectionReference: { northAngleDeg: 0, viewportTopCardinal: "north" },
      evaluation: {
        overall: { label: "综合评分", value: 72, evidenceId: "ev_score_overall" },
        dimensions: [{ metricId: "spatial-efficiency", label: "空间效率", value: 55, evidenceId: "ev_dimension_spatial" }],
        indicators: []
      },
      analysis: [{ metricId: "green-ratio", label: "绿化率", value: 32, unit: "%", status: "ready", evidenceId: "ev_green_central" }],
      evidenceCatalog: [
        { evidenceId: "ev_score_overall", kind: "score", label: "综合评分", value: 72 },
        { evidenceId: "ev_dimension_spatial", kind: "dimension", label: "空间效率", value: 55 },
        { evidenceId: "ev_green_central", kind: "analysis", label: "中央区域绿化率", value: 32, unit: "%" }
      ],
      metricCatalog: [
        {
          metricId: "spatial-efficiency",
          label: "空间效率",
          aliases: ["空间效率", "拥挤"],
          valueBasis: "score",
          objectiveKind: "score-optimize",
          planningSupport: "composite",
          verifiedDefinition: "空间效率维度评分。", verifiedCalculationBasis: "由下属指标加权。", precisionBoundary: "比较性评分。", definitionEvidenceId: "ev_definition_spatial-efficiency"
        },
        {
          metricId: "green-ratio",
          label: "绿化率",
          aliases: ["绿化率", "绿化"],
          valueBasis: "analysis",
          objectiveKind: "maximize",
          planningSupport: "actionable",
          verifiedDefinition: "场地绿化面积占比。", verifiedCalculationBasis: "按绿化覆盖面积计算。", formulaId: "green_ratio_v2", formulaVersion: "platform_v2", precisionBoundary: "确定性比较估计。", definitionEvidenceId: "ev_definition_green-ratio"
        }
      ],
      capabilityCatalog: [{ capabilityId: "layout-adjustment", label: "布局调整", description: "新增、移动、旋转和明确删除空间单元", supported: true, modes: ["analyze", "optimize", "add", "move", "rotate", "remove"] }],
      availableSpaceUnits: [{ projectCode: "A", name: "学习与活动空间", category: "building" }]
    },
    ...overrides
  };
}
