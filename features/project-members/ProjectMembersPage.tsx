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
          description={locale === "zh" ? "Prototype 0.1 不做登录和实时协作，此页为邀请流程占位。" : "Prototype 0.1 does not include login or real-time collaboration. This page is a placeholder for invitation flows."}
        />
        <Card className="p-6 text-sm text-slate-600">
          {locale === "zh" ? "访客模式开启" : "Guest mode enabled"}: {String(project.participationConfig.allowGuestSubmission)}; {locale === "zh" ? "昵称必填" : "Nickname required"}: {String(project.participationConfig.nicknameRequired)}.
        </Card>
      </div>
    </>
  );
}
