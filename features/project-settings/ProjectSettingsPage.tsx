"use client";

import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import { isAllowedCell } from "@/engines/geometry-engine";
import { resolveGridSurface } from "@/engines/grid-surface-engine";
import type { Project } from "@/domain/types";

export function ProjectSettingsPage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();
  const cells = resolveGridSurface(project);
  const available = cells.filter((cell) => isAllowedCell(project.grid, cell)).length;

  return (
    <>
      <ProjectNav project={project} />
      <div className="page-wrap py-9">
        <SectionTitle
          title={ui("settings")}
          description={locale === "zh" ? "查看当前项目的场地、容量与参与配置。" : "Review this project's site, capacity, and participation settings."}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "场地网格" : "Site grid"}</h2>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm text-slate-600">
              <div><dt>{locale === "zh" ? "网格规模" : "Grid size"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.grid.cols} × {project.grid.rows}</dd></div>
              <div><dt>{locale === "zh" ? "每格边长" : "Cell size"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.grid.cellSizeM} m</dd></div>
              <div><dt>{locale === "zh" ? "允许放置的网格" : "Available cells"}</dt><dd className="mt-1 font-semibold text-slate-900">{available}</dd></div>
              <div><dt>{locale === "zh" ? "不可放置（含道路）" : "Restricted cells"}</dt><dd className="mt-1 font-semibold text-slate-900">{cells.length - available}</dd></div>
            </dl>
          </Card>
          <Card className="p-6">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "项目容量与参与方式" : "Capacity and participation"}</h2>
            {project.participationConfig.mock && <p className="mt-2 text-xs text-amber-800">{locale === "zh" ? "访客与昵称设置为示例配置。" : "Guest and nickname settings use sample data."}</p>}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm text-slate-600">
              <div><dt>{locale === "zh" ? "空间单元上限" : "SpaceUnit limit"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.projectLimits.maxPlacedUnits}</dd></div>
              <div><dt>{locale === "zh" ? "单元组合" : "Unit Builder"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.projectLimits.enableUnitBuilder ? (locale === "zh" ? "可用" : "Available") : (locale === "zh" ? "关闭" : "Off")}</dd></div>
              <div><dt>{locale === "zh" ? "访客参与" : "Visitor participation"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.participationConfig.allowGuestSubmission ? (locale === "zh" ? "允许" : "Allowed") : (locale === "zh" ? "关闭" : "Off")}</dd></div>
              <div><dt>{locale === "zh" ? "昵称" : "Nickname"}</dt><dd className="mt-1 font-semibold text-slate-900">{project.participationConfig.nicknameRequired ? (locale === "zh" ? "提交时需要" : "Required for submission") : (locale === "zh" ? "可选" : "Optional")}</dd></div>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
