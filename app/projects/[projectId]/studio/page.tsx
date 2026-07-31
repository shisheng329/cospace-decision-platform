import { notFound } from "next/navigation";
import { StudioPage } from "@/features/studio/StudioPage";
import { JsonProjectRepository } from "@/repositories";

export default async function Page({
  params,
  searchParams
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ layoutId?: string }>;
}) {
  const { projectId } = await params;
  const { layoutId } = await searchParams;
  const project = await new JsonProjectRepository().getProject(projectId);
  if (!project) {
    notFound();
  }
  return <StudioPage project={project} initialLayoutId={layoutId} />;
}
