import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const runtimeTextFiles = [
  "app/layout.tsx",
  "components/layout/AppShell.tsx",
  "components/layout/ProjectNav.tsx",
  "components/layout/LocaleProvider.tsx",
  "features/home/HomePage.tsx",
  "features/projects/ProjectsPage.tsx",
  "features/project-wizard/ProjectWizardPage.tsx",
  "features/project-home/ProjectHomePage.tsx",
  "features/project-members/ProjectMembersPage.tsx",
  "features/project-settings/ProjectSettingsPage.tsx",
  "features/templates/TemplatesPage.tsx",
  "features/gallery/GalleryPage.tsx",
  "features/gallery/DesignDetailPage.tsx",
  "features/scoring-editor/ScoringRulesPage.tsx",
  "features/simulation-settings/SimulationSettingsPage.tsx",
  "features/space-units/SpaceUnitDetailDialog.tsx",
  "features/studio/DecisionAssistantPanel.tsx",
  "features/studio/CandidateReview.tsx",
  "features/studio/VersionHistoryPanel.tsx",
  "features/studio/UnitLibrary/UnitLibrary.tsx",
  "features/studio/Viewport/ThreeModelCanvas.tsx",
  "features/studio/StudioPage.tsx",
  "features/studio/Viewport/Viewport2D.tsx",
  "features/studio/Layers/LayerPanel.tsx",
  "features/studio/ScoreDashboard/ScoreDashboard.tsx",
  "features/studio/evaluation-messages.ts",
  "data/templates/index.ts",
  "data/templates/dtwin-student-community/project.json"
];

const prohibitedResearchPhrases = [
  /\bP[0-4]\b/i,
  /\bmock\s+(data|score|scoring|formula|layer)/i,
  /\b(local\s+)?demo\b/i,
  /\bdeterministic\b/i,
  /\bheuristic\b/i,
  /\blegacy\s+(layout|score|unit)/i,
  /real assets/i,
  /test scoring/i,
  /non[- ]?AI/i,
  /not connected/i,
  /future phase/i,
  /本地演示/,
  /测试评分/,
  /非\s*AI/,
  /尚未接入/,
  /后续阶段/,
  /确定性(?:分析|估算|简化)/,
  /启发式分析/,
  /旧版方案/
];

function userFacingStringLiterals(source: string) {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  return Array.from(withoutComments.matchAll(/(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g), (match) => match[2]);
}

describe("runtime UI text integrity", () => {
  it("keeps research-stage terminology out of user-facing literals", () => {
    const violations = runtimeTextFiles.flatMap((file) => userFacingStringLiterals(readFileSync(file, "utf8"))
      .filter((literal) => prohibitedResearchPhrases.some((pattern) => pattern.test(literal)))
      .map((literal) => `${file}: ${literal}`));

    expect(violations).toEqual([]);
  });
});
