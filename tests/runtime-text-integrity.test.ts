import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const runtimeTextFiles = [
  "features/studio/Viewport/Viewport3D.tsx",
  "features/space-units/SpaceUnitDetailDialog.tsx",
  "features/unit-builder/create-space-unit-from-composition.ts",
  "features/unit-builder/UnitBuilderPage.tsx",
  "features/studio/UnitLibrary/UnitCard.tsx",
  "features/space-units/SpaceUnitsPage.tsx",
  "features/studio/CandidateVersionPanel.tsx",
  "features/studio/Toolbar/StudioToolbar.tsx",
  "repositories/local-storage/LocalStorageUserSpaceUnitRepository.ts",
  "features/studio/StudioPage.tsx",
  "features/studio/Viewport/Viewport2D.tsx",
  "features/studio/Layers/LayerPanel.tsx",
  "features/studio/ScoreDashboard/ScoreDashboard.tsx",
  "features/studio/evaluation-messages.ts",
  "features/studio/ScoreDashboard/IndicatorAccordion.tsx",
  "features/scoring-editor/ScoringRulesPage.tsx",
  "features/gallery/GalleryPage.tsx",
  "data/templates/dtwin-student-community/project.json"
];

const corruptedTextPattern = /\?{3,}|\uFFFD|\u951b|\u9428|\u7ecc|\u59af|\u9422|\u9352|\u6d98|\u935a|\u6d93|\u9286|\u7039|\u7487|\u5bee/;

describe("runtime UI text integrity", () => {
  it("does not contain replacement question marks or common mojibake markers", () => {
    const corruptedFiles = runtimeTextFiles.filter((file) => corruptedTextPattern.test(readFileSync(file, "utf8")));
    expect(corruptedFiles).toEqual([]);
  });
});
