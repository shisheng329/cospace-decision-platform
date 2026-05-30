import { notFound } from "next/navigation";
import { GalleryPage } from "@/features/gallery/GalleryPage";
import { JsonProjectRepository } from "@/repositories";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await new JsonProjectRepository().getProject(projectId);
  if (!project) notFound();
  return <GalleryPage project={project} />;
}
