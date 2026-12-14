"use client";

import Link from "next/link";
import { Box, FolderOpen, Gauge, Home, Layers, Settings, SlidersHorizontal, Users, Wrench } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";

const projectItems = [
  { suffix: "", label: { zh: "项目概览", en: "Overview" }, icon: Home },
  { suffix: "/studio", label: { zh: "设计工作台", en: "Studio" }, icon: Layers },
  { suffix: "/units", label: { zh: "空间单元", en: "Units" }, icon: Box },
  { suffix: "/builder", label: { zh: "单元组合", en: "Builder" }, icon: Wrench },
  { suffix: "/rules", label: { zh: "评分规则", en: "Rules" }, icon: Gauge },
  { suffix: "/sim", label: { zh: "模拟规则", en: "Sim" }, icon: SlidersHorizontal },
  { suffix: "/gallery", label: { zh: "方案库", en: "Gallery" }, icon: FolderOpen },
  { suffix: "/members", label: { zh: "成员与参与", en: "Members" }, icon: Users },
  { suffix: "/settings", label: { zh: "项目设置", en: "Settings" }, icon: Settings }
];

export function ProjectNav({ project }: { project: Project }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useLocale();
  const [pendingHref, setPendingHref] = useState<string>();

  function itemHref(suffix: string) {
    return `/projects/${project.id}${suffix}`;
  }

  function isActive(suffix: string) {
    return suffix === "" ? pathname === `/projects/${project.id}` : pathname === itemHref(suffix);
  }

  useEffect(() => {
    projectItems.forEach((item) => router.prefetch(`/projects/${project.id}${item.suffix}`));
    router.prefetch("/projects");
  }, [project.id, router]);

  useEffect(() => {
    setPendingHref(undefined);
  }, [pathname]);

  function startNavigation(href: string) {
    setPendingHref(href === pathname ? undefined : href);
  }

  return (
    <div className="relative shrink-0 border-b border-slate-200 bg-white">
      <div className="page-wrap flex flex-col items-start pt-1 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:pt-0">
        <div className="flex min-w-0 max-w-full items-center gap-2 text-xs text-slate-500">
          <Link href="/projects" onClick={() => startNavigation("/projects")} className="shrink-0 py-1.5 hover:text-blue-700">{locale === "zh" ? "项目" : "Projects"}</Link>
          <span aria-hidden="true" className="text-slate-300">/</span>
          <h1 title={`${t(project.name)} · ${project.id}`} className="truncate text-[13px] font-semibold leading-5 text-slate-950">{t(project.name)}</h1>
        </div>

        <nav aria-label={locale === "zh" ? "项目导航" : "Project navigation"} className="flex max-w-full shrink-0 items-center gap-0.5 overflow-x-auto py-1 text-xs font-medium [scrollbar-width:thin]">
          {projectItems.map((item) => {
            const href = itemHref(item.suffix);
            const active = isActive(item.suffix) || pendingHref === href;
            const Icon = item.icon;
            return (
              <Link
                key={item.suffix}
                href={href}
                onClick={() => startNavigation(href)}
                aria-current={isActive(item.suffix) ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 transition-colors focus-visible:-outline-offset-2 ${active ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`}
              >
                <Icon size={14} className="lg:max-xl:hidden" />
                {t(item.label)}
              </Link>
            );
          })}
        </nav>
      </div>
      {pendingHref ? (
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-blue-100">
          <div className="h-full w-full origin-left animate-pulse bg-blue-600" />
        </div>
      ) : null}
    </div>
  );
}
