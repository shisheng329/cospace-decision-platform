import { projectTemplates } from "@/data/templates";
import type { ProjectTemplate } from "@/domain/types";

export class JsonTemplateRepository {
  async listTemplates(): Promise<ProjectTemplate[]> {
    return projectTemplates;
  }

  async getTemplate(templateId: string): Promise<ProjectTemplate | undefined> {
    return projectTemplates.find((template) => template.id === templateId);
  }
}
