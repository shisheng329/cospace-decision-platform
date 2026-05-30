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
        <SectionTitle eyebrow="Units" title="空间单元管理" description="SpaceUnit 是 Studio 中真实放置的对象；BaseUnit 是可选组合机制。" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {project.spaceUnits.map((unit) => (
            <Card key={unit.id} className="p-4">
              <div className="mb-3 h-10 w-10 rounded-lg" style={{ backgroundColor: unit.color }} />
              <h2 className="font-bold">{unit.name.zh}</h2>
              <p className="mt-2 text-sm text-slate-500">{unit.description.zh}</p>
              <div className="mt-3 text-xs text-slate-500">{unit.category} / {unit.footprint.w}x{unit.footprint.h} / {unit.heightM}m</div>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
