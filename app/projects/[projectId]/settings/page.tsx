import { notFound } from "next/navigation";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import { JsonProjectRepository } from "@/repositories";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await new JsonProjectRepository().getProject(projectId);
  if (!project) notFound();
  return (
    <>
      <ProjectNav projectId={project.id} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle eyebrow="Settings" title="项目设置" description="项目配置占位，后续可接入真实上传、权限和 Supabase。" />
        <Card className="p-6">
          <pre className="overflow-auto text-xs text-slate-600">{JSON.stringify({ id: project.id, limits: project.projectLimits, grid: project.grid }, null, 2)}</pre>
        </Card>
      </div>
    </>
  );
}
