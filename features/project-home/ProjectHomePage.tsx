import { ArrowRight, Box, Gauge, Grid3X3, Layers, Ruler, Settings, Users } from "lucide-react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

const entries = [
  { suffix: "/studio", title: "共创工作台", desc: "放置 SpaceUnit、查看评分和模拟反馈。", icon: Layers },
  { suffix: "/units", title: "空间单元管理", desc: "浏览项目可用 SpaceUnit 与 BaseUnit。", icon: Box },
  { suffix: "/builder", title: "空间单元构建器", desc: "通过 BaseUnit 组合新的 SpaceUnit。", icon: Grid3X3 },
  { suffix: "/rules", title: "评分规则", desc: "查看评分维度、指标和公式占位。", icon: Gauge },
  { suffix: "/sim", title: "模拟规则", desc: "查看模拟图层、图例和状态。", icon: Settings },
  { suffix: "/gallery", title: "方案库", desc: "读取 localStorage 保存的方案。", icon: Users }
];

export function ProjectHomePage({ project }: { project: Project }) {
  const stats = [
    { label: "场地尺寸", value: `${project.site.widthM}m x ${project.site.heightM}m`, icon: Ruler },
    { label: "网格尺寸", value: `${project.grid.cols} x ${project.grid.rows}`, icon: Grid3X3 },
    { label: "空间单元", value: `${project.spaceUnits.length}`, icon: Box },
    { label: "基础单元", value: `${project.baseUnits.length}`, icon: Layers },
    { label: "评分维度", value: `${project.scoringRuleSet.dimensions.length}`, icon: Gauge },
    { label: "方案数量", value: `${project.designLayouts.length} mock`, icon: Users }
  ];

  return (
    <>
      <ProjectNav projectId={project.id} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-8 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{project.status}</span>
            <span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-700">{project.visibility}</span>
            <span className="rounded-full bg-amber-50 px-2 py-1 font-bold text-amber-700">mock data</span>
          </div>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight">{project.name.zh}</h1>
              <p className="mt-3 max-w-4xl text-sm leading-6 text-slate-500">{project.description.zh}</p>
              <p className="mt-2 text-xs text-slate-400">最近更新时间：{new Date(project.updatedAt).toLocaleString()}</p>
            </div>
            <div className="flex gap-2">
              <Button href={`/projects/${project.id}/studio`}>进入 Studio <ArrowRight size={16} /></Button>
              <Button variant="secondary">邀请参与</Button>
            </div>
          </div>
        </div>

        <div className="mb-8 grid gap-3 md:grid-cols-3">
          {stats.map((stat) => (
            <Card key={stat.label} className="p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <stat.icon size={17} />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{stat.label}</div>
                  <div className="text-lg font-bold">{stat.value}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>

        <SectionTitle eyebrow="Navigation" title="项目功能入口" />
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <Card key={entry.suffix} className="p-5 hover:border-blue-300">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <entry.icon size={20} />
              </div>
              <h2 className="font-bold">{entry.title}</h2>
              <p className="mt-2 min-h-10 text-sm leading-5 text-slate-500">{entry.desc}</p>
              <Button href={`/projects/${project.id}${entry.suffix}`} variant="ghost" className="mt-3 px-0">打开 <ArrowRight size={15} /></Button>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
