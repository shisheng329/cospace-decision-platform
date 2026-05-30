import { Clock, Copy, Download, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ProjectsPage({ projects }: { projects: Project[] }) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex items-start justify-between gap-4">
        <SectionTitle eyebrow="My Projects" title="我的项目" description="Prototype 0.1 读取内置 mock 项目；浏览器本地方案由 localStorage 保存。" />
        <Button href="/projects/new"><Plus size={16} />创建新项目</Button>
      </div>
      <div className="mb-5 flex gap-2">
        {["全部", "本地项目", "内置模板", "公开", "草稿"].map((filter, index) => (
          <span key={filter} className={`rounded-full border px-3 py-1 text-xs font-semibold ${index === 0 ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-500"}`}>{filter}</span>
        ))}
      </div>
      <div className="grid gap-4">
        {projects.map((project) => (
          <Card key={project.id} className="p-5">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="mb-2 flex gap-2 text-xs">
                  <span className="rounded-full bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{project.status}</span>
                  <span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-700">{project.visibility}</span>
                  {project.mock ? <span className="rounded-full bg-amber-50 px-2 py-1 font-bold text-amber-700">mock</span> : null}
                </div>
                <h2 className="text-xl font-bold">{project.name.zh}</h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{project.description.zh}</p>
                <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
                  <span>{project.grid.cols} x {project.grid.rows} 网格</span>
                  <span>{project.spaceUnits.length} 个空间单元</span>
                  <span>{project.scoringRuleSet.dimensions.length} 个评分维度</span>
                  <span className="flex items-center gap-1"><Clock size={13} />{new Date(project.updatedAt).toLocaleDateString()}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button href={`/projects/${project.id}`}>进入项目</Button>
                <Button href={`/projects/${project.id}/studio`} variant="secondary"><Pencil size={16} />继续编辑</Button>
                <Button variant="ghost"><Copy size={16} />复制</Button>
                <Button variant="ghost"><Download size={16} />导出</Button>
                <Button variant="danger"><Trash2 size={16} />删除</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
