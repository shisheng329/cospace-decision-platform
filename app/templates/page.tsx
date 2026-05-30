import { TemplatesPage } from "@/features/templates/TemplatesPage";
import { JsonTemplateRepository } from "@/repositories";

export default async function Page() {
  const templates = await new JsonTemplateRepository().listTemplates();
  return <TemplatesPage templates={templates} />;
}
