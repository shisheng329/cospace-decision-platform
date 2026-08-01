"use client";

import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ProjectMembersPage({ project }: { project: Project }) {
  const { locale, ui } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="mx-auto max-w-7xl px-4 py-8">
        <SectionTitle
          eyebrow={locale === "zh" ? "成员" : "Members"}
          title={ui("members")}
          description={locale === "zh" ? "查看当前项目的参与方式与提交约定。" : "Review the participation options and submission conventions for this project."}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6 text-sm text-slate-600">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "参与方式" : "Participation"}</h2>
            <p className="mt-3 leading-6">{project.participationConfig.allowGuestSubmission
              ? (locale === "zh" ? "可使用访客身份参与方案提交与查看。" : "Visitors can take part in submitting and reviewing layouts.")
              : (locale === "zh" ? "此项目仅对已授权参与者开放。" : "This project is available to authorized participants only.")}</p>
          </Card>
          <Card className="p-6 text-sm text-slate-600">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "提交约定" : "Submission"}</h2>
            <p className="mt-3 leading-6">{project.participationConfig.nicknameRequired
              ? (locale === "zh" ? "提交方案时请使用便于识别的昵称。" : "Use a recognizable nickname when submitting a layout.")
              : (locale === "zh" ? "方案记录会保留在项目方案库中。" : "Saved layouts remain available in the project gallery.")}</p>
          </Card>
        </div>
      </div>
    </>
  );
}