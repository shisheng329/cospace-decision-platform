"use client";

import { Clock, Copy, Download, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project, ProjectStatus, ProjectVisibility } from "@/domain/types";

const statusLabels: Record<ProjectStatus, { zh: string; en: string }> = {
  draft: { zh: "草稿", en: "Draft" },
  active: { zh: "进行中", en: "Active" },
  archived: { zh: "已归档", en: "Archived" }
};

const visibilityLabels: Record<ProjectVisibility, { zh: string; en: string }> = {
  private: { zh: "私有", en: "Private" },
  public: { zh: "公开", en: "Public" },
  unlisted: { zh: "非公开链接", en: "Unlisted" }
};

export function ProjectsPage({ projects }: { projects: Project[] }) {
  const { locale, t, ui } = useLocale();
  const filters = [ui("all"), ui("localProjects"), ui("builtInTemplates"), ui("public"), ui("draft")];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex items-start justify-between gap-4">
        <SectionTitle
          eyebrow={locale === "zh" ? "我的项目" : "My Projects"}
          title={locale === "zh" ? "我的项目" : "Projects"}
          description={locale === "zh" ? "Prototype 0.1 读取内置 mock 项目；浏览器本地方案由 localStorage 保存。" : "Prototype 0.1 reads built-in mock projects; local layouts are saved in browser localStorage."}
        />
        <Button href="/projects/new"><Plus size={16} />{locale === "zh" ? "创建新项目" : "New project"}</Button>
      </div>
      <div className="mb-5 flex gap-2">
        {filters.map((filter, index) => (
          <span key={filter} className={`rounded-full border px-3 py-1 text-xs font-semibold ${index === 0 ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-500"}`}>{filter}</span>
        ))}
      </div>
      <div className="grid gap-4">
        {projects.map((project) => (
          <Card key={project.id} className="p-5">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="mb-2 flex gap-2 text-xs">
                  <span className="rounded-full bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{t(statusLabels[project.status])}</span>
                  <span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-700">{t(visibilityLabels[project.visibility])}</span>
                  {project.mock ? <span className="rounded-full bg-amber-50 px-2 py-1 font-bold text-amber-700">{ui("mock")}</span> : null}
                </div>
                <h2 className="text-xl font-bold">{t(project.name)}</h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{t(project.description)}</p>
                <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
                  <span>{project.grid.cols} x {project.grid.rows} {locale === "zh" ? "网格" : "grid"}</span>
                  <span>{project.spaceUnits.length} {locale === "zh" ? "个空间单元" : "SpaceUnits"}</span>
                  <span>{project.scoringRuleSet.dimensions.length} {locale === "zh" ? "个评分维度" : "score dimensions"}</span>
                  <span className="flex items-center gap-1"><Clock size={13} />{new Date(project.updatedAt).toLocaleDateString()}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button href={`/projects/${project.id}`}>{ui("openProject")}</Button>
                <Button href={`/projects/${project.id}/studio`} variant="secondary"><Pencil size={16} />{ui("continueEditing")}</Button>
                <Button variant="ghost"><Copy size={16} />{ui("duplicate")}</Button>
                <Button variant="ghost"><Download size={16} />{ui("export")}</Button>
                <Button variant="danger"><Trash2 size={16} />{ui("delete")}</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
