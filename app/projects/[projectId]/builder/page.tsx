import { notFound } from "next/navigation";
import { UnitBuilderPage } from "@/features/unit-builder/UnitBuilderPage";
import { JsonProjectRepository } from "@/repositories";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await new JsonProjectRepository().getProject(projectId);
  if (!project) notFound();
  return <UnitBuilderPage project={project} />;
}
