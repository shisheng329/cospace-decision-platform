import baseUnits from "@/data/templates/dtwin-student-community/base-units.json";
import demoLayouts from "@/data/templates/dtwin-student-community/demo-layouts.json";
import grid from "@/data/templates/dtwin-student-community/grid.json";
import project from "@/data/templates/dtwin-student-community/project.json";
import scoringRules from "@/data/templates/dtwin-student-community/scoring-rules.json";
import scoringTargets from "@/data/templates/dtwin-student-community/scoring-targets.json";
import simulationRules from "@/data/templates/dtwin-student-community/simulation-rules.json";
import site from "@/data/templates/dtwin-student-community/site.json";
import spaceUnitCodeRegistry from "@/data/templates/dtwin-student-community/space-unit-codes.json";
import spaceUnits from "@/data/templates/dtwin-student-community/space-units.json";
import type { Project } from "@/domain/types";

export class JsonProjectRepository {
  async listProjects(): Promise<Project[]> {
    return [await this.getProjectOrThrow("dtwin-student-community")];
  }

  async getProject(projectId: string): Promise<Project | undefined> {
    if (projectId !== "dtwin-student-community") {
      return undefined;
    }

    return {
      ...project,
      site,
      grid,
      boundary: undefined,
      baseUnits,
      spaceUnits,
      spaceUnitCodeRegistry,
      scoringRuleSet: scoringRules,
      scoringTargets,
      simulationRuleSet: simulationRules,
      designLayouts: demoLayouts
    } as Project;
  }

  async getProjectOrThrow(projectId: string): Promise<Project> {
    const foundProject = await this.getProject(projectId);
    if (!foundProject) {
      throw new Error(`Project not found: ${projectId}`);
    }
    return foundProject;
  }
}
