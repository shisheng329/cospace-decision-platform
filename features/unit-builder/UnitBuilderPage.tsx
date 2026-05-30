import { ProjectNav } from "@/components/layout/ProjectNav";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function UnitBuilderPage({ project }: { project: Project }) {
  return (
    <>
      <ProjectNav projectId={project.id} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle eyebrow="Unit Builder" title="空间单元构建器" description={project.projectLimits.unitBuilderRules.zh} />
        <div className="grid gap-4 lg:grid-cols-[260px_1fr_320px]">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-bold">BaseUnit 库</h2>
            <div className="space-y-2">
              {project.baseUnits.filter((unit) => unit.category === "building").map((unit) => (
                <div key={unit.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="font-semibold">{unit.name.zh}</div>
                  <div className="text-xs text-slate-500">{unit.footprint.w}x{unit.footprint.h} / {unit.heightM}m</div>
                </div>
              ))}
            </div>
          </Card>
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-bold">局部组合网格（mock）</h2>
            <div className="grid h-96 grid-cols-6 grid-rows-6 gap-1 rounded-lg bg-slate-100 p-3">
              {Array.from({ length: 36 }).map((_, index) => <div key={index} className="rounded border border-slate-200 bg-white" />)}
            </div>
          </Card>
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-bold">新 SpaceUnit 数据面板</h2>
            <div className="space-y-3 text-sm text-slate-600">
              <p>enableUnitBuilder: {String(project.projectLimits.enableUnitBuilder)}</p>
              <p>allowedRoles: {project.projectLimits.unitBuilderAllowedRoles.join(", ")}</p>
              <p>组合后必须生成新的 simulationGeometry，不能把 BaseUnit 模拟结果简单相加。</p>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
