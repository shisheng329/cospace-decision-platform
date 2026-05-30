import type { ProjectTemplate } from "@/domain/types";

export const projectTemplates: ProjectTemplate[] = [
  {
    id: "template-dtwin-student-community",
    mock: true,
    name: {
      zh: "DTwin 学生社区模板",
      en: "DTwin Student Community Template"
    },
    description: {
      zh: "内置学生社区协同决策 mock 模板，包含场地、18x13 网格、空间单元、评分和模拟规则。",
      en: "Built-in mock template for student community co-decision, including site, 18x13 grid, units, scoring, and simulation rules."
    },
    category: "student-community",
    coverImage: "/placeholders/dtwin-cover.svg",
    containsSite: true,
    containsSpaceUnits: true,
    containsScoringRuleSet: true,
    containsSimulationRuleSet: true,
    projectId: "dtwin-student-community"
  },
  {
    id: "template-blank-grid",
    mock: true,
    name: {
      zh: "空白网格模板",
      en: "Blank Grid Template"
    },
    description: {
      zh: "用于后续项目创建向导的空白模板占位。",
      en: "Blank template placeholder for the future project wizard."
    },
    category: "blank",
    coverImage: "/placeholders/blank-template.svg",
    containsSite: false,
    containsSpaceUnits: false,
    containsScoringRuleSet: false,
    containsSimulationRuleSet: false,
    projectId: "blank-grid"
  }
];
