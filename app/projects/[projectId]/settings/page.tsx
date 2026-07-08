import { notFound } from "next/navigation";
import { ProjectSettingsPage } from "@/features/project-settings/ProjectSettingsPage";
import { JsonProjectRepository } from "@/repositories";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await new JsonProjectRepository().getProject(projectId);
  if (!project) notFound();
  return <ProjectSettingsPage project={project} />;
}
