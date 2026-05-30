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
        <SectionTitle eyebrow="Members" title="成员与邀请" description="Prototype 0.1 不做登录和实时协作，此页为邀请流程占位。" />
        <Card className="p-6 text-sm text-slate-600">游客模式开启：{String(project.participationConfig.allowGuestSubmission)}；昵称必填：{String(project.participationConfig.nicknameRequired)}。</Card>
      </div>
    </>
  );
}
