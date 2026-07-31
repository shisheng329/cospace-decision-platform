"use client";

import Link from "next/link";
import { Box, FolderOpen, Gauge, Home, Layers, Settings, SlidersHorizontal, Users, Wrench } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";

const projectItems = [
  { suffix: "", label: { zh: "项目概览", en: "Overview" }, icon: Home },
  { suffix: "/studio", label: { zh: "Studio 工作台", en: "Studio" }, icon: Layers },
  { suffix: "/units", label: { zh: "空间单元", en: "Units" }, icon: Box },
  { suffix: "/builder", label: { zh: "Unit Builder", en: "Builder" }, icon: Wrench },
  { suffix: "/rules", label: { zh: "评分规则", en: "Rules" }, icon: Gauge },
  { suffix: "/sim", label: { zh: "模拟规则", en: "Sim" }, icon: SlidersHorizontal },
  { suffix: "/gallery", label: { zh: "方案库", en: "Gallery" }, icon: FolderOpen },
  { suffix: "/members", label: { zh: "成员与邀请", en: "Members" }, icon: Users },
  { suffix: "/settings", label: { zh: "项目设置", en: "Settings" }, icon: Settings }
];

export function ProjectNav({ project }: { project: Project }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, t, ui } = useLocale();
  const [pendingHref, setPendingHref] = useState<string>();
  const dataLabel = project.dataStatus === "mixed"
    ? (locale === "zh" ? "真实资源 / 测试评分" : "Real assets / Test scoring")
    : ui("mockData");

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
    <div className="relative border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-4 py-1.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 lg:max-w-[360px] xl:max-w-[420px]">
          <div className="truncate text-[11px] font-semibold text-slate-400">
            <span>CoSpace / </span>
            <Link href="/projects" onClick={() => startNavigation("/projects")} className="hover:text-blue-700">Projects</Link>
            <span> / {project.id}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <h1 className="truncate text-sm font-bold text-slate-950">{t(project.name)}</h1>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{dataLabel}</span>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">{ui("coDesignPhase")}</span>
          </div>
        </div>

        <nav className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto text-xs font-semibold lg:justify-end [scrollbar-width:thin]">
          {projectItems.map((item) => {
            const href = itemHref(item.suffix);
            const active = isActive(item.suffix) || pendingHref === href;
            const Icon = item.icon;
            return (
              <Link
                key={item.suffix}
                href={href}
                onClick={() => startNavigation(href)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 transition ${active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100"}`}
              >
                <Icon size={14} />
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
