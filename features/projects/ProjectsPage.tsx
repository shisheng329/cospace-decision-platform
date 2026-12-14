"use client";

import { useEffect, useState } from "react";
import { LocalStorageDesignRepository } from "@/repositories";
import { Clock, Pencil, Plus } from "lucide-react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { ProjectCover } from "@/components/ui/ProjectCover";
import { Button } from "@/components/ui/Button";
import { Card, SectionTitle } from "@/components/ui/Card";
import { ProjectStatusLabel } from "@/components/ui/ProjectStatusLabel";
import type { Project, ProjectVisibility } from "@/domain/types";

const visibilityLabels: Record<ProjectVisibility, { zh: string; en: string }> = {
  private: { zh: "私有", en: "Private" },
  public: { zh: "公开", en: "Public" },
  unlisted: { zh: "非公开链接", en: "Unlisted" }
};

export function ProjectsPage({ projects }: { projects: Project[] }) {
  const { locale, t, ui } = useLocale();
  const [localIds, setLocalIds] = useState<string[]>([]);
  const [active, setActive] = useState("all");
  useEffect(() => {
    setLocalIds(new LocalStorageDesignRepository().listDesignRecords().map((design) => design.projectId));
  }, []);
  const filters = [
    { id: "all", label: ui("all"), projects },
    { id: "saved", label: locale === "zh" ? "有本地方案" : "Saved locally", projects: projects.filter((entry) => localIds.includes(entry.id)) },
    { id: "builtIn", label: ui("builtInTemplates"), projects: projects.filter((entry) => entry.templateId) },
    { id: "public", label: ui("public"), projects: projects.filter((entry) => entry.visibility === "public") },
    { id: "draft", label: ui("draft"), projects: projects.filter((entry) => entry.status === "draft") }
  ];
  const visible = filters.find((option) => option.id === active)?.projects ?? projects;

  return (
    <div className="page-wrap py-9 sm:py-12">
      <div className="mb-7 flex flex-wrap items-start justify-between gap-x-4 sm:mb-2 sm:flex-nowrap">
        <SectionTitle
          title={locale === "zh" ? "我的项目" : "My projects"}
          description={locale === "zh" ? "打开项目查看场地和规则，或直接进入设计工作台编辑方案。方案保存在当前浏览器中。" : "Review a site and its rules or continue editing in Studio. Designs are stored in this browser."}
        />
        <Button href="/projects/new"><Plus size={16} />{locale === "zh" ? "从模板开始" : "Start from template"}</Button>
      </div>
      <div className="mb-5 flex flex-wrap gap-x-6 gap-y-2 border-b border-slate-200 text-[13px] text-slate-500">
        {filters.map((filter) => (
          <button key={filter.id} type="button" aria-pressed={active === filter.id} onClick={() => setActive(filter.id)} className="border-b-2 border-transparent py-2.5 hover:text-blue-700 aria-pressed:border-blue-600 aria-pressed:font-semibold aria-pressed:text-blue-700">
            {filter.label} <span className="ml-1 text-xs">{filter.projects.length}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-5">
        {visible.length === 0 ? (
          <p role="status" className="py-10 text-center text-sm text-slate-600">
            {locale === "zh" ? "没有符合条件的项目。" : "No projects match this filter."}
            <button onClick={() => setActive("all")} type="button" className="ml-2 text-blue-700 hover:underline">{locale === "zh" ? "查看全部" : "Show all"}</button>
          </p>
        ) : null}
        {visible.map((project) => (
          <Card key={project.id} className="flex flex-col gap-6 p-5 sm:p-7 md:flex-row md:items-center md:gap-10">
            {project.coverImage ? (
              <div className="w-full shrink-0 md:w-[32%]">
                <ProjectCover src={project.coverImage} sizes="(max-width: 767px) 90vw, 360px" />
              </div>
            ) : null}
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                <ProjectStatusLabel status={project.status} />
                <span>{t(visibilityLabels[project.visibility])}</span>
                <span className="flex items-center gap-1.5"><Clock size={13} />{new Date(project.updatedAt).toLocaleDateString()}</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t(project.name)}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{t(project.description)}</p>
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-slate-600">
                <span>{project.grid.cols} × {project.grid.rows} {locale === "zh" ? "网格" : "grid"}</span>
                <span>{project.spaceUnits.length} {locale === "zh" ? "个空间单元" : "space units"}</span>
                <span>{project.scoringRuleSet.dimensions.length} {locale === "zh" ? "个评分维度" : "score dimensions"}</span>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button href={`/projects/${project.id}`}>{ui("openProject")}</Button>
                <Button href={`/projects/${project.id}/studio`} variant="secondary"><Pencil size={15} />{localIds.includes(project.id) ? ui("continueEditing") : (locale === "zh" ? "开始设计" : "Start designing")}</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
