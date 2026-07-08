"use client";

import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ProjectSettingsPage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "设置" : "Settings"}
          title={ui("settings")}
          description={locale === "zh" ? "项目配置占位，后续可接入真实上传、权限和 Supabase。" : "Project configuration placeholder. Real uploads, permissions, and Supabase can be connected later."}
        />
        <Card className="p-6">
          <pre className="overflow-auto text-xs text-slate-600">{JSON.stringify({ id: project.id, limits: project.projectLimits, grid: project.grid }, null, 2)}</pre>
        </Card>
      </div>
    </>
  );
}
