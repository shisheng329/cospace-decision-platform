"use client";

import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Card, SectionTitle } from "@/components/ui/Card";
import type { Project } from "@/domain/types";

export function ProjectMembersPage({ project }: { project: Project }) {
  const { locale } = useLocale();

  return (
    <>
      <ProjectNav project={project} />
      <div className="page-wrap py-9">
        <SectionTitle
          title={locale === "zh" ? "成员与参与" : "Participation"}
          description={locale === "zh" ? "查看当前项目的参与方式与提交约定。" : "Review the participation options and submission conventions for this project."}
        />
        {project.participationConfig.mock && (
          <p className="mb-5 border-l-2 border-amber-500 pl-3 text-sm leading-6 text-slate-700">
            {locale === "zh" ? "以下为参与方式示例。保存的方案只留在当前浏览器中，其他人无法通过页面链接看到你的设计。" : "These settings are examples. Saved designs stay in this browser and cannot be shared by copying the page link."}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6 text-sm text-slate-600">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "参与方式" : "Participation"}</h2>
            <p className="mt-3 leading-6">{project.participationConfig.allowGuestSubmission
              ? (locale === "zh" ? "用访客身份就能设计和查看方案，无需注册。" : "Visitors can take part in submitting and reviewing layouts.")
              : (locale === "zh" ? "此项目仅对已授权参与者开放。" : "This project is available to authorized participants only.")}</p>
          </Card>
          <Card className="p-6 text-sm text-slate-600">
            <h2 className="text-base font-bold text-slate-900">{locale === "zh" ? "保存方案" : "Submission"}</h2>
            <p className="mt-3 leading-6">{project.participationConfig.nicknameRequired
              ? (locale === "zh" ? "保存时请填写昵称，方便在方案库中辨认自己的设计。" : "Use a recognizable nickname when submitting a layout.")
              : (locale === "zh" ? "方案记录会保留在项目方案库中。" : "Saved layouts remain available in the project gallery.")}</p>
          </Card>
        </div>
      </div>
    </>
  );
}
