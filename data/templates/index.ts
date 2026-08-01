import type { ProjectTemplate } from "@/domain/types";

export const projectTemplates: ProjectTemplate[] = [
  {
    id: "template-dtwin-student-community",
    mock: false,
    name: {
      zh: "DTwin 学生社区模板",
      en: "DTwin Student Community Template"
    },
    description: {
      zh: "已接入真实场地与空间单元资源；评分和模拟仍为开发测试配置。",
      en: "A configured student-community site with SpaceUnits, scoring rules, and environmental simulation layers."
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
      zh: "空白网格模板配置。",
      en: "A blank-grid template configuration."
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
