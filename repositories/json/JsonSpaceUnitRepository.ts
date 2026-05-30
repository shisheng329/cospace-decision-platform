import spaceUnits from "@/data/templates/dtwin-student-community/space-units.json";
import type { SpaceUnit } from "@/domain/types";

export class JsonSpaceUnitRepository {
  async listSpaceUnits(projectId: string): Promise<SpaceUnit[]> {
    if (projectId !== "dtwin-student-community") {
      return [];
    }
    return spaceUnits as SpaceUnit[];
  }

  async getSpaceUnit(projectId: string, spaceUnitId: string): Promise<SpaceUnit | undefined> {
    const units = await this.listSpaceUnits(projectId);
    return units.find((unit) => unit.id === spaceUnitId);
  }
}
