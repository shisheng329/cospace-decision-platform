"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Box, FolderOpen, Gauge, Grid3X3, Layers, MapPin } from "lucide-react";
import { ProjectNav } from "@/components/layout/ProjectNav";
import { useLocale } from "@/components/layout/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { ProjectStatusLabel } from "@/components/ui/ProjectStatusLabel";
import type { Project } from "@/domain/types";

const modules = [
  { suffix: "/studio", title: { zh: "设计工作台", en: "Studio Workspace" }, desc: { zh: "布置空间单元并查看评分和模拟反馈。", en: "Place SpaceUnits and review scoring and simulation feedback." }, icon: Layers },
  { suffix: "/units", title: { zh: "空间单元", en: "Space Units" }, desc: { zh: "浏览项目可用的空间单元与基础单元。", en: "Browse available SpaceUnits and BaseUnits." }, icon: Box },
  { suffix: "/rules", title: { zh: "评分规则", en: "Score Rules" }, desc: { zh: "查看指标、权重与公式引用。", en: "Inspect dimensions, indicators, and formula references." }, icon: Gauge },
  { suffix: "/sim", title: { zh: "模拟规则", en: "Simulation Rules" }, desc: { zh: "查看可用的环境图层与反馈。", en: "Review available environmental layers and feedback." }, icon: Grid3X3 },
  { suffix: "/gallery", title: { zh: "方案库", en: "Design Gallery" }, desc: { zh: "查看浏览器中保存的方案。", en: "Review layouts saved in this browser." }, icon: FolderOpen }
];
const flow = [
  { zh: "了解项目模板", en: "Understand the project template" },
  { zh: "在工作台中布置空间单元", en: "Place SpaceUnits in Studio" },
  { zh: "查看评分和图层反馈", en: "Review scores and layer feedback" },
  { zh: "保存方案并继续迭代", en: "Save layouts and continue iterating" }
];

export function ProjectHomePage({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const stats = [
    { label: locale === "zh" ? "场地尺寸" : "Site size", value: `${project.site.widthM} m × ${project.site.heightM} m` },
    { label: locale === "zh" ? "网格" : "Grid", value: `${project.grid.cols} × ${project.grid.rows}` },
    { label: locale === "zh" ? "空间单元" : "Space units", value: project.spaceUnits.length },
    { label: locale === "zh" ? "评分维度" : "Score dimensions", value: project.scoringRuleSet.dimensions.length }
  ];

  return (
    <>
      <ProjectNav project={project} />
      <div className="border-b border-slate-200 bg-white">
        <div className="page-wrap">
          <section className="grid items-center gap-8 py-8 lg:grid-cols-[1.3fr_1fr] lg:py-12">
            <div>
              <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
                <ProjectStatusLabel status={project.status} />
                <span>{locale === "zh" ? "最近更新" : "Updated"} {new Date(project.updatedAt).toLocaleString()}</span>
              </div>
              <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-950 sm:text-4xl">{t(project.name)}</h1>
              <p className="mt-4 text-sm leading-6 text-slate-600">{t(project.description)}</p>
              <p className="mt-2 flex items-center gap-2 text-sm leading-6 text-slate-600">
                <MapPin size={15} className="shrink-0" /> {t(project.site.name)}
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button href={`/projects/${project.id}/studio`}>
                  {locale === "zh" ? "进入设计工作台" : "Open Studio"} <ArrowRight size={16} />
                </Button>
                <Button href={`/projects/${project.id}/gallery`} variant="secondary">
                  {locale === "zh" ? "查看方案库" : "View gallery"}
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {project.spaceUnits.slice(0, 3).map((unit) => (
                <figure key={unit.id} className="min-w-0 text-center">
                  <div className="relative aspect-square">
                    <Image src={unit.previewImage} unoptimized={unit.previewImage.startsWith("data:")} alt="" fill sizes="(max-width: 1023px) 30vw, 170px" className="object-contain" />
                  </div>
                  <figcaption className="mt-2 text-xs text-slate-500">{t(unit.name)}</figcaption>
                </figure>
              ))}
            </div>
          </section>
          <dl className="grid grid-cols-2 gap-y-6 border-t border-slate-200 py-6 sm:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="even:border-l even:pl-5 sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:pl-8">
                <dt className="text-[13px] text-slate-500">{stat.label}</dt>
                <dd className="mt-1 text-lg font-semibold tracking-tight text-slate-900 sm:text-2xl">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="page-wrap grid gap-10 py-9 lg:grid-cols-[1.6fr_1fr] lg:gap-24">
        <section>
          <h2 className="section-heading border-b border-slate-300 pb-4">{locale === "zh" ? "项目模块" : "Project modules"}</h2>
          {modules.map((item) => (
            <Link key={item.suffix} href={`/projects/${project.id}${item.suffix}`} className="module-row group py-4">
              <item.icon size={19} strokeWidth={1.7} className="shrink-0" />
              <span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-5">
                <span className="w-36 shrink-0 text-sm font-semibold">{t(item.title)}</span>
                <span className="text-[13px] leading-5 text-slate-600">{t(item.desc)}</span>
              </span>
              <ArrowUpRight size={16} className="ml-auto shrink-0 text-slate-400 group-hover:text-blue-700" />
            </Link>
          ))}
        </section>
        <section>
          <h2 className="section-heading border-b border-slate-300 pb-4">{locale === "zh" ? "参与流程" : "Participation flow"}</h2>
          <ol className="space-y-5 py-5">
            {flow.map((item, index) => (
              <li key={item.en} className="flex items-baseline gap-5 text-sm text-slate-700">
                <span className="font-mono text-xs text-blue-700">0{index + 1}</span> {t(item)}
              </li>
            ))}
          </ol>
          <p className="border-t border-slate-200 pt-4 text-[13px] leading-6 text-slate-500">
            {locale === "zh" ? "在项目导航中查看项目设置与参与信息。" : "Project settings and participation details are in the project navigation."}
          </p>
        </section>
      </div>
    </>
  );
}
