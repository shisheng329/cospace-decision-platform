import { ProjectsPage } from "@/features/projects/ProjectsPage";
import { JsonProjectRepository } from "@/repositories";

export default async function Page() {
  const projects = await new JsonProjectRepository().listProjects();
  return <ProjectsPage projects={projects} />;
}
